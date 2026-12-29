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
