# 墨讀多作品 GitHub Pages 閱讀器

為長篇 Markdown 小說與手機閱讀打造的靜態書架，由 Agent 與指令列腳本直接維護，部署於 GitHub Pages。

## 資料夾結構

```text
reader/
├─ index.html                         書架與手機閱讀頁
├─ assets/                            樣式、Markdown 解析與閱讀器腳本
├─ tools/
│  └─ sync-library.mjs                跨平台書庫同步、圖片 SHA-256 去重與孤兒圖清理
├─ tests/
│  └─ validate.mjs                    書庫結構、字數、圖片存在性與零重複驗證
└─ library/
   ├─ catalog.json                    全書架清單（由 sync-library.mjs 自動更新）
   └─ books/
      └─ <book-id>/
         ├─ book.json                 章節清單與字數統計（自動更新）
         ├─ cover.webp                作品封面（輕量化 WebP）
         ├─ chapters/                 完成的正文章節（.md）
         └─ images/                   語意命名且去重後的輕量化插圖（.webp）
```

## 圖片與空間規範

- 原始無損 PNG 保留在本機 `production/`，**不直接放進 GitHub Pages**。
- `reader/` 內的封面與正文插圖統一採用高畫質 **WebP** 並加上章節前綴命名（避免手動插入造成的 `-2`/`-3` 重複編號）。
- `tools/sync-library.mjs` 內建 **SHA-256 圖片去重**與 **`--prune-images` 孤兒圖清理**，`tests/validate.mjs` 會強制驗證零重複圖與零孤兒圖。

## 更新與發布流程

1. 更新 `library/books/<book-id>/chapters/` 與 `images/`。
2. 執行同步與驗證：

```bash
node tools/sync-library.mjs --prune-images
node tests/validate.mjs
```

3. 推送到 GitHub Pages：

```bash
git add -A
git commit -m "更新書庫內容"
git push origin main
```
