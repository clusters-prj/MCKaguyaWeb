import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import { isDeepStrictEqual } from "node:util";
import os from "node:os";
import path from "node:path";
import {
  FIXED_DIMENSIONS,
  WorldTextError,
  unifiedToValidatedDir,
  type WorldTextErrorCode,
} from "@/lib/worldText";

/**
 * Webからの投稿: 投稿された統一ファイル（.worldtext。テキスト形式のフォルダ全体のzip）を、固定範囲で検査・整形し、
 * 現在のワールド（GitHubリポジトリの main）と比べて、追加・変更されたチャンクだけを取り出し、
 * 管理者向けのPull Requestとして自動で作る。.mcworld は受け付けない（先に変換ページで統一ファイルにする）。
 *
 * 設定（環境変数）:
 *   CONTRIB_GITHUB_TOKEN  PRを作れるトークン（必須。未設定なら「確認」だけ使えて、投稿はできない）
 *   CONTRIB_REPO          既定 swmr71/MinecraftKaguyaWorld
 *   CONTRIB_REPO_URL      既定 https://github.com/<CONTRIB_REPO>.git
 *   CONTRIB_API_URL       既定 https://api.github.com
 *   CONTRIB_BASE_BRANCH   既定 main
 *   CONTRIB_CACHE_DIR     既定 <tmp>/mckaguya-contrib
 */

export const CONTRIB_LIMITS = {
  /** 1回の投稿で扱える、変更されたチャンクの数。これを超えるのは別のワールドを上げた可能性が高い */
  maxChanged: 400,
  /** contrib/ ブランチで開いたままのPRの上限（荒らし・大量投稿の対策） */
  maxOpenPrs: 30,
  /** IPごとの回数（1時間あたり） */
  perIp: { preview: 10, submit: 3 },
  /** 全体の投稿回数（1時間あたり） */
  globalSubmit: 20,
};

type Config = {
  repo: string;
  repoUrl: string;
  apiUrl: string;
  token: string | undefined;
  baseBranch: string;
  cacheDir: string;
};

export function readConfig(): Config {
  const repo = process.env.CONTRIB_REPO ?? "swmr71/MinecraftKaguyaWorld";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo))
    throw new Error("CONTRIB_REPO が不正です");
  return {
    repo,
    repoUrl: process.env.CONTRIB_REPO_URL ?? `https://github.com/${repo}.git`,
    apiUrl: (process.env.CONTRIB_API_URL ?? "https://api.github.com").replace(
      /\/$/,
      "",
    ),
    token: process.env.CONTRIB_GITHUB_TOKEN || undefined,
    baseBranch: process.env.CONTRIB_BASE_BRANCH ?? "main",
    cacheDir:
      process.env.CONTRIB_CACHE_DIR ??
      path.join(os.tmpdir(), "mckaguya-contrib"),
  };
}

// ---------------------------------------------------------------- レート制限（メモリ内。再起動で消える）

const HOUR = 60 * 60 * 1000;
const hits = new Map<string, number[]>();

function hit(key: string, limit: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < HOUR);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  if (hits.size > 5000) {
    for (const [k, v] of hits)
      if (v.every((t) => now - t >= HOUR)) hits.delete(k);
  }
  return true;
}

/** 呼び出しごとに1回数える。超えていれば rate_limited(429) */
export function checkRate(ip: string, action: "preview" | "submit") {
  if (!hit(`${action}:${ip}`, CONTRIB_LIMITS.perIp[action])) {
    throw new WorldTextError("rate_limited", 429);
  }
  if (action === "submit" && !hit("submit:*", CONTRIB_LIMITS.globalSubmit)) {
    throw new WorldTextError("rate_limited", 429);
  }
}

/** クライアントのIP。Cloudflare経由なら CF-Connecting-IP を使う */
export function clientIp(headers: Headers): string {
  return (
    headers.get("cf-connecting-ip") ??
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"
  );
}

// ---------------------------------------------------------------- git / GitHub

