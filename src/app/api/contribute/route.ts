import { checkRate, clientIp, contribute } from "@/lib/contribute";
import { LIMITS, WorldTextError, acquire } from "@/lib/worldText";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST multipart/form-data  （ログインなしで投稿できる。承認は管理者がGitHub上で行う）
 *   file:    編集した .mcworld（または zip）
 *   action:  "preview"（変更内容の確認だけ）| "submit"（確認して、管理者向けのPRを作る）
 *   name:    投稿者名（任意・公開される）
 *   comment: コメント（任意・公開される）
 * 変換する範囲は固定（FIXED_RANGE）。追加・変更されたチャンクだけを取り込む。
 */
export async function POST(req: Request) {
  let release: (() => void) | null = null;
  try {
    release = acquire();

    const length = Number(req.headers.get("content-length"));
    if (!Number.isFinite(length) || length <= 0)
      throw new WorldTextError("bad_request", 411);
    if (length > LIMITS.upload + 1024 * 1024)
      throw new WorldTextError("too_large", 413);

    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      throw new WorldTextError("bad_request", 400);
    }
    const action = form.get("action");
    const file = form.get("file");
    if (action !== "preview" && action !== "submit")
      throw new WorldTextError("bad_request", 400);
    if (!(file instanceof File) || file.size === 0)
      throw new WorldTextError("bad_request", 400);
    if (file.size > LIMITS.upload) throw new WorldTextError("too_large", 413);

    checkRate(clientIp(req.headers), action);

    const result = await contribute(new Uint8Array(await file.arrayBuffer()), {
      submit: action === "submit",
      name: form.get("name"),
      comment: form.get("comment"),
    });
    return json(200, { ...result });
  } catch (e) {
    if (e instanceof WorldTextError) {
      return json(e.status, {
        error: e.code,
        ...(e.detail ? { detail: e.detail } : {}),
      });
    }
    console.error("contribute:", e instanceof Error ? e.message : "unknown");
    return json(500, { error: "failed" });
  } finally {
    release?.();
  }
}
