# MCツクヨミ制作委員会 公式サイト

MCツクヨミ制作委員会の公式ウェブサイトです。Minecraft上に「超かぐや姫！」の舞台・ツクヨミを再現するプロジェクトや、コミュニティの活動を紹介します。

## 必要な環境

- Node.js 20以降
- Webブラウザー

## 開発・起動

```bash
npm install
npm run dev     # 開発サーバー (http://localhost:3000)
npm run build   # 本番ビルド
npm run start   # 本番サーバー（build後。PORT環境変数でポート変更）
```

## 主な構成

- `src/app/` — Next.js (App Router) のページ。`(site)/` 配下がヘッダー・フッター付きの通常ページ
- `src/components/` — 共通ヘッダー、フッター、言語切り替えなどのコンポーネント
- `src/lib/` — 言語判定・メタデータ・メンバー一覧／トップページデータの読み込み
- `src/middleware.ts` — `?lang=` のCookie保存とパス情報の受け渡し
- `messages/` — 多言語テキスト（10言語、`ja.json` が基準）
- `public/` — CSS、JavaScript、画像、robots.txt など（`/assets/...` として配信）
- `data/homepage.json` — トップページの内容（`tools/editor.php` で編集）
- `data/members.csv` — 協力者一覧
- `tools/` — 開発用ツール
- `vendor/world-text/` — ワールド⇔テキスト変換ツール（MinecraftKaguya リポジトリからのコピー。直接編集しない）
- `src/app/api/contribute/` と `/archive/contribute` — ログインなしの投稿。統一ファイル（`.worldtext`。テキスト形式のフォルダ全体のzip。変換ページで `.mcworld` から作る。`.mcworld` は受け付けない）を、現在のワールド（GitHub リポジトリの main）と
  比べて、追加・変更されたチャンクだけを取り出し、管理者向けの Pull Request を自動で作る（承認とマージは管理者が GitHub で行う）。
  `git` コマンドと、GitHub への接続が必要。設定は次の環境変数（`src/lib/contribute.ts` の先頭にも記載）:
  - `CONTRIB_GITHUB_TOKEN`（必須。未設定だと「変更を確認」だけ使えて、投稿は 503）: 対象リポジトリの Contents と Pull requests に書き込める
    fine-grained トークン。**リポジトリには置かず、サーバーの環境変数にだけ設定する**
  - `CONTRIB_REPO`（既定 `swmr71/MinecraftKaguyaWorld`）、`CONTRIB_BASE_BRANCH`（既定 `main`）、`CONTRIB_CACHE_DIR`（既定は一時フォルダ内）
  - 制限: 変更は 400 チャンクまで、IP ごとに 1 時間に確認 10 回・投稿 3 回（全体で 20 回）、開いたままの投稿 PR は 30 件まで
  - 取り込み先の `world/world.json` が無い（まだワールドが入っていない）間は、投稿できない
- `src/app/api/world-text/` — 上記を子プロセスで呼び出す変換API。ページは `/archive/world-text`。
  アップロードは64MB・展開後400MB・同時2件・1回90秒までに制限し、一時ファイルは変換後すぐ削除する。
  変換する範囲は X・Z とも -1000〜1000（ブロック座標）に固定（`src/lib/worldText.ts` の `FIXED_RANGE`。利用者は変更できない）

## よく使うコマンド

```bash
npm run check:lang   # 翻訳キーの過不足と、ソース内で使われているキーの存在を検査
npm run typecheck    # TypeScriptの型チェック
npm run optimize     # 画像の最適化（ドライラン）
```

## 運用上の注意

サイトは Node.js サーバーで動作します（以前の PHP + Apache 構成とは異なります）。旧URL（`/index.php`、`/pages/*.php`）は新URLへ恒久リダイレクトします。デプロイは手動です。ライセンスは設定しておらず、著作権は権利者に帰属します。
