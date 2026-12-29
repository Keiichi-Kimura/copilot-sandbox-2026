# copilot-sandbox-2026
GitHub Copilot 実験用リポジトリ

## 5/3/1 トレーニング管理アプリ

仕様は [docs/spec.md](./docs/spec.md) を参照してください。

ES Modulesを使うため、`index.html` を直接開かず、ローカルサーバー経由で開きます。

```sh
python3 -m http.server 8000 --bind 127.0.0.1
# ブラウザで http://localhost:8000 を開く
```

テストは `node --test` で実行します。

### iPhoneのホーム画面に追加する

1. iPhoneからアクセスできるURL（HTTPSでの配信を推奨）をSafariで開きます。
2. 共有メニューの「ホーム画面に追加」を選びます。
3. 追加したアイコンから起動すると、アドレスバーのない全画面で表示されます。

- ホーム画面版の保存データはSafariとは別です。Safariの記録を引き継ぐ場合は、SafariでJSONをエクスポートし、ホーム画面版でインポートしてください。
- Service Workerは未対応のため、オフラインでの起動は保証されません。