function git(args: string[], cwd: string, token?: string): Promise<string> {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: "0" };
  if (token) {
    // トークンは引数やURLに載せず、環境変数経由のHTTPヘッダーで渡す（ログやプロセス一覧に出さない）
    env.GIT_CONFIG_COUNT = "1";
    env.GIT_CONFIG_KEY_0 = "http.extraheader";
    env.GIT_CONFIG_VALUE_0 = `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
  }
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      args,
      { cwd, env, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) =>
        err
          ? reject(new Error(`git ${args[0]} に失敗しました`))
          : resolve(stdout),
    );
  });
}

async function github(
  c: Config,
  method: "GET" | "POST",
  route: string,
  body?: unknown,
): Promise<{ status: number; json: unknown }> {
  const res = await fetch(`${c.apiUrl}/repos/${c.repo}${route}`, {
    method,
    headers: {
      Authorization: `Bearer ${c.token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "mckaguya-web-contribute",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  return { status: res.status, json: await res.json().catch(() => null) };
}

/** 同時に1件だけ処理する（キャッシュ用のcloneを共有するため） */
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}

/** 現在のワールド（baseBranch の最新）をキャッシュ用cloneに用意して、そのフォルダを返す */
async function syncBase(c: Config): Promise<string> {
  const dir = path.join(c.cacheDir, "repo");
  const exists = await fs.stat(path.join(dir, ".git")).then(
    () => true,
    () => false,
  );
  try {
    if (!exists) {
      await fs.mkdir(c.cacheDir, { recursive: true });
      await git(
        ["clone", "--depth", "1", "--branch", c.baseBranch, c.repoUrl, dir],
        c.cacheDir,
        c.token,
      );
    } else {
      await git(
        ["fetch", "--depth", "1", "origin", c.baseBranch],
        dir,
        c.token,
      );
      await git(["checkout", "-q", "--force", c.baseBranch], dir);
      await git(["reset", "-q", "--hard", `origin/${c.baseBranch}`], dir);
      await git(["clean", "-fdq"], dir);
    }
  } catch {
    throw new WorldTextError("github_failed", 502);
  }
  return dir;
}

// ---------------------------------------------------------------- 差分

type Changed = { rel: string; status: "added" | "modified" };

export type ContribSummary = {
  total: number;
  added: number;
  modified: number;
  byDimension: Record<string, number>;
  /** 先頭のいくつかのチャンク（"minecraft:overworld (3, -2)" の形） */
  sample: string[];
  /** コマンドブロックを含む変更チャンクの数（管理者が内容を確認する目印） */
  commandBlockChunks: number;
};

function sameJson(a: Buffer, b: Buffer): boolean {
  try {
    return isDeepStrictEqual(
      JSON.parse(a.toString("utf8")),
      JSON.parse(b.toString("utf8")),
    );
  } catch {
    return false;
  }
}

async function listFiles(dir: string, rel = ""): Promise<string[]> {
  const out: string[] = [];
  for (const ent of await fs.readdir(path.join(dir, rel), {
    withFileTypes: true,
  })) {
    const r = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) out.push(...(await listFiles(dir, r)));
    else if (ent.isFile()) out.push(r);
  }
  return out;
}

const CHUNK_REL =
  /^dimensions\/([^/]+)\/(.+)\/chunks\/r\.-?\d+\.-?\d+\/c\.(-?\d+)\.(-?\d+)\.json$/;

function label(rel: string): { dim: string; text: string } | null {
  const m = CHUNK_REL.exec(rel);
  if (!m) return null;
  return { dim: `${m[1]}:${m[2]}`, text: `${m[1]}:${m[2]} (${m[3]}, ${m[4]})` };
}

