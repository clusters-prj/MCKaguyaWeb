import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { unzipSync, zipSync, type Zippable } from "fflate";

/** 画面側で多言語メッセージに対応づけるエラーコード */
export type WorldTextErrorCode =
  | "bad_request"
  | "out_of_range"
  | "not_configured"
  | "no_base"
  | "edition_mismatch"
  | "no_changes"
  | "too_many_changes"
  | "too_many_open"
  | "github_failed"
  | "rate_limited"
  | "too_large"
  | "busy"
  | "bad_zip"
  | "no_world"
  | "no_text"
  | "failed"
  | "timeout"
  | "output_too_large";

export class WorldTextError extends Error {
  constructor(
    public code: WorldTextErrorCode,
    public status: number,
    public detail?: string,
  ) {
    super(code);
  }
}

export const LIMITS = {
  /** アップロードできるzipの大きさ */
  upload: 64 * 1024 * 1024,
  /** zipを展開したあとの合計の大きさ */
  expanded: 400 * 1024 * 1024,
  /** zip内のファイル数 */
  entries: 20000,
  /** 変換結果のzipの上限（展開前の合計） */
  output: 300 * 1024 * 1024,
  /** 変換1回の制限時間（Cloudflare経由は約100秒で切られるので、それより前に打ち切る） */
  timeoutMs: 90_000,
  /** 同時に処理するリクエスト数（アップロード中も含む） */
  active: 2,
};

export type Mode = "to-text" | "to-world";

/**
 * 変換できる範囲（ブロック座標、両端を含む。範囲にかかるチャンクは丸ごと含む）。
 * 利用者は変更できない。ワールド→テキストはこの範囲だけを出力し、
 * テキスト→ワールドは範囲外のチャンクが入っていれば拒否する。
 */
export const FIXED_RANGE = { x: "-1000..1000", z: "-1000..1000" } as const;

/** 扱うディメンション（エンドは対象外）。範囲と同じく、利用者は変更できない */
export const FIXED_DIMENSIONS = [
  "minecraft:overworld",
  "minecraft:the_nether",
] as const;

/** ツールに渡す `--dimension` の引数列 */
const dimensionArgs = () => FIXED_DIMENSIONS.flatMap((d) => ["--dimension", d]);

let active = 0;

/** 同時処理数の枠を取る。取れなければ "busy"。戻り値の関数で必ず返すこと */
export function acquire(): () => void {
  if (active >= LIMITS.active) throw new WorldTextError("busy", 503);
  active++;
  let released = false;
  return () => {
    if (!released) {
      released = true;
      active--;
    }
  };
}

/** zip内のパスを正規化する。危険なパス（絶対パス・..・ドライブ指定）は null */
function safeName(raw: string): string | null {
  const name = raw.replace(/\\/g, "/");
  if (!name || name.startsWith("/") || /^[A-Za-z]:/.test(name)) return null;
  const parts = name.split("/");
  if (parts.some((p) => p === ".." || p === ".")) return null;
  if (parts.includes("")) return null; // 末尾が "/"（ディレクトリ）や "//" を含むもの
  return parts.join("/");
}

type EntryInfo = { raw: string; name: string; size: number };

function listEntries(zip: Uint8Array): EntryInfo[] {
  const out: EntryInfo[] = [];
  try {
    unzipSync(zip, {
      filter: (f) => {
        if (out.length >= LIMITS.entries)
          throw new WorldTextError("too_large", 413);
        const name = safeName(f.name);
        if (name) out.push({ raw: f.name, name, size: f.originalSize });
        return false; // 一覧だけ取る（展開しない）
      },
    });
  } catch (e) {
    if (e instanceof WorldTextError) throw e;
    throw new WorldTextError("bad_zip", 400);
  }
  return out;
}

/** マーカーファイル（level.dat / world.json）を含む、最も浅いフォルダを返す。無ければ null */
function findRoot(entries: EntryInfo[], marker: string): string | null {
  let best: string | null = null;
  for (const e of entries) {
    const base = e.name.split("/").pop();
    if (base !== marker) continue;
    const dir = e.name.slice(0, e.name.length - marker.length);
    if (best === null || dir.length < best.length) best = dir;
  }
  return best;
}

