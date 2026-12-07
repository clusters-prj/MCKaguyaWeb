# vendor/world-text

MinecraftKaguya リポジトリの `管理ツール/world-text` を、そのままコピーしたものです
（`src/`、`cli.js`、`package.json`）。`/api/world-text` が子プロセスとして `cli.js` を起動します。

- ここを直接編集しないでください。変更は MinecraftKaguya 側で行い、このフォルダへ再コピーします。
- `package.json`（`"type"` 指定なし = CommonJS）は、サイト本体の `"type": "module"` の影響を受けないために必要です。
- 使い方・テキスト形式の詳細は MinecraftKaguya の `管理ツール/world-text/README.md` を参照してください。
