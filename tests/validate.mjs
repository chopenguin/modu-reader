import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import vm from "node:vm";

const root = new URL("../", import.meta.url);

async function exists(path) {
  const info = await stat(new URL(path, root));
  assert.ok(info.isFile(), `${path} should be a file`);
}

async function missing(path) {
  await assert.rejects(stat(new URL(path, root)), (error) => error && error.code === "ENOENT", `${path} should not exist`);
}

function readableCharacterCount(content) {
  const plainText = String(content || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/g, " ");
  return (plainText.match(/[\p{L}\p{N}]/gu) || []).length;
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

const [indexHtml, adminHtml, markdownJs, readerJs, adminJs, catalogText, styles, updateScript] = await Promise.all([
  readFile(new URL("index.html", root), "utf8"),
  readFile(new URL("admin.html", root), "utf8"),
  readFile(new URL("assets/markdown.js", root), "utf8"),
  readFile(new URL("assets/reader.js", root), "utf8"),
  readFile(new URL("assets/admin.js", root), "utf8"),
  readFile(new URL("library/catalog.json", root), "utf8"),
  readFile(new URL("assets/styles.css", root), "utf8"),
  readFile(new URL("tools/update-library.ps1", root), "utf8"),
]);

assert.match(indexHtml, /id="bookshelfPage"/);
assert.match(indexHtml, /id="bookGrid"/);
assert.match(indexHtml, /id="backToShelf"/);
assert.match(indexHtml, /viewport-fit=cover/);
assert.match(adminHtml, /新增作品/);
assert.match(adminHtml, /id="chooseCover"/);
assert.match(adminHtml, /在游標位置插入圖片/);
assert.match(adminHtml, /id="deleteBook"/);
assert.match(adminHtml, /id="deleteChapter"/);
assert.match(adminHtml, /id="readingMode"/);
assert.match(indexHtml, /id="episodePicker"/);
assert.match(indexHtml, /id="chooseEpisodes"/);
assert.match(adminJs, /showDirectoryPicker/);
assert.match(adminJs, /selectionStart/);
assert.match(adminJs, /\.\.\/images\//);
assert.match(adminJs, /catalog\.json/);
assert.match(adminJs, /saveCover/);
assert.match(adminJs, /deleteCurrentChapter/);
assert.match(adminJs, /deleteCurrentBook/);
assert.match(adminJs, /removeEntry\(chapterName\)/);
assert.match(adminJs, /removeEntry\(parts\[1\], \{ recursive: true \}\)/);
assert.match(styles, /caret-color:\s*#a8ffbb/);
assert.match(styles, /\[hidden]\s*\{\s*display:\s*none\s*!important/);
assert.match(styles, /\.book-grid/);
assert.match(styles, /\.book-meta/);
assert.match(readerJs, /library\/catalog\.json/);
assert.match(readerJs, /modu-pages-progress-v2/);
assert.match(readerJs, /blockIndex/);
assert.match(readerJs, /chapterFile/);
assert.match(readerJs, /migrateProgressAliases/);
assert.match(readerJs, /formatWordCount/);
assert.match(readerJs, /formatReadingTime/);
assert.match(readerJs, /renderEpisodePicker/);
assert.match(readerJs, /openEpisode/);
assert.match(markdownJs, /story-image/);
assert.doesNotMatch(adminJs, /readTextFile\(libraryHandle, "library\.json"/);
assert.doesNotMatch(updateScript, /legacyManifestPath|manifest = "library\.json"/);

for (const legacyPath of ["library/library.json", "library/chapters", "library/images", "library/cover.png"]) {
  await missing(legacyPath);
}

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
const directories = new Set();
let totalChapters = 0;
for (const book of catalog.books) {
  assert.match(book.id, /^[a-z0-9][a-z0-9-]*$/i);
  assert.ok(!ids.has(book.id), `duplicate book id: ${book.id}`);
  ids.add(book.id);
  assert.match(book.directory, /^books\/[a-z0-9][a-z0-9-]*$/i);
  assert.ok(!directories.has(book.directory), `duplicate book directory: ${book.directory}`);
  directories.add(book.directory);
  assert.equal(book.manifest, `${book.directory}/book.json`);
  if (book.cover) assert.ok(book.cover.startsWith(`${book.directory}/`), `${book.id} cover should be inside its book directory`);
  await exists(`library/${book.manifest}`);
  if (book.cover) await exists(`library/${book.cover}`);
  const manifest = JSON.parse(await readFile(new URL(`library/${book.manifest}`, root), "utf8"));
  assert.ok(["continuous", "episodes"].includes(book.readingMode), `${book.id} catalog readingMode should be valid`);
  assert.equal(manifest.readingMode, book.readingMode, `${book.id} readingMode should match its manifest`);
  assert.ok(Array.isArray(manifest.chapters), `${book.id} chapters should be an array`);
  assert.equal(Number(book.chapterCount), manifest.chapters.length, `${book.id} chapterCount should match`);
  let calculatedWords = 0;
  for (const chapter of manifest.chapters) {
    assert.match(chapter.file, /^chapters\/.+\.(md|markdown|txt)$/i);
    const chapterPath = `library/${book.directory}/${chapter.file}`;
    await exists(chapterPath);
    const chapterUrl = new URL(chapterPath, root);
    const chapterText = await readFile(chapterUrl, "utf8");
    calculatedWords += readableCharacterCount(chapterText);
    for (const match of chapterText.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = match[1].trim().replace(/^<|>$/g, "").split(/\s+["']/)[0];
      if (!/^(?:https?:|data:)/i.test(target)) {
        const imageInfo = await stat(new URL(target, chapterUrl));
        assert.ok(imageInfo.isFile(), `${chapterPath} image should exist: ${target}`);
      }
    }
  }
  const calculatedMinutes = calculatedWords ? Math.ceil(calculatedWords / 500) : 0;
  assert.equal(Number(manifest.wordCount), calculatedWords, `${book.id} manifest wordCount should match its chapters`);
  assert.equal(Number(manifest.readingMinutes), calculatedMinutes, `${book.id} manifest readingMinutes should match its word count`);
  assert.equal(Number(book.wordCount), calculatedWords, `${book.id} catalog wordCount should match its chapters`);
  assert.equal(Number(book.readingMinutes), calculatedMinutes, `${book.id} catalog readingMinutes should match its word count`);
  totalChapters += manifest.chapters.length;
}

assert.equal(catalog.books.find((book) => book.id === "k-on-college")?.readingMode, "episodes", "K-ON college should use episode selection");

console.log(`Validated multi-book GitHub Pages reader with ${catalog.books.length} book(s) and ${totalChapters} chapter(s).`);
