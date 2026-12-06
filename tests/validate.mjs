import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const rootDir = fileURLToPath(root);
const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"]);

async function exists(relPath) {
  const info = await stat(new URL(relPath, root));
  assert.ok(info.isFile(), `${relPath} should be a file`);
}

async function missing(relPath) {
  await assert.rejects(
    stat(new URL(relPath, root)),
    (error) => error && error.code === "ENOENT",
    `${relPath} should not exist`
  );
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

for (const filePath of [
  "index.html",
  ".nojekyll",
  "assets/styles.css",
  "assets/markdown.js",
  "assets/reader.js",
  "assets/modu-icon.png",
  "library/catalog.json",
  "tools/sync-library.mjs",
]) {
  await exists(filePath);
}

for (const removedPath of [
  "admin.html",
  "assets/admin.js",
  "更新書庫.cmd",
  "啟動本機管理.cmd",
  "library/library.json",
  "library/chapters",
  "library/images",
  "library/cover.png",
]) {
  await missing(removedPath);
}

const [indexHtml, markdownJs, readerJs, catalogText, styles] = await Promise.all([
  readFile(new URL("index.html", root), "utf8"),
  readFile(new URL("assets/markdown.js", root), "utf8"),
  readFile(new URL("assets/reader.js", root), "utf8"),
  readFile(new URL("library/catalog.json", root), "utf8"),
  readFile(new URL("assets/styles.css", root), "utf8"),
]);

assert.match(indexHtml, /id="bookshelfPage"/);
assert.match(indexHtml, /id="bookGrid"/);
assert.match(indexHtml, /id="backToShelf"/);
assert.match(indexHtml, /id="episodePicker"/);
assert.match(indexHtml, /id="chooseEpisodes"/);
assert.match(indexHtml, /viewport-fit=cover/);
assert.doesNotMatch(indexHtml, /admin\.html/);
assert.doesNotMatch(readerJs, /admin\.html/);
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

for (const [name, source] of [
  ["markdown.js", markdownJs],
  ["reader.js", readerJs],
]) {
  assert.doesNotThrow(() => new vm.Script(source, { filename: name }));
}

const markdownContext = {
  window: {},
  document: { baseURI: "https://example.github.io/modu-reader/" },
  URL,
};
vm.createContext(markdownContext);
vm.runInContext(markdownJs, markdownContext);
const imageExample = markdownContext.window.ModuMarkdown.parse(
  "前一段正文。\n\n![月台](../images/station.webp)\n\n後一段正文。",
  {
    baseUrl: new URL("library/books/demo/chapters/01.md", "https://example.github.io/modu-reader/"),
    idPrefix: "test",
  }
);
assert.match(imageExample.html, /前一段正文/);
assert.match(imageExample.html, /<figure class="story-image">/);
assert.match(imageExample.html, /https:\/\/example\.github\.io\/modu-reader\/library\/books\/demo\/images\/station\.webp/);
assert.ok(imageExample.html.indexOf("前一段正文") < imageExample.html.indexOf("story-image"));
assert.ok(imageExample.html.indexOf("story-image") < imageExample.html.indexOf("後一段正文"));

const catalog = JSON.parse(catalogText);
assert.ok(Array.isArray(catalog.books) && catalog.books.length > 0, "catalog should contain at least one book");
const ids = new Set();
const directories = new Set();
let totalChapters = 0;
let totalImages = 0;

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
  const referencedImages = new Set();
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
        const resolvedUrl = new URL(target, chapterUrl);
        const imageInfo = await stat(resolvedUrl);
        assert.ok(imageInfo.isFile(), `${chapterPath} image should exist: ${target}`);
        referencedImages.add(fileURLToPath(resolvedUrl));
      }
    }
  }

  // Ensure zero orphan or duplicate images inside each book's images/
  const imagesDir = path.join(rootDir, "library", book.directory, "images");
  let imageFiles = [];
  try {
    imageFiles = (await readdir(imagesDir, { withFileTypes: true }))
      .filter((e) => e.isFile() && IMAGE_EXTS.has(path.extname(e.name).toLowerCase()))
      .map((e) => path.join(imagesDir, e.name));
  } catch {
    imageFiles = [];
  }

  const seenHashes = new Map();
  for (const imgPath of imageFiles) {
    assert.ok(referencedImages.has(imgPath), `orphan unreferenced image: ${path.relative(rootDir, imgPath)}`);
    const digest = createHash("sha256").update(await readFile(imgPath)).digest("hex");
    assert.ok(
      !seenHashes.has(digest),
      `duplicate image content: ${path.relative(rootDir, imgPath)} matches ${path.relative(rootDir, seenHashes.get(digest) || "")}`
    );
    seenHashes.set(digest, imgPath);
    totalImages += 1;
  }

  const calculatedMinutes = calculatedWords ? Math.ceil(calculatedWords / 500) : 0;
  assert.equal(Number(manifest.wordCount), calculatedWords, `${book.id} manifest wordCount should match its chapters`);
  assert.equal(Number(manifest.readingMinutes), calculatedMinutes, `${book.id} manifest readingMinutes should match its word count`);
  assert.equal(Number(book.wordCount), calculatedWords, `${book.id} catalog wordCount should match its chapters`);
  assert.equal(Number(book.readingMinutes), calculatedMinutes, `${book.id} catalog readingMinutes should match its word count`);
  totalChapters += manifest.chapters.length;
}

assert.equal(catalog.books.find((book) => book.id === "k-on-college")?.readingMode, "episodes", "K-ON college should use episode selection");

console.log(
  `Validated multi-book GitHub Pages reader with ${catalog.books.length} book(s), ${totalChapters} chapter(s), and ${totalImages} deduplicated image(s).`
);
