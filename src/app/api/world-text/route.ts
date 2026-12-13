import {
  LIMITS,
  WorldTextError,
  acquire,
  convert,
  type Mode,
} from "@/lib/worldText";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (status: number, body: Record<string, unknown>) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * POST multipart/form-data
 *   mode:   "to-text"（ワールドのzip → テキストのzip）| "to-world"（逆）
 *   file:   zipファイル
 *   layout: to-world のみ。"auto" | "legacy" | "dimensions"
 *   noData: to-text のみ。"1" でマップなどの大きなデータを含めない
 * 変換する範囲は X・Z とも -1000〜1000 に固定（FIXED_RANGE）。クライアントからは変更できない。
 * 成功すると変換結果のzipを返す。失敗は { error: コード, detail?: 文 } のJSON。
 */
export async function POST(req: Request) {
  let release: (() => void) | null = null;
  try {
    release = acquire();

    // 大きすぎる本体を読み込む前に弾く（長さが分からないリクエストも断る）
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
    const mode = form.get("mode");
    const file = form.get("file");
    const layout = form.get("layout") ?? "auto";
    if (mode !== "to-text" && mode !== "to-world")
      throw new WorldTextError("bad_request", 400);
    if (layout !== "auto" && layout !== "legacy" && layout !== "dimensions") {
      throw new WorldTextError("bad_request", 400);
    }
    if (!(file instanceof File) || file.size === 0)
      throw new WorldTextError("bad_request", 400);
    if (file.size > LIMITS.upload) throw new WorldTextError("too_large", 413);

    const result = await convert(
      mode as Mode,
      new Uint8Array(await file.arrayBuffer()),
      layout,
      form.get("noData") === "1",
    );
    return new Response(result.zip as BodyInit, {
      headers: {
        "Content-Type": result.contentType,
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Content-Length": String(result.zip.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    if (e instanceof WorldTextError) {
      return json(e.status, {
        error: e.code,
        ...(e.detail ? { detail: e.detail } : {}),
      });
    }
    console.error("world-text:", e);
    return json(500, { error: "failed" });
  } finally {
    release?.();
  }
}
