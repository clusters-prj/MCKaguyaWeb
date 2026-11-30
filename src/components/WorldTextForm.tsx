"use client";

import { useState, type FormEvent } from "react";

const MAX_UPLOAD = 64 * 1024 * 1024;

type Status = "idle" | "working" | "done" | "error";

/** 最小・最大の入力を "最小..最大" にする。両方空なら ""（無制限）、不正なら null */
function spanOf(min: string, max: string): string | null {
  const a = min.trim();
  const b = max.trim();
  if (a === "" && b === "") return "";
  if ((a !== "" && !/^-?\d{1,9}$/.test(a)) || (b !== "" && !/^-?\d{1,9}$/.test(b))) return null;
  if (a !== "" && b !== "" && Number(a) > Number(b)) return null;
  return `${a}..${b}`;
}

/** labels のキーは messages の wt_ 接頭辞を除いたもの（err_* はエラーコードに対応） */
export function WorldTextForm({ labels }: { labels: Record<string, string> }) {
  const [mode, setMode] = useState<"to-text" | "to-world">("to-text");
  const [layout, setLayout] = useState("auto");
  const [noData, setNoData] = useState(true);
  const [range, setRange] = useState({ xMin: "", xMax: "", zMin: "", zMax: "" });
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");
  const [detail, setDetail] = useState("");
  const [download, setDownload] = useState<{ url: string; name: string } | null>(null);

  const fail = (text: string, more = "") => {
    setStatus("error");
    setMessage(text);
    setDetail(more);
  };

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem("file") as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return fail(labels.no_file);
    if (file.size > MAX_UPLOAD) return fail(labels.err_too_large);

    if (download) URL.revokeObjectURL(download.url);
    setDownload(null);
    setStatus("working");
    setMessage(labels.working);
    setDetail("");

    const body = new FormData();
    body.set("mode", mode);
    body.set("file", file);
    if (mode === "to-world") body.set("layout", layout);
    if (mode === "to-text") {
      body.set("noData", noData ? "1" : "0");
      const x = spanOf(range.xMin, range.xMax);
      const z = spanOf(range.zMin, range.zMax);
      if (x === null || z === null) return fail(labels.err_bad_range);
      if (x) body.set("x", x);
      if (z) body.set("z", z);
    }

    let res: Response;
    try {
      res = await fetch("/api/world-text", { method: "POST", body });
    } catch {
      return fail(labels.err_network);
    }
    if (!res.ok) {
      let code = "failed";
      let more = "";
      try {
        const j = await res.json();
        if (typeof j.error === "string") code = j.error;
        if (typeof j.detail === "string") more = j.detail;
      } catch {
        /* JSONでない応答はそのまま failed 扱い */
      }
      return fail(labels[`err_${code}`] ?? labels.err_failed, more);
    }

    const blob = await res.blob();
    // 統合版の復元結果は .mcworld。サーバーが付けたファイル名をそのまま使う
    const disposition = res.headers.get("content-disposition") ?? "";
    const named = /filename="([\w.-]+)"/.exec(disposition)?.[1];
    const name = named ?? (mode === "to-text" ? "world-text.zip" : "world.zip");
    const url = URL.createObjectURL(blob);
    setDownload({ url, name });
    setStatus("done");
    setMessage(labels.done);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  return (
    <form className="wt-form" onSubmit={onSubmit}>
      <fieldset disabled={status === "working"}>
        <legend>{labels.form_mode}</legend>
        <label>
          <input
            type="radio"
            name="mode"
            checked={mode === "to-text"}
            onChange={() => setMode("to-text")}
          />{" "}
          {labels.mode_to_text}
        </label>
        <label>
          <input
            type="radio"
            name="mode"
            checked={mode === "to-world"}
            onChange={() => setMode("to-world")}
          />{" "}
          {labels.mode_to_world}
        </label>
      </fieldset>

      <p>
        <label>
          {labels.file_label}
          <br />
          <input
            type="file"
            name="file"
            accept=".zip,.mcworld,application/zip"
            disabled={status === "working"}
            required
          />
        </label>
      </p>

      {mode === "to-text" && (
        <p>
          <label>
            <input
              type="checkbox"
              checked={noData}
              onChange={(e) => setNoData(e.target.checked)}
              disabled={status === "working"}
            />{" "}
            {labels.opt_nodata}
          </label>
        </p>
      )}

      {mode === "to-text" && (
        <fieldset disabled={status === "working"}>
          <legend>{labels.range_label}</legend>
          {(["x", "z"] as const).map((axis) => {
            const lo = axis === "x" ? "xMin" : "zMin";
            const hi = axis === "x" ? "xMax" : "zMax";
            return (
              <div key={axis} className="wt-range">
                <strong>{axis.toUpperCase()}</strong>{" "}
                <input
                  type="number"
                  inputMode="numeric"
                  step={1}
                  placeholder="-1000"
                  aria-label={`${axis.toUpperCase()} min`}
                  value={range[lo]}
                  onChange={(e) => setRange({ ...range, [lo]: e.target.value })}
                />{" "}
                〜{" "}
                <input
                  type="number"
                  inputMode="numeric"
                  step={1}
                  placeholder="1000"
                  aria-label={`${axis.toUpperCase()} max`}
                  value={range[hi]}
                  onChange={(e) => setRange({ ...range, [hi]: e.target.value })}
                />
              </div>
            );
          })}
          <small>{labels.range_hint}</small>
        </fieldset>
      )}

      {mode === "to-world" && (
        <p>
          <label>
            {labels.layout_label}
            <br />
            <select
              value={layout}
              onChange={(e) => setLayout(e.target.value)}
              disabled={status === "working"}
            >
              <option value="auto">{labels.layout_auto}</option>
              <option value="legacy">{labels.layout_legacy}</option>
              <option value="dimensions">{labels.layout_dimensions}</option>
            </select>
          </label>
        </p>
      )}

      <p>
        <button type="submit" disabled={status === "working"}>
          {labels.submit}
        </button>
      </p>

      <div role="status" aria-live="polite" className={`wt-status wt-${status}`}>
        {message}
        {detail && (
          <>
            <br />
            <small>
              {labels.detail_label} {detail}
            </small>
          </>
        )}
        {status === "done" && download && (
          <>
            {" "}
            <a href={download.url} download={download.name}>
              {labels.download}
            </a>
          </>
        )}
      </div>
    </form>
  );
}