/** 変換結果(out)と現在のワールド(base/world)を比べる。チャンクの追加・変更だけを見る（削除は扱わない） */
async function diff(
  out: string,
  baseWorld: string,
): Promise<{ changed: Changed[]; summary: ContribSummary }> {
  const changed: Changed[] = [];
  const byDimension: Record<string, number> = {};
  const sample: string[] = [];
  let commandBlockChunks = 0;
  for (const rel of (await listFiles(out)).sort()) {
    const info = label(rel);
    if (!info) continue; // world.json / level.snbt / misc / files は対象外（チャンクだけを取り込む）
    // 念のため、許可されたディメンション以外は見ない（validate でも弾いている）
    if (!(FIXED_DIMENSIONS as readonly string[]).includes(info.dim)) continue;
    const mine = await fs.readFile(path.join(out, rel));
    const theirs = await fs
      .readFile(path.join(baseWorld, rel))
      .catch(() => null);
    // 整形やキーの順番が違うだけ（中身は同じ）なら、変更とは見なさない
    if (theirs && (theirs.equals(mine) || sameJson(theirs, mine))) continue;
    changed.push({ rel, status: theirs ? "modified" : "added" });
    byDimension[info.dim] = (byDimension[info.dim] ?? 0) + 1;
    if (sample.length < 30) sample.push(info.text);
    if (/command_?block/i.test(mine.toString("utf8"))) commandBlockChunks++;
    if (changed.length > CONTRIB_LIMITS.maxChanged)
      throw new WorldTextError("too_many_changes", 422);
  }
  const added = changed.filter((x) => x.status === "added").length;
  return {
    changed,
    summary: {
      total: changed.length,
      added,
      modified: changed.length - added,
      byDimension,
      sample,
      commandBlockChunks,
    },
  };
}

// ---------------------------------------------------------------- 投稿者の入力（公開されるので無害化する）

export function clean(input: unknown, max: number): string {
  return (
    String(input ?? "")
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, " ")
      .replace(/@/g, "＠") // GitHubのメンションを無効にする
      .replace(/[[\]]/g, (ch) => (ch === "[" ? "［" : "］")) // Markdownのリンク記法を無効にする
      .replace(/:\/\//g, "：／／") // URLの自動リンクを無効にする（読むことはできる）
      .replace(
        /[`<>]/g,
        (ch) => ({ "`": "'", "<": "＜", ">": "＞" })[ch] as string,
      )
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max)
  );
}

function prBody(
  summary: ContribSummary,
  name: string,
  comment: string,
): string {
  const dims = Object.entries(summary.byDimension)
    .map(([d, n]) => `- ${d}: ${n} チャンク`)
    .join("\n");
  const sample = summary.sample.map((s) => `- ${s}`).join("\n");
  return [
    "## Webからの投稿",
    "",
    `- 投稿者: ${name || "匿名"}`,
    comment ? `- コメント: ${comment}` : "- コメント: （なし）",
    `- 変更されたチャンク: ${summary.total} 件（追加 ${summary.added} / 変更 ${summary.modified}）`,
    "",
    "### ディメンションごと",
    dims,
    "",
    summary.commandBlockChunks > 0
      ? `> ⚠️ **コマンドブロックを含むチャンクが ${summary.commandBlockChunks} 件あります。** 内容を必ず確認してください。`
      : "コマンドブロックを含むチャンクはありません。",
    "",
    `### 変更されたチャンク（先頭 ${summary.sample.length} 件）`,
    sample,
    "",
    "---",
    "このPRは、Webの投稿フォームから自動で作られました。投稿者はGitHubのアカウントを持っているとは限りません。",
    "内容はアップロードされた .mcworld から機械的に取り出したもので、追加・変更のみ（削除は含みません）です。",
    "`validate` が通っていることを確認してから取り込んでください。",
  ].join("\n");
}

// ---------------------------------------------------------------- 本体

export type ContribResult = {
  summary: ContribSummary;
  pr?: { url: string; number: number };
};

