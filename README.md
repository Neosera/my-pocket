# My Pocket

自己做的 Chrome 密碼管理擴充功能:自動填入、強密碼、兩步驗證碼、passkey、加密備份。沒有伺服器,沒有第三方套件,不用建置。

*A small, self-hosted Chrome password manager with no server, no dependencies and no build step. The UI is in Traditional Chinese. The vault is stored **unencrypted** in your browser profile; only backups are encrypted.*

![My Pocket 畫面](docs/screenshot.png)

## 使用前請先知道

- **密碼在這台電腦上是明文存放**(`chrome.storage.local`),沒有主密碼。能使用你電腦帳號的人或惡意程式就可能讀到。備份檔則有加密。
- **使用 passkey 只要點一下確認**,沒有指紋或密碼把關,但會向網站回報「已驗證使用者」。
- 這是個人專案,**沒有經過專業安全審查**,請自行評估風險。

## 安裝

需要 Chrome 126 以上。

1. 下載這個專案,放在**固定的資料夾**。
2. 打開 `chrome://extensions`,開啟右上角的「開發人員模式」。
3. 按「載入未封裝項目」,選這個資料夾。

裝好就能用,不需要填任何設定。

> **不要搬動資料夾、改名,或按「移除」。** Chrome 用資料夾位置決定擴充功能 ID,位置一變就是另一個空的 My Pocket。要搬動時請先備份,搬好後再還原。

更新時覆蓋檔案,在 `chrome://extensions` 按「重新載入」,再重新整理網頁。填過 Google 用戶端 ID 的話,`manifest.json` 會被蓋掉,要再填一次。

## 放入你的資料

- **從其他管理器匯入**:設定 → 從其他管理器匯入。支援 Chrome、Edge、Firefox、Proton Pass、Bitwarden、1Password、LastPass 匯出的 CSV。會加進現有資料,不會覆蓋。匯入後請刪掉 CSV,它是明文。
- **邊用邊存**:在網站登入後,右上角會詢問要不要儲存。
- **手動新增**:點 My Pocket 圖示,按 +。

## 功能

- **自動填入**:點登入欄位就會列出這個網站的帳號。依可註冊網域比對,HTTPS 網站的帳號不會填進 HTTP 頁面。
- **強密碼**:在註冊頁點密碼欄就能產生並填入。
- **兩步驗證碼(TOTP)**:貼上金鑰或 `otpauth://` 連結。
- **Passkey**:建立與登入時由 My Pocket 接手,也可以選「改用其他方式」。不支援內嵌頁面(iframe)和網站的 passkey 自動建議。
- **其他**:資料夾、隱私遮罩、垃圾桶(保留 90 天)。

## 備份

設定 → 啟用自動備份,設一個備份密碼。**忘記密碼就打不開**,請寫在紙上。

- 有變動就更新同一個檔案:`下載/My Pocket/My Pocket 備份.json`,最多每小時一次。
- 以 AES-256-GCM 加密,金鑰由備份密碼以 PBKDF2-SHA256(60 萬次)產生。
- 資料突然少一半以上時會暫停,確認後才覆蓋。
- Chrome 的「下載每個檔案前先詢問儲存位置」必須關閉。

### 同時上傳到自己的 Google 雲端硬碟(選用)

只上傳加密後的備份,而且只能存取 My Pocket 自己建立的檔案。

設定就是交換兩個 ID:把**擴充功能 ID** 交給 Google,換來**用戶端 ID**,填回 `manifest.json`。

**1. 複製擴充功能 ID**

在 `chrome://extensions` 的 My Pocket 卡片上就看得到,是 32 個小寫字母。啟用自動備份後,也可以在設定 → 自動備份裡一鍵複製。

**2. 在 [Google Cloud](https://console.cloud.google.com) 取得用戶端 ID**

1. 建立專案,名稱隨意。
2. 搜尋並啟用 **Google Drive API**。
3. 打開 **Google Auth Platform**,填應用程式名稱與電郵,對象選「外部」。
4. 在「目標對象」把自己的 Gmail 加入測試使用者。
5. 在「用戶端」建立用戶端,類型選「**Chrome 擴充功能**」,項目 ID 貼上剛才複製的 ID。
6. 複製得到的用戶端 ID(`….apps.googleusercontent.com`)。

**3. 填進 `manifest.json`**

用記事本打開,只換這一行引號裡的字。整個專案只有這裡要改:

```json
"client_id": "換成你的用戶端 ID",
```

**4. 連接**

在 `chrome://extensions` 重新載入 My Pocket,再到設定 → 自動備份 → 連接 Google 雲端硬碟。出現「Google 尚未驗證這個應用程式」是正常的,因為它是你自己建立的,繼續即可。

**5. 取消 7 天限制**

「測試」狀態的授權每 7 天失效,要重新連接。想長期使用,就發布應用程式:

1. Fork 這個專案,在 Settings → Pages 選 `main` 分支的 `/docs`,得到自己的網頁。
2. 在 Google Auth Platform 的「品牌」填入以下三項。不要上傳標誌,否則需要 Google 審核。
   - 首頁:`https://你的帳號.github.io/my-pocket/`
   - 隱私權政策:`https://你的帳號.github.io/my-pocket/privacy.html`
   - 授權網域:`你的帳號.github.io`
3. 在「目標對象」按「發布應用程式」,再到 My Pocket 停止上傳並重新連接一次。

## 會連到哪裡

- 你儲存的網站,以及它指定的圖示網址:取得網站圖示。
- Google Drive:只有連接雲端備份後才會。

## 程式結構

| 檔案 | 用途 |
|---|---|
| `background.js` | 處理網頁的要求,檢查來源後才讀寫密碼庫 |
| `content.js` | 網頁上的填入選單、passkey 視窗、儲存提示 |
| `passkey-inject.js` | 在網頁環境接管 `navigator.credentials` |
| `popup.*`、`settings.js`、`state.js`、`ui.js` | 彈窗:主畫面、設定、狀態、共用元件 |
| `store.js` | 密碼庫的讀寫、垃圾桶、匯入、還原 |
| `lib.js`、`passkey.js`、`favicon.js`、`psl.js` | 網域比對與 TOTP、WebAuthn、網站圖示、公共後綴清單 |
| `backup.js`、`cloud.js` | 加密備份、Google 雲端硬碟 |

## 測試

```
node --test test/unit.mjs
python test/e2e/run.py
```

第二行在暫存的 Chromium 裡實際操作擴充功能,需要先執行 `pip install playwright` 與 `playwright install chromium`。

## 授權

[MIT](LICENSE)。例外:`psl.js` 的網域清單來自 [Public Suffix List](https://publicsuffix.org)(MPL 2.0),`ui.js` 的圖示來自 [Lucide](https://lucide.dev)(ISC)。
