import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import vm from "node:vm";

const root = new URL("../", import.meta.url);

async function exists(path) {
  const info = await stat(new URL(path, root));
  assert.ok(info.isFile(), `${path} should be a file`);
}

for (const path of [
  "index.html",
  "admin.html",
  ".nojekyll",
  "assets/styles.css",
  "assets/markdown.js",
  "assets/reader.js",
  "assets/admin.js",
  "library/catalog.json",
  "更新書庫.cmd",
  "啟動本機管理.cmd",
]) await exists(path);

const [indexHtml, adminHtml, markdownJs, readerJs, adminJs, catalogText, styles] = await Promise.all([
  readFile(new URL("index.html", root), "utf8"),
  readFile(new URL("admin.html", root), "utf8"),
  readFile(new URL("assets/markdown.js", root), "utf8"),
  readFile(new URL("assets/reader.js", root), "utf8"),
  readFile(new URL("assets/admin.js", root), "utf8"),
  readFile(new URL("library/catalog.json", root), "utf8"),
  readFile(new URL("assets/styles.css", root), "utf8"),
]);

assert.match(indexHtml, /id="bookshelfPage"/);
assert.match(indexHtml, /id="bookGrid"/);
assert.match(indexHtml, /id="backToShelf"/);
assert.match(indexHtml, /viewport-fit=cover/);
assert.match(adminHtml, /新增作品/);
assert.match(adminHtml, /id="chooseCover"/);
assert.match(adminHtml, /在游標位置插入圖片/);
assert.match(adminJs, /showDirectoryPicker/);
assert.match(adminJs, /selectionStart/);
assert.match(adminJs, /\.\.\/images\//);
assert.match(adminJs, /catalog\.json/);
assert.match(adminJs, /saveCover/);
assert.match(styles, /caret-color:\s*#a8ffbb/);
assert.match(styles, /\[hidden]\s*\{\s*display:\s*none\s*!important/);
assert.match(styles, /\.book-grid/);
assert.match(readerJs, /library\/catalog\.json/);
assert.match(readerJs, /modu-pages-progress-v2/);
assert.match(readerJs, /blockIndex/);
assert.match(readerJs, /chapterFile/);
assert.match(markdownJs, /story-image/);

for (const [name, source] of [["markdown.js", markdownJs], ["reader.js", readerJs], ["admin.js", adminJs]]) {
  assert.doesNotThrow(() => new vm.Script(source, { filename: name }));
}

const markdownContext = { window: {}, document: { baseURI: "https://example.github.io/modu-reader/" }, URL };
vm.createContext(markdownContext);
vm.runInContext(markdownJs, markdownContext);
const imageExample = markdownContext.window.ModuMarkdown.parse(
  "前一段正文。\n\n![月台](../images/station.jpg)\n\n後一段正文。",
  { baseUrl: new URL("library/books/demo/chapters/01.md", "https://example.github.io/modu-reader/"), idPrefix: "test" },
);
assert.match(imageExample.html, /前一段正文/);
assert.match(imageExample.html, /<figure class="story-image">/);
assert.match(imageExample.html, /https:\/\/example\.github\.io\/modu-reader\/library\/books\/demo\/images\/station\.jpg/);
assert.ok(imageExample.html.indexOf("前一段正文") < imageExample.html.indexOf("story-image"));
assert.ok(imageExample.html.indexOf("story-image") < imageExample.html.indexOf("後一段正文"));

const catalog = JSON.parse(catalogText);
assert.ok(Array.isArray(catalog.books) && catalog.books.length > 0, "catalog should contain at least one book");
const ids = new Set();
let totalChapters = 0;
for (const book of catalog.books) {
  assert.match(book.id, /^[a-z0-9][a-z0-9-]*$/i);
  assert.ok(!ids.has(book.id), `duplicate book id: ${book.id}`);
  ids.add(book.id);
  assert.match(book.manifest, /(?:^|\/)\w[^/]*\.json$/i);
  await exists(`library/${book.manifest}`);
  if (book.cover) await exists(`library/${book.cover}`);
  const manifest = JSON.parse(await readFile(new URL(`library/${book.manifest}`, root), "utf8"));
  assert.ok(Array.isArray(manifest.chapters), `${book.id} chapters should be an array`);
  assert.equal(Number(book.chapterCount), manifest.chapters.length, `${book.id} chapterCount should match`);
  for (const chapter of manifest.chapters) {
    assert.match(chapter.file, /^chapters\/.+\.(md|markdown|txt)$/i);
    const manifestDirectory = book.manifest.includes("/") ? book.manifest.slice(0, book.manifest.lastIndexOf("/") + 1) : "";
    await exists(`library/${manifestDirectory}${chapter.file}`);
  }
  totalChapters += manifest.chapters.length;
}

console.log(`Validated multi-book GitHub Pages reader with ${catalog.books.length} book(s) and ${totalChapters} chapter(s).`);
