# myhub

個人用ライフハブ PWA。タスク・メモ・日記を一箇所で管理し、AI連携・端末間同期もできる。

## 構成

- 純粋な HTML / CSS / JS (ビルドステップなし)
- データ保管: ブラウザの IndexedDB (Dexie.js)
- 端末間同期: GitHub Private Repo (Personal Access Token 認証)
- AI 連携: claude.ai を新タブで開いてプロンプトを貼り付け

## ローカルで動作確認

任意のブラウザで `index.html` をダブルクリック。あるいは簡易サーバ:

```powershell
# Python が入っていれば
python -m http.server 8080
# その後 http://localhost:8080 を開く
```

## GitHub Pages で公開 (本番)

1. GitHub に新しいリポジトリを作成 (例: `myhub`)
2. このフォルダをコミット & プッシュ
3. リポジトリの Settings → Pages → Branch: main / root を選択
4. 数分後 `https://<ユーザー名>.github.io/myhub/` でアクセス可

## データ同期用 リポジトリ準備

1. GitHub で**別の private リポジトリ**を作成 (例: `myhub-data`)
2. README だけ置いた空状態で OK
3. Settings → Developer settings → Personal access tokens → **Fine-grained token** 発行
   - Repository access: `myhub-data` のみ
   - Permissions: Contents → Read and write
4. アプリの「設定」タブに owner / repo / token を入力 → 保存

## iPhone でのインストール

1. Safari で公開URLを開く
2. 共有ボタン → 「ホーム画面に追加」
3. アイコンタップで起動

## バックアップ

設定タブから JSON エクスポート/インポート可能。
