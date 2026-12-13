"use client";

import { useState, type FormEvent } from "react";

type Summary = {
  total: number;
  added: number;
  modified: number;
  byDimension: Record<string, number>;
  commandBlockChunks: number;
};

type Status = "idle" | "working" | "previewed" | "submitted" | "error";

const fill = (text: string, values: Record<string, number>) =>
  text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));

/** labels は messages の contrib_ 接頭辞を除いたもの。err_* はエラーコードに対応する */
export function ContributeForm({
  labels,
  repoUrl,
}: {
  labels: Record<string, string>;
  repoUrl: string;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<Summary | null>(null);
  const [prUrl, setPrUrl] = useState("");

  const fail = (text: string) => {
    setStatus("error");
    setError(text);
  };

  async function send(action: "preview" | "submit") {
    if (!file) return fail(labels.no_file);
    setStatus("working");
    setError("");
    const body = new FormData();
    body.set("action", action);
    body.set("file", file);
    body.set("name", name);
    body.set("comment", comment);

    let res: Response;
    try {
      res = await fetch("/api/contribute", { method: "POST", body });
    } catch {
      return fail(labels.err_network);
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = typeof json.error === "string" ? json.error : "failed";
      return fail(labels[`err_${code}`] ?? labels.err_failed);
    }
    setSummary(json.summary as Summary);
    if (action === "submit") {
      setPrUrl(typeof json.pr?.url === "string" ? json.pr.url : "");
      setStatus("submitted");
    } else {
      setStatus("previewed");
    }
  }

  function onPreview(e: FormEvent) {
    e.preventDefault();
    void send("preview");
  }

  const busy = status === "working";

  return (
    <form className="ct-form" onSubmit={onPreview}>
      <p>
        <label>
          {labels.file_label}
          <br />
          <input
            type="file"
            name="file"
            // accept は付けない: iOS は、OSが知らない拡張子(.mcworld)を accept に書くと、そのファイルを選べなくする。
            disabled={busy}
            required
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setSummary(null);
              setStatus("idle");
            }}
          />
        </label>
      </p>
      <p>
        <label>
          {labels.name_label}
          <br />
          <input
            type="text"
            maxLength={40}
            value={name}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
      </p>
      <p>
        <label>
          {labels.comment_label}
          <br />
          <textarea
            rows={3}
            maxLength={500}
            value={comment}
            disabled={busy}
            onChange={(e) => setComment(e.target.value)}
          />
        </label>
      </p>

      <p>
        <button type="submit" disabled={busy || status === "submitted"}>
          {labels.btn_preview}
        </button>
      </p>

      <div
        role="status"
        aria-live="polite"
        className={`ct-status ct-${status}`}
      >
        {busy && labels.working}
        {status === "error" && error}
        {(status === "previewed" || status === "submitted") && summary && (
          <>
            <p>
              {fill(labels.summary, {
                total: summary.total,
                added: summary.added,
                modified: summary.modified,
              })}
            </p>
            <ul>
              {Object.entries(summary.byDimension).map(([dim, n]) => (
                <li key={dim}>
                  {dim}: {n}
                </li>
              ))}
            </ul>
            {summary.commandBlockChunks > 0 && (
              <p className="ct-warn">
                {fill(labels.warn_cmd, { n: summary.commandBlockChunks })}
              </p>
            )}
          </>
        )}
        {status === "previewed" && (
          <p>
            <button type="button" onClick={() => void send("submit")}>
              {labels.btn_submit}
            </button>
          </p>
        )}
        {status === "submitted" && (
          <p>
            {labels.submitted}{" "}
            {prUrl.startsWith(repoUrl) && (
              <a href={prUrl} target="_blank" rel="noopener noreferrer">
                {labels.view_pr}
              </a>
            )}
          </p>
        )}
      </div>
    </form>
  );
}
