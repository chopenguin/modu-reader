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
  "library/library.json",
  "更新書庫.cmd",
  "啟動本機管理.cmd",
]) {
  await exists(path);
}

const [indexHtml, adminHtml, markdownJs, readerJs, adminJs, manifestText] = await Promise.all([
  readFile(new URL("index.html", root), "utf8"),
  readFile(new URL("admin.html", root), "utf8"),
  readFile(new URL("assets/markdown.js", root), "utf8"),
  readFile(new URL("assets/reader.js", root), "utf8"),
  readFile(new URL("assets/admin.js", root), "utf8"),
  readFile(new URL("library/library.json", root), "utf8"),
]);

assert.match(indexHtml, /library\/library\.json|assets\/reader\.js/);
assert.match(indexHtml, /viewport-fit=cover/);
assert.match(adminHtml, /在游標位置插入圖片/);
assert.match(adminJs, /showDirectoryPicker/);
assert.match(adminJs, /selectionStart/);
assert.match(adminJs, /\.\.\/images\//);
const styles = await readFile(new URL("assets/styles.css", root), "utf8");
assert.match(styles, /caret-color:\s*#a8ffbb/);
assert.match(styles, /\[hidden]\s*\{\s*display:\s*none\s*!important/);
assert.match(readerJs, /new URL\("library\//);
assert.match(markdownJs, /story-image/);

for (const [name, source] of [
  ["markdown.js", markdownJs],
  ["reader.js", readerJs],
  ["admin.js", adminJs],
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
  "前一段正文。\n\n![月台](../images/station.jpg)\n\n後一段正文。",
  {
    baseUrl: new URL("library/chapters/01.md", "https://example.github.io/modu-reader/"),
    idPrefix: "test",
  },
);
assert.match(imageExample.html, /前一段正文/);
assert.match(imageExample.html, /<figure class="story-image">/);
assert.match(imageExample.html, /https:\/\/example\.github\.io\/modu-reader\/library\/images\/station\.jpg/);
assert.ok(imageExample.html.indexOf("前一段正文") < imageExample.html.indexOf("story-image"));
assert.ok(imageExample.html.indexOf("story-image") < imageExample.html.indexOf("後一段正文"));

const manifest = JSON.parse(manifestText);
assert.ok(Array.isArray(manifest.chapters) && manifest.chapters.length > 0);
for (const chapter of manifest.chapters) {
  assert.match(chapter.file, /^chapters\/.+\.(md|markdown|txt)$/i);
  await exists(`library/${chapter.file}`);
}

console.log(`Validated GitHub Pages reader with ${manifest.chapters.length} chapter(s).`);