export function contribute(
  zip: Uint8Array,
  opts: { submit: boolean; name?: unknown; comment?: unknown },
): Promise<ContribResult> {
  const c = readConfig();
  if (opts.submit && !c.token) throw new WorldTextError("not_configured", 503);
  const name = clean(opts.name, 40);
  const comment = clean(opts.comment, 500);

  return exclusive(async () => {
    const base = await syncBase(c);
    const baseWorld = path.join(base, "world");
    const baseMeta = await fs
      .readFile(path.join(baseWorld, "world.json"), "utf8")
      .then(
        (t) => JSON.parse(t) as { edition?: string },
        () => null,
      );
    if (!baseMeta) throw new WorldTextError("no_base", 503);

    const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "world-contrib-"));
    try {
      // 統一ファイルを展開し、固定範囲で検査(validate)して、整形をそろえる(normalize)
      const out = await unifiedToValidatedDir(zip, tempRoot);

      const mine = JSON.parse(
        await fs.readFile(path.join(out, "world.json"), "utf8"),
      ) as { edition?: string };
      if ((mine.edition ?? "java") !== (baseMeta.edition ?? "java")) {
        throw new WorldTextError("edition_mismatch", 422);
      }

      const { changed, summary } = await diff(out, baseWorld);
      if (changed.length === 0) throw new WorldTextError("no_changes", 422);
      if (!opts.submit) return { summary };

      return {
        summary,
        pr: await openPr(c, base, out, changed, summary, name, comment),
      };
    } finally {
      await fs.rm(tempRoot, { recursive: true, force: true });
    }
  });
}

async function openPr(
  c: Config,
  base: string,
  out: string,
  changed: Changed[],
  summary: ContribSummary,
  name: string,
  comment: string,
): Promise<{ url: string; number: number }> {
  // 開いたままの投稿PRが多すぎるときは受け付けない
  const open = await github(c, "GET", "/pulls?state=open&per_page=100").catch(
    () => null,
  );
  if (!open || open.status !== 200 || !Array.isArray(open.json))
    throw new WorldTextError("github_failed", 502);
  const mineOpen = (open.json as { head?: { ref?: string } }[]).filter((p) =>
    p.head?.ref?.startsWith("contrib/"),
  ).length;
  if (mineOpen >= CONTRIB_LIMITS.maxOpenPrs)
    throw new WorldTextError("too_many_open", 503);

  const stamp = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  const branch = `contrib/${stamp}-${randomBytes(3).toString("hex")}`;
  let pushed = false;
  try {
    await git(["switch", "-q", "-C", branch, `origin/${c.baseBranch}`], base);
    for (const { rel } of changed) {
      const dest = path.join(base, "world", rel);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.copyFile(path.join(out, rel), dest);
    }
    await git(["add", "--", "world"], base);
    await git(
      [
        "-c",
        "user.name=Web Contribution",
        "-c",
        "user.email=noreply@users.noreply.github.com",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-q",
        "-m",
        `Web投稿: ${summary.total} チャンクの追加・変更`,
      ],
      base,
    );
    await git(["push", "-q", "origin", branch], base, c.token);
    pushed = true;

    const title = `Web投稿: ${summary.total} チャンクの変更（${name || "匿名"}）`;
    const res = await github(c, "POST", "/pulls", {
      title,
      head: branch,
      base: c.baseBranch,
      body: prBody(summary, name, comment),
    });
    const pr = res.json as { html_url?: string; number?: number } | null;
    if (res.status !== 201 || !pr?.html_url || typeof pr.number !== "number")
      throw new Error("PR作成に失敗しました");
    return { url: pr.html_url, number: pr.number };
  } catch (e) {
    if (pushed)
      await git(
        ["push", "-q", "origin", "--delete", branch],
        base,
        c.token,
      ).catch(() => undefined);
    if (e instanceof WorldTextError) throw e;
    throw new WorldTextError("github_failed", 502);
  } finally {
    await git(["checkout", "-q", "--force", c.baseBranch], base).catch(
      () => undefined,
    );
    await git(["branch", "-q", "-D", branch], base).catch(() => undefined);
  }
}

export type { WorldTextErrorCode };