const WORLD_FILE = /\.(mca|mcc|dat)$/;
/** 統合版(Bedrock)のワールドで必要なファイル（ルートからの相対パス） */
const BEDROCK_FILE =
  /^(db\/(CURRENT|MANIFEST-\d+|\d+\.(ldb|log|sst))|levelname\.txt|world_(behavior|resource)_packs\.json)$/;
const WORLD_SKIP =
  /(^|\/)(playerdata|stats|advancements|poi|session\.lock)(\/|$)/;
const TEXT_FILE = /\.(json|snbt|txt)$/;

async function extract(
  zip: Uint8Array,
  entries: EntryInfo[],
  root: string,
  accept: (rel: string) => boolean,
  dest: string,
): Promise<number> {
  const wanted = new Map<string, string>(); // zip内の生の名前 → 展開先の相対パス
  let total = 0;
  for (const e of entries) {
    if (!e.name.startsWith(root)) continue;
    const rel = e.name.slice(root.length);
    if (!accept(rel)) continue;
    total += e.size;
    if (total > LIMITS.expanded) throw new WorldTextError("too_large", 413);
    wanted.set(e.raw, rel);
  }
  const files = unzipSync(zip, { filter: (f) => wanted.has(f.name) });
  let count = 0;
  for (const [raw, data] of Object.entries(files)) {
    const rel = wanted.get(raw);
    if (!rel) continue;
    const target = path.resolve(dest, rel);
    if (!target.startsWith(path.resolve(dest) + path.sep)) continue; // 念のため
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
    count++;
  }
  return count;
}

function runCli(args: string[], tempRoot: string): Promise<void> {
  const cli = path.join(process.cwd(), "vendor/world-text/cli.js");
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--max-old-space-size=1536", cli, ...args],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    let stderr = "";
    child.stderr.on("data", (d: Buffer) => {
      if (stderr.length < 4000) stderr += d.toString("utf8");
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new WorldTextError("timeout", 504));
    }, LIMITS.timeoutMs);
    child.on("error", () => {
      clearTimeout(timer);
      reject(new WorldTextError("failed", 500));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) return resolve();
      // CLIのエラー文に含まれる一時フォルダのパスは見せない
      const detail = stderr
        .split(tempRoot)
        .join("<upload>")
        .replace(/^エラー:\s*/m, "")
        .trim()
        .slice(0, 400);
      // 範囲外のチャンクを含むテキストは、専用のエラーにする
      const errorCode: WorldTextErrorCode =
        /許可された範囲の外|許可されていないディメンション|world\.json に載っていないディメンション/.test(
          stderr,
        )
          ? "out_of_range"
          : "failed";
      reject(
        new WorldTextError(
          errorCode,
          422,
          errorCode === "failed" ? detail : undefined,
        ),
      );
    });
  });
}

/** topFolder が空なら、zipの直下にファイルを置く（.mcworld はこの形） */
async function collect(dir: string, topFolder: string): Promise<Uint8Array> {
  const zippable: Zippable = {};
  let total = 0;
  const walk = async (d: string, rel: string) => {
    for (const ent of await fs.readdir(d, { withFileTypes: true })) {
      const full = path.join(d, ent.name);
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        await walk(full, r);
      } else if (ent.isFile()) {
        const data = await fs.readFile(full);
        total += data.length;
        if (total > LIMITS.output)
          throw new WorldTextError("output_too_large", 413);
        // .mca / .dat は中身がすでに圧縮されているので再圧縮しない
        const already = /\.(mca|mcc|dat|ldb)$/.test(ent.name);
        zippable[topFolder ? `${topFolder}/${r}` : r] = [
          new Uint8Array(data),
          { level: already ? 0 : 6 },
        ];
      }
    }
  };
  await walk(dir, "");
  return zipSync(zippable);
}

/**
 * 統一ファイル（.worldtext。テキスト形式のフォルダ全体のzip）を、tempRoot/in に展開して、そのフォルダを返す。
 * 中身にworld.jsonが無ければ no_text。
 */
