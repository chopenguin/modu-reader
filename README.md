# 墨讀 GitHub Pages 小說閱讀器

這個資料夾是一個可直接發布到 GitHub Pages 的靜態網站，不需要 Node.js、資料庫或持續開機的電腦。

## 資料夾用途

```text
github-pages-reader/
├─ index.html                  手機與電腦閱讀頁
├─ admin.html                  電腦書庫管理頁
├─ library/
│  ├─ library.json            章節清單與書庫名稱
│  ├─ chapters/               把 .md 小說章節放在這裡
│  └─ images/                 小說圖片
├─ 更新書庫.cmd               掃描章節並重建 library.json
└─ 啟動本機管理.cmd           在電腦 Chrome 開啟管理頁
```

## 第一次放入自己的小說

### 方法一：使用管理頁（推薦）

1. 雙擊 `啟動本機管理.cmd`。
2. Chrome 會開啟「墨讀書庫管理」。
3. 按「選擇網站資料夾」。
4. 選擇最外層的 `github-pages-reader` 資料夾，不是 `library` 子資料夾。
5. 按左側的「＋ 加入章節」，一次選擇多個 `.md`。
6. 章節會複製到 `library/chapters`，並自動更新書庫清單。

### 方法二：直接複製檔案

1. 把所有 `.md` 放進 `library/chapters`。
2. 建議命名為 `01-第一章.md`、`02-第二章.md`、`10-第十章.md`。
3. 雙擊 `更新書庫.cmd`，它會依檔名中的數字排序並更新 `library/library.json`。

## 在正文任意位置插入圖片

### 使用管理頁

1. 在管理頁左側選擇章節。
2. 在中間的 Markdown 正文編輯器點一下，把游標放在圖片要出現的位置。
3. 按右上角綠色的「在游標位置插入圖片」。
4. 填寫圖片說明並選擇 JPG、PNG、GIF 或 WebP。
5. 按「插入圖片」。

管理頁會同時完成兩件事：

- 把圖片複製到 `library/images`。
- 在目前游標位置插入 Markdown 圖片語法並儲存章節。

### 手動插入

先把圖片放入 `library/images`，再於章節正文任何兩段之間加入：

```markdown
前一段正文。

![雨後的車站月台](../images/station.jpg)

後一段正文。
```

圖片路徑是從 `library/chapters` 指向 `library/images`，所以前面需要 `../images/`。

## 本機預覽

雙擊 `啟動本機管理.cmd`，保持 PowerShell 視窗開啟：

- 管理頁可編輯章節與插圖。
- 點上方「查看閱讀頁」可預覽手機閱讀介面。
- 完成後回到 PowerShell 視窗按 `Ctrl+C` 結束。

不要直接雙擊 `index.html` 測試閱讀器，因為瀏覽器通常不允許本機 HTML 自動讀取其他 `.md` 檔案。

## 發布到 GitHub Pages

1. 在 GitHub 建立一個新的公開 repository，例如 `modu-reader`。
2. 進入該 repository，選擇 **Add file → Upload files**。
3. 上傳本資料夾內的所有內容。`index.html` 必須位於 repository 最外層。
4. 完成 Commit。
5. 打開 **Settings → Pages**。
6. 在 **Build and deployment**：
   - Source 選擇 **Deploy from a branch**
   - Branch 選擇 **main**
   - Folder 選擇 **/(root)**
7. 按 **Save**，等待 GitHub 完成發布。

網址通常是：

```text
https://你的GitHub帳號.github.io/repository名稱/
```

GitHub Pages 網站是公開的。不要放入不希望他人取得的小說、私人筆記或含個人資料的圖片。

## 日後更新

1. 在本機 `github-pages-reader` 資料夾加入或修改章節與圖片。
2. 使用管理頁儲存，或雙擊 `更新書庫.cmd`。
3. 將有變動的檔案再次提交到 GitHub。
4. GitHub Pages 完成更新後，在手機重新整理網頁。

若經常更新，建議安裝 GitHub Desktop：把這個資料夾設為本機 repository，之後只需 **Commit to main → Push origin**。

## 支援的 Markdown

- `#` 到 `######` 標題
- 粗體、斜體、刪除線、行內程式碼
- 引言、分隔線、編號與項目清單
- 程式碼區塊
- 網頁連結
- Markdown 圖片

閱讀頁另有章節目錄、全文搜尋、閱讀進度、圖片放大、三種主題、字型、字級、行距及欄寬設定。
