import Link from "next/link";
import { WorldDownloads } from "@/components/WorldDownloads";
import { WorldTextForm } from "@/components/WorldTextForm";
import { getT } from "@/lib/i18n";
import { pageMetadata } from "@/lib/metadata";

export const generateMetadata = () =>
  pageMetadata("/archive/world-text", "wt_page_title", "wt_intro");

const FORM_KEYS = [
  "form_mode",
  "mode_to_text",
  "mode_to_world",
  "file_label",
  "layout_label",
  "layout_auto",
  "layout_legacy",
  "layout_dimensions",
  "submit",
  "working",
  "done",
  "download",
  "no_file",
  "detail_label",
  "opt_nodata",
  "range_fixed",
  "err_out_of_range",
  "err_bad_request",
  "err_too_large",
  "err_busy",
  "err_bad_zip",
  "err_no_world",
  "err_no_text",
  "err_failed",
  "err_timeout",
  "err_output_too_large",
  "err_network",
] as const;

const css = `
.wt-form fieldset { border: 1px solid rgba(128,128,128,.5); border-radius: 6px; margin: 0 0 12px; padding: 8px 12px; }
.wt-form fieldset label { display: block; margin: 4px 0; }
.wt-form button { padding: 8px 20px; cursor: pointer; }
.wt-form button:disabled { cursor: wait; opacity: .6; }
.wt-status { min-height: 1.5em; margin-top: 8px; }
.wt-error { color: #c0392b; }
.wt-done { color: #2e7d32; }
`;

export default async function WorldTextPage() {
  const { t } = await getT();
  const labels = Object.fromEntries(FORM_KEYS.map((k) => [k, t(`wt_${k}`)]));

  return (
    <>
      <style>{css}</style>
      <main id="main-content">
        <section id="overview">
          <h2>{t("wt_heading")}</h2>
          <p>{t("wt_intro")}</p>
        </section>

        <WorldDownloads />

        <section id="usage">
          <h3>{t("wt_steps_title")}</h3>
          <ol>
            <li>{t("wt_step_1")}</li>
            <li>{t("wt_step_2")}</li>
            <li>{t("wt_step_3")}</li>
          </ol>
        </section>

        <section id="phone">
          <h3>{t("wt_phone_title")}</h3>
          <p>{t("wt_phone_intro")}</p>
          <h4>{t("wt_phone_a_title")}</h4>
          <ol>
            <li>{t("wt_phone_a_1")}</li>
            <li>{t("wt_phone_a_2")}</li>
            <li>{t("wt_phone_a_ios")}</li>
            <li>{t("wt_phone_a_android")}</li>
            <li>{t("wt_phone_a_3")}</li>
          </ol>
          <h4>{t("wt_phone_b_title")}</h4>
          <ul>
            <li>{t("wt_phone_b_ios")}</li>
            <li>{t("wt_phone_b_android")}</li>
          </ul>
          <p>{t("wt_phone_b_note")}</p>
        </section>

        <section id="convert">
          <WorldTextForm labels={labels} />
        </section>

        <section id="limits">
          <h3>{t("wt_limits_title")}</h3>
          <p>{t("wt_limits_body")}</p>
          <h3>{t("wt_notes_title")}</h3>
          <p>{t("wt_notes_body")}</p>
          <p>{t("wt_notes_extra")}</p>
          <p>
            <Link href="/archive">{t("wt_back")}</Link>
          </p>
        </section>
      </main>
    </>
  );
}
