import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import { History } from "@/components/History";
import { getT } from "@/lib/i18n";
import { pageMetadata } from "@/lib/metadata";

export const generateMetadata = () =>
  pageMetadata("/archive", "archive_page_title", "archive_notice_body");

type Download = { labelKey: string; url: string };

/** data/archive.json の downloads。url が空なら「準備中」と表示する。 */
function loadDownloads(): Download[] {
  try {
    const raw = fs.readFileSync(
      path.join(process.cwd(), "data/archive.json"),
      "utf8",
    );
    const list = JSON.parse(raw)?.downloads;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** 最初に並べる枚数。残りは「すべての画像を表示」で開く。 */
const GALLERY_PREVIEW = 12;

function loadGalleryImages(): string[] {
  try {
    return fs
      .readdirSync(path.join(process.cwd(), "public/assets/gallery"))
      .filter((f) => f.endsWith(".webp"))
      .sort((a, b) => parseInt(a) - parseInt(b));
  } catch {
    return [];
  }
}

const css = `
.archive-notice { border-left: 4px solid #d17b70; }
.archive-gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px; margin-top: 12px; }
.archive-gallery a { display: block; overflow: hidden; border-radius: 6px; line-height: 0; }
.archive-gallery img { width: 100%; height: auto; aspect-ratio: 16 / 9; object-fit: cover; transition: transform .2s; }
.archive-gallery a:hover img, .archive-gallery a:focus-visible img { transform: scale(1.04); }
.archive-toc { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 0; padding: 0; list-style: none; }
.archive-toc li { margin: 0; }
.archive-toc a { display: inline-block; padding: 6px 14px; border: 1px solid #ddd6ea; border-radius: 999px; background: #fff; color: #5c50a2; font-size: .84rem; font-weight: 700; text-decoration: none; transition: background .2s, color .2s; }
.archive-toc a:hover, .archive-toc a:focus-visible { background: #5c50a2; color: #fff; }
.archive-more { margin-top: 10px; }
.archive-more > summary { display: inline-block; margin-top: 6px; padding: 8px 18px; border: 1px solid #5c50a2; border-radius: 999px; color: #5c50a2; font-weight: 700; cursor: pointer; list-style: none; }
.archive-more > summary::-webkit-details-marker { display: none; }
.archive-more > summary:hover { background: #5c50a2; color: #fff; }
.archive-more[open] > summary { display: none; }
.archive-more .archive-gallery { margin-top: 10px; }
.archive-final .progress-container { margin-bottom: 8px; }
.progress-bar-bg { background-color: #e0e0e0; border-radius: 8px; height: 20px; width: 100%; overflow: hidden; }
.progress-bar-fill { background: linear-gradient(90deg, #6658ad, #cc776c); height: 100%; text-align: center; color: white; font-size: 12px; line-height: 20px; }
`;

export default async function ArchivePage() {
  const { t } = await getT();
  const images = loadGalleryImages();
  const downloads = loadDownloads();
  const toc: [string, string][] = [
    ["gallery", "archive_gallery_title"],
    ["final", "archive_final_title"],
    ["history", "archive_history_title"],
    ["downloads", "archive_download_title"],
    ["contribute", "archive_contribute_title"],
    ["docs", "archive_docs_title"],
  ];
  const renderImage = (file: string) => (
    <a
      key={file}
      href={`/assets/gallery/${file}`}
      target="_blank"
      rel="noopener noreferrer"
    >
      <img
        src={`/assets/gallery/${file}`}
        alt={t("archive_gallery_alt")}
        width="1280"
        height="720"
        loading="lazy"
      />
    </a>
  );

  return (
    <>
      <style>{css}</style>
      <main id="main-content">
        <section id="overview" className="archive-notice">
          <h2>{t("archive_heading")}</h2>
          <h3>{t("archive_notice_title")}</h3>
          <p>{t("archive_notice_body")}</p>
          <nav aria-label={t("archive_toc_aria")}>
            <ul className="archive-toc">
              {toc.map(([id, key]) => (
                <li key={id}>
                  <a href={`#${id}`}>{t(key)}</a>
                </li>
              ))}
            </ul>
          </nav>
        </section>

        <section id="gallery">
          <h3>{t("archive_gallery_title")}</h3>
          <p>{t("archive_gallery_info")}</p>
          <div className="archive-gallery">
            {images.slice(0, GALLERY_PREVIEW).map(renderImage)}
          </div>
          {images.length > GALLERY_PREVIEW && (
            <details className="archive-more">
              <summary>
                {t("archive_gallery_more")} ({images.length})
              </summary>
              <div className="archive-gallery">
                {images.slice(GALLERY_PREVIEW).map(renderImage)}
              </div>
            </details>
          )}
        </section>

        <section id="final" className="archive-final">
          <h3>{t("archive_final_title")}</h3>
          <p>{t("archive_final_info")}</p>
          <div className="progress-container">
            <h4>{t("progress_water_stage")}</h4>
            <div className="progress-bar-bg">
              <div className="progress-bar-fill" style={{ width: "90%" }}>
                90%
              </div>
            </div>
            <h4>{t("progress_tsukuyomi_town")}</h4>
            <div className="progress-bar-bg">
              <div className="progress-bar-fill" style={{ width: "40%" }}>
                40%
              </div>
            </div>
          </div>
        </section>

        <section id="history">
          <History />
        </section>

        <section id="downloads">
          <h3>{t("archive_download_title")}</h3>
          <p>{t("archive_download_info")}</p>
          <ul>
            {downloads.map((d) => (
              <li key={d.labelKey}>
                {t(d.labelKey)} -{" "}
                {d.url ? (
                  <a href={d.url} target="_blank" rel="noopener noreferrer">
                    {t("archive_dl_link")}
                  </a>
                ) : (
                  t("archive_dl_preparing")
                )}
              </li>
            ))}
          </ul>
          <p>
            <Link href="/copyright">{t("archive_copyright_note")}</Link>
          </p>
        </section>

        <section id="contribute">
          <h3>{t("archive_contribute_title")}</h3>
          <p>{t("archive_contribute_info")}</p>
          <ol>
            <li>{t("archive_contribute_step1")}</li>
            <li>{t("archive_contribute_step2")}</li>
            <li>{t("archive_contribute_step3")}</li>
            <li>{t("archive_contribute_step4")}</li>
            <li>{t("archive_contribute_step5")}</li>
          </ol>
          <p>{t("archive_contribute_note")}</p>
          <ul>
            <li>
              <a
                href="https://github.com/swmr71/MinecraftKaguyaWorld"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("archive_contribute_link")}
              </a>
            </li>
            <li>
              <Link href="/archive/contribute">
                {t("archive_contribute_web")}
              </Link>
            </li>
            <li>
              <Link href="/archive/world-text">
                {t("archive_contribute_tool")}
              </Link>
            </li>
          </ul>
        </section>

        <section id="docs">
          <h3>{t("archive_docs_title")}</h3>
          <p>{t("archive_docs_info")}</p>
          <ul>
            <li>
              <Link href="/gameinfo/connect">
                {t("gameinfo_connect_title")}
              </Link>
            </li>
            <li>
              <Link href="/gameinfo/build-manual">
                {t("gameinfo_build_manual_title")}
              </Link>
            </li>
            <li>
              <Link href="/gameinfo/wra">{t("gameinfo_wra_title")}</Link>
            </li>
            <li>
              <Link href="/gameinfo/economy">
                {t("gameinfo_economy_title")}
              </Link>
            </li>
            <li>
              <Link href="/gameinfo/tools">{t("gameinfo_tools_title")}</Link>
            </li>
            <li>
              <Link href="/archive/world-text">
                {t("archive_docs_worldtext")}
              </Link>
            </li>
            <li>
              <Link href="/system">{t("archive_docs_system")}</Link>
            </li>
            <li>
              <a
                href="/docs/report_2645.pdf"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("archive_docs_report")}
              </a>
            </li>
          </ul>
        </section>
      </main>
    </>
  );
}
