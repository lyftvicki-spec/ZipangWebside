# Zipangu Design studio 日盤古紙木藝創

紙雕、3D列印、雷雕、環氧樹脂、設計稿與陶瓷藝品的電子商務網站。
支援會員註冊/登入、購物車、藍新 NewebPay 金流、付款後電子檔下載，以及完整的後端管理系統（商品 / 庫存 / 訂單 / 會員 / 電子檔）。

> 已匯入原本 soho-site.com（Shopstore）的 28 件商品與照片到本機（含庫存），匯入腳本見 `scripts/import_soho.js`。

## 技術棧

- **後端**：Node.js（>= 22.5）+ Express 4
- **資料庫**：SQLite（內建 `node:sqlite`，零安裝）
- **前端**：EJS 伺服器渲染 + 原生 CSS/JS（無需建置工具）
- **金流**：藍新 NewebPay（MPG）

## 快速開始

```bash
npm install
npm start
```

開啟瀏覽器：

- 商店前台：http://localhost:3000
- 管理後台：http://localhost:3000/admin

## 從 soho-site.com 重新匯入商品

```bash
node scripts/import_soho.js fetch    # 抓取 5 個分類頁，快取到 data/soho_products.json
node scripts/import_soho.js import   # 下載圖片並寫入資料庫（同名稱商品會略過）
```

## 預設帳號

| 角色 | Email | 密碼 |
| --- | --- | --- |
| 管理員 | admin@example.com | admin123 |
| （會員請自行註冊） | | |

> ⚠️ 上線前請務必修改 `ADMIN_EMAIL` / `ADMIN_PASSWORD`（`.env`），並刪除或重設預設管理員。

## 功能總覽

### 前台
- 首頁：五大系列導覽、最新上架
- 分類頁：6 大系列 × 子分類（紙雕：燈飾/吊飾/圖層/模型/客製寵物紙雕；3D列印：人像燈箱/寵物燈箱/人像雕塑/冰箱貼；雷雕：廟宇建築/冰箱貼/模型/玩具；環氧樹脂：圖畫/雕塑/器皿；設計稿；陶瓷器藝品）
- 商品詳情：價格、庫存、加入購物車
- 會員：註冊 / 登入 / 登出、我的訂單、我的下載
- 購物車 → 結帳 → 藍新付款 → 付款成功後下載電子檔

### 後台（/admin）
- 儀表板：商品 / 訂單 / 會員 / 營收統計、低庫存警示
- 商品管理：上架、編輯、刪除、上下架，價格、庫存、圖片、電子檔
- 電子檔管理：上傳 / 更新 / 移除 PDF、STL、DXF、AI 等設計稿
- 訂單管理：依狀態篩選、查看明細、手動調整狀態
- 會員管理：查看訂單數與消費金額、停用 / 啟用帳號

## 藍新 NewebPay 設定

1. 申請藍新商店帳號，取得 `MerchantID`、`HashKey`、`HashIV`
   - 測試環境申請：https://cwww.newebpay.com ；正式環境：https://www.newebpay.com
   - 測試環境與正式環境的帳號、商店、金鑰完全獨立
2. 編輯 `.env`：

```env
NEWEBPAY_MODE=stage        # stage = 測試環境 / production = 正式環境
NEWEBPAY_MERCHANT_ID=你的商店代號
NEWEBPAY_HASH_KEY=你的HashKey
NEWEBPAY_HASH_IV=你的HashIV
```

3. 將 `BASE_URL` 改為正式網址（例如 `https://你的網域`）
4. 付款完成通知（NotifyURL）與前台回傳（ReturnURL）已由程式帶入（`/checkout/newebpay/notify`、`/checkout/return`），不需在藍新後台另設
5. 測試環境（`NEWEBPAY_MODE=stage`）使用藍新官方測試商戶，可直接走完整流程

> 說明：本專案實作伺服器對伺服器通知（`/checkout/newebpay/notify`）驗證 `TradeSha` 並解密 `TradeInfo` 後才將訂單標記為已付款，並依此授權電子檔下載，符合藍新官方安全建議。

## 電子檔下載流程（安全性）

- 商品若為「數位商品」，管理員在商品表單上傳設計稿
- 會員付款成功（藍新通知 `Status=SUCCESS` 且 `TradeStatus=0`，驗證 `TradeSha` 通過）後，訂單狀態改為 `paid`
- 會員於「會員中心 → 我的下載」下載；後端會檢查該會員是否持有已付款且包含此商品的訂單，否則拒絕
- 檔名由系統重新命名存放於 `uploads/files/`，下載時還原原始檔名

## 目錄結構

```
├─ src/
│  ├─ server.js          # 入口
│  ├─ db.js              # SQLite schema + 種子資料
│  ├─ newebpay.js        # 藍新金流 SDK（AES 加密 / TradeSha / 通知驗證）
│  ├─ cart.js            # 購物車與訂單
│  ├─ auth.js            # 登入驗證中介層
│  ├─ routes/            # store / auth / account / checkout / admin
│  └─ views/             # EJS 模板（前台 + 後台）
├─ public/               # CSS / JS
├─ uploads/              # 商品圖片、電子檔（勿刪）
└─ data/                 # SQLite 資料庫
```

## 資料庫

自動建立於 `data/store.db`。首次啟動會建立：

- 6 大系列 22 個子分類
- 10 筆範例商品
- 預設管理員帳號

## 注意事項

- 正式上線請改用 HTTPS、並將 `SESSION_SECRET` 換成隨機長字串
- 目前 session 使用 Express 內建 MemoryStore，單一程序開發用；若要橫向擴充請改用 DB/Redis session store
- 大量並發下單時建議加上庫存交易鎖（SQLite 為單寫入者）
