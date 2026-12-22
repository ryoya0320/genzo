# film

ふたりで書く日記×アルバムのウェブアプリです。写真と一緒に毎日のことを残して、タイムラインやカレンダーで振り返れます。ブラウザとホーム画面追加（PWA）で使えます。

公開URL: https://myfilm.us.ci

## 構成

- `index.html` / `app.js` / `style.css` … アプリ本体
- `admin.html` / `admin.js` … 管理画面
- `sw.js` … プッシュ通知と、オフラインでも開けるようにするキャッシュ
- `version.json` … 自動更新で見る版番号
- `manifest.webmanifest` … ホーム画面追加用
- `mushin.woff2` … 表示用フォント「無心」
- `icon-180.png` / `icon-192.png` / `icon-512.png` … アイコン

認証とデータ保存は Firebase（Authentication / Firestore）です。写真は圧縮した JPEG を Firestore に分けて保存しています。

## 版の上げ方

機能を変えたら `app.js` の `APP_VERSION` と `version.json` の `version` を同じ番号に揃えます。`index.html` の `style.css` と `app.js` の `?v=` も合わせて更新すると、古いファイルが残りにくくなります。

## 管理画面

管理画面の保護は、いまはブラウザ側のメール確認が中心です。本当の保護は Firestore のルールで行う必要があります。ルールはこのリポジトリには含まれていません。
