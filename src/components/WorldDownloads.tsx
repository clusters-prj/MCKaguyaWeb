import { getT } from "@/lib/i18n";
import { WORLD_REPO_URL } from "@/lib/worldRepo";

/** 最新のリリースのワールドをダウンロードするリンク（Java 版 / 統合版の簡易版） */
export async function WorldDownloads() {
  const { t } = await getT();
  const latest = `${WORLD_REPO_URL}/releases/latest`;
  return (
    <section id="download">
      <h3>{t("wt_dl_title")}</h3>
      <ul>
        <li>
          <a href={`${latest}/download/world.zip`} rel="noopener noreferrer">
            {t("wt_dl_java")}
          </a>
        </li>
        <li>
          <a
            href={`${latest}/download/world.mcworld`}
            rel="noopener noreferrer"
          >
            {t("wt_dl_bedrock")}
          </a>
        </li>
      </ul>
      <p>{t("wt_dl_note")}</p>
      <p>
        <a href={latest} target="_blank" rel="noopener noreferrer">
          {t("wt_dl_all")}
        </a>
      </p>
    </section>
  );
}