async function extractUnified(
  zip: Uint8Array,
  tempRoot: string,
): Promise<string> {
  const entries = listEntries(zip);
  const input = path.join(tempRoot, "in");
  await fs.mkdir(input, { recursive: true });
  const root = findRoot(entries, "world.json");
  if (root === null) throw new WorldTextError("no_text", 422);
  await extract(zip, entries, root, (rel) => TEXT_FILE.test(rel), input);
  return input;
}

/**
 * 統一ファイルを展開し、固定範囲で検査（validate）して、チャンクの整形をツールの出力にそろえる（normalize）。
 * 範囲外のチャンクや壊れたデータがあればエラー。戻り値は展開先のフォルダ。
 */
export async function unifiedToValidatedDir(
  zip: Uint8Array,
  tempRoot: string,
): Promise<string> {
  const input = await extractUnified(zip, tempRoot);
  await runCli(
    [
      "validate",
      input,
      "--x",
      FIXED_RANGE.x,
      "--z",
      FIXED_RANGE.z,
      ...dimensionArgs(),
    ],
    tempRoot,
  );
  await runCli(["normalize", input], tempRoot);
  return input;
}

/** zipを受け取り、変換して結果のzipを返す */
/**
 * ワールドのzip（Java版 / 統合版 .mcworld）を、固定範囲のテキストに変換して output に出力する。
 * output に world.json が先にあれば、to-text はそこに記録された設定（範囲・noData）も使う。
 */
export async function worldZipToTextDir(
  zip: Uint8Array,
  tempRoot: string,
  output: string,
  noData: boolean,
): Promise<void> {
  const entries = listEntries(zip);
  const input = path.join(tempRoot, "in");
  await fs.mkdir(input, { recursive: true });
  const root = findRoot(entries, "level.dat");
  if (root === null) throw new WorldTextError("no_world", 422);
  await extract(
    zip,
    entries,
    root,
    (rel) =>
      (WORLD_FILE.test(rel) && !WORLD_SKIP.test(rel)) || BEDROCK_FILE.test(rel),
    input,
  );
  const args = ["to-text", input, output];
  if (noData) args.push("--no-data");
  args.push("--x", FIXED_RANGE.x, "--z", FIXED_RANGE.z, ...dimensionArgs());
  await runCli(args, tempRoot);
}

/** zipを受け取り、変換して結果のzipを返す */
export async function convert(
  mode: Mode,
  zip: Uint8Array,
  layout: "auto" | "legacy" | "dimensions",
  noData = false,
): Promise<{
  zip: Uint8Array;
  filename: string;
  contentType: string;
}> {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), "world-text-"));
  try {
    const output = path.join(tempRoot, "out");

    if (mode === "to-text") {
      await worldZipToTextDir(zip, tempRoot, output, noData);
      return {
        zip: await collect(output, "world-text"),
        // 統一ファイル(.worldtext)。中身はテキスト形式のフォルダ全体のzip。拡張子でzipと区別する
        filename: "world.worldtext",
        contentType: "application/octet-stream",
      };
    }

    const input = await extractUnified(zip, tempRoot);
    const args = [
      "to-world",
      input,
      output,
      "--x",
      FIXED_RANGE.x,
      "--z",
      FIXED_RANGE.z,
      ...dimensionArgs(),
    ];
    if (layout !== "auto") args.push("--layout", layout);
    await runCli(args, tempRoot);
    // 統合版は .mcworld（zipの直下に level.dat と db/ を置く）、Java版は world フォルダごとのzip
    if (
      await fs.stat(path.join(output, "db", "CURRENT")).then(
        () => true,
        () => false,
      )
    ) {
      return {
        zip: await collect(output, ""),
        filename: "world.mcworld",
        contentType: "application/zip",
      };
    }
    return {
      zip: await collect(output, "world"),
      filename: "world.zip",
      contentType: "application/zip",
    };
  } finally {
    await fs.rm(tempRoot, { recursive: true, force: true });
  }
}
