import { WorldDownloads } from "@/components/WorldDownloads";
import { WORLD_REPO_URL } from "@/lib/worldRepo";
import Link from "next/link";
import { ContributeForm } from "@/components/ContributeForm";
import { getT } from "@/lib/i18n";
import { pageMetadata } from "@/lib/metadata";

export const generateMetadata = () =>
  pageMetadata("/archive/contribute", "contrib_page_title", "contrib_intro");

const REPO_URL = WORLD_REPO_URL;

const LABELS = [
  "file_label",
  "name_label",
  "comment_label",
  "btn_preview",
  "btn_submit",
  "working",
  "summary",
  "warn_cmd",
  "submitted",
  "view_pr",
  "no_file",
  "err_not_configured",
  "err_no_base",
  "err_edition_mismatch",
  "err_no_changes",
  "err_too_many_changes",
  "err_too_many_open",
  "err_github_failed",
  "err_rate_limited",
] as const;

// 変換ページと共通のエラー文
const SHARED_ERRORS = [
  "bad_request",
  "too_large",
  "busy",
  "bad_zip",
  "no_world",
  "no_text",
  "failed",
  "timeout",
  "output_too_large",
  "out_of_range",
  "network",
] as const;

const css = `
.ct-form input[type=text], .ct-form textarea { width: 100%; max-width: 28em; box-sizing: border-box; }
.ct-form button { padding: 8px 20px; cursor: pointer; }
.ct-form button:disabled { cursor: wait; opacity: .6; }
.ct-status { min-height: 1.5em; margin-top: 8px; }
.ct-error { color: #c0392b; }
.ct-submitted { color: #2e7d32; }
.ct-warn { color: #b26a00; font-weight: bold; }
`;

export default async function ContributePage() {
  const { t } = await getT();
  const labels: Record<string, string> = Object.fromEntries(
    LABELS.map((k) => [k, t(`contrib_${k}`)]),
  );
  for (const code of SHARED_ERRORS) labels[`err_${code}`] = t(`wt_err_${code}`);

  return (
    <>
      <style>{css}</style>
      <main id="main-content">
        <section id="overview">
          <h2>{t("contrib_heading")}</h2>
          <p>{t("contrib_intro")}</p>
        </section>

        <WorldDownloads />

        <section id="usage">
          <h3>{t("contrib_steps_title")}</h3>
          <ol>
            <li>
              {t("contrib_step1")}{" "}
              <a
                href={`${REPO_URL}/releases/latest`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("contrib_get_latest")}
              </a>{" "}
              <Link href="/archive/world-text#phone">
                {t("contrib_phone_link")}
              </Link>
            </li>
            <li>
              {t("contrib_step2")}{" "}
              <Link href="/archive/world-text">
                {t("contrib_convert_link")}
              </Link>
            </li>
            <li>{t("contrib_step3")}</li>
            <li>{t("contrib_step4")}</li>
          </ol>
        </section>

        <section id="form">
          <ContributeForm labels={labels} repoUrl={REPO_URL} />
        </section>

        <section id="rules">
          <h3>{t("contrib_notes_title")}</h3>
          <p>{t("contrib_notes_body")}</p>
        </section>
      </main>
    </>
  );
}
