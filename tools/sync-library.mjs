#!/usr/bin/env node
import { createHash } from "node:crypto";
import { readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, "..");
const libraryRoot = path.join(projectRoot, "library");
const catalogPath = path.join(libraryRoot, "catalog.json");

const args = new Set(process.argv.slice(2));
const pruneImages = args.has("--prune-images");
const dedupeImages = !args.has("--no-dedupe");

const IMAGE_EXTS = new Set([".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"]);
const CHAPTER_EXTS = new Set([".md", ".markdown", ".txt"]);

function readableCharacterCount(content) {
  const plainText = String(content || "")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/g, " ");
  return (plainText.match(/[\p{L}\p{N}]/gu) || []).length;
}

function naturalSortKey(name) {
  return name.replace(/\d+/g, (digits) => digits.padStart(12, "0"));
}

function extractTitle(content, fileName) {
  const match = String(content || "").match(/^#\s+(.+?)\s*$/m);
  if (match) {
    return match[1].replace(/[*_`~]/g, "").trim();
  }
  return path.basename(fileName, path.extname(fileName)).replace(/[_-]+/g, " ").trim();
}

async function fileExists(targetPath) {
  try {
    const info = await stat(targetPath);
    return info.isFile();
  } catch {
    return false;
  }
}

async function sha256File(filePath) {
  const buf = await readFile(filePath);
  return createHash("sha256").update(buf).digest("hex");
}

async function listFiles(dirPath, exts) {
  try {
    const entries = await readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && exts.has(path.extname(entry.name).toLowerCase()))
      .map((entry) => entry.name)
      .sort((a, b) => naturalSortKey(a).localeCompare(naturalSortKey(b)));
  } catch {
    return [];
  }
}

async function findCover(bookRoot, bookDirRel, configuredCover) {
  if (configuredCover) {
    const full = path.join(libraryRoot, configuredCover);
    if (await fileExists(full)) return configuredCover;
  }
  for (const ext of [".webp", ".png", ".jpg", ".jpeg"]) {
    const candidate = path.join(bookRoot, `cover${ext}`);
    if (await fileExists(candidate)) {
      return `${bookDirRel}/cover${ext}`;
    }
  }
  return "";
}

async function syncBook(bookEntry) {
  const manifestRel = bookEntry.manifest || `books/${bookEntry.id}/book.json`;
  const bookDirRel = manifestRel.replace(/\/book\.json$/, "");
  const bookRoot = path.join(libraryRoot, bookDirRel);
  const manifestPath = path.join(libraryRoot, manifestRel);
  const chaptersDir = path.join(bookRoot, "chapters");
  const imagesDir = path.join(bookRoot, "images");

  let existingManifest = {};
  if (await fileExists(manifestPath)) {
    existingManifest = JSON.parse(await readFile(manifestPath, "utf8"));
  }

  const chapterFiles = await listFiles(chaptersDir, CHAPTER_EXTS);
  const chapterContents = new Map();
  for (const fileName of chapterFiles) {
    const fullPath = path.join(chaptersDir, fileName);
    chapterContents.set(fileName, await readFile(fullPath, "utf8"));
  }

  // Deduplicate identical images inside book's images/ directory by SHA-256
  let dedupedCount = 0;
  if (dedupeImages) {
    const imageFiles = await listFiles(imagesDir, IMAGE_EXTS);
    const hashToCanonical = new Map();
    const renameMap = new Map();

    // Prefer filenames without trailing -2/-3 suffixes as canonical
    const sortedForCanonical = [...imageFiles].sort((a, b) => {
      const aSuffixed = /-\d+\.[^.]+$/.test(a) ? 1 : 0;
      const bSuffixed = /-\d+\.[^.]+$/.test(b) ? 1 : 0;
      if (aSuffixed !== bSuffixed) return aSuffixed - bSuffixed;
      return a.length - b.length || a.localeCompare(b);
    });

    for (const imgName of sortedForCanonical) {
      const fullPath = path.join(imagesDir, imgName);
      const digest = await sha256File(fullPath);
      if (!hashToCanonical.has(digest)) {
        hashToCanonical.set(digest, imgName);
      } else {
        renameMap.set(imgName, hashToCanonical.get(digest));
      }
    }

    if (renameMap.size > 0) {
      for (const [fileName, content] of chapterContents.entries()) {
        let updated = content;
        for (const [dupName, canonicalName] of renameMap.entries()) {
          const oldRef = `../images/${dupName}`;
          const newRef = `../images/${canonicalName}`;
          if (updated.includes(oldRef)) {
            updated = updated.replaceAll(oldRef, newRef);
          }
        }
        if (updated !== content) {
          chapterContents.set(fileName, updated);
          await writeFile(path.join(chaptersDir, fileName), updated, "utf8");
        }
      }
      for (const dupName of renameMap.keys()) {
        await unlink(path.join(imagesDir, dupName));
        dedupedCount += 1;
      }
    }
  }

  // Track referenced images across chapters
  const referencedImages = new Set();
  for (const [fileName, content] of chapterContents.entries()) {
    const chapterDir = path.dirname(path.join(chaptersDir, fileName));
    for (const match of content.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
      const target = match[1].trim().replace(/^<|>$/g, "").split(/\s+["']/)[0];
      if (!/^(?:https?:|data:)/i.test(target)) {
        const resolved = path.resolve(chapterDir, target);
        referencedImages.add(resolved);
      }
    }
  }

  // Optionally prune orphan images
  let prunedCount = 0;
  const currentImages = await listFiles(imagesDir, IMAGE_EXTS);
  const orphans = [];
  for (const imgName of currentImages) {
    const fullPath = path.join(imagesDir, imgName);
    if (!referencedImages.has(fullPath)) {
      if (pruneImages) {
        await unlink(fullPath);
        prunedCount += 1;
      } else {
        orphans.push(imgName);
      }
    }
  }

  // Rebuild chapters manifest & word counts
  let bookWordCount = 0;
  const chapters = [];
  for (const fileName of chapterFiles) {
    const content = chapterContents.get(fileName);
    bookWordCount += readableCharacterCount(content);
    chapters.push({
      title: extractTitle(content, fileName),
      file: `chapters/${fileName}`,
    });
  }

  const bookTitle = existingManifest.title || bookEntry.title || bookEntry.id;
  const bookDescription = existingManifest.description ?? bookEntry.description ?? "";
  const readingMode =
    existingManifest.readingMode === "episodes" || bookEntry.readingMode === "episodes"
      ? "episodes"
      : "continuous";
  const readingMinutes = bookWordCount ? Math.ceil(bookWordCount / 500) : 0;
  const now = new Date().toISOString();

  const manifestOutput = {
    title: bookTitle,
    description: bookDescription,
    readingMode,
    chapters,
    wordCount: bookWordCount,
    readingMinutes,
    updatedAt: now,
  };
  await writeFile(manifestPath, `${JSON.stringify(manifestOutput, null, 2)}\n`, "utf8");

  const cover = await findCover(bookRoot, bookDirRel, bookEntry.cover);
  const catalogEntry = {
    id: bookEntry.id,
    legacyIds: Array.isArray(bookEntry.legacyIds) ? bookEntry.legacyIds : [],
    title: bookTitle,
    description: bookDescription,
    readingMode,
    directory: bookDirRel,
    manifest: manifestRel,
    cover,
    chapterCount: chapters.length,
    wordCount: bookWordCount,
    readingMinutes,
  };

  console.log(
    `[${bookEntry.id}] ${chapters.length} chapters, ${bookWordCount} chars, deduped=${dedupedCount}, pruned=${prunedCount}` +
      (orphans.length ? `, orphans=${orphans.length}` : "")
  );
  return catalogEntry;
}

async function main() {
  const catalog = JSON.parse(await readFile(catalogPath, "utf8"));
  const updatedBooks = [];
  for (const book of catalog.books || []) {
    updatedBooks.push(await syncBook(book));
  }
  const output = {
    title: catalog.title || "我的小說書架",
    description: catalog.description || "選一本作品，繼續上次停下來的地方。",
    books: updatedBooks,
    updatedAt: new Date().toISOString(),
  };
  await writeFile(catalogPath, `${JSON.stringify(output, null, 2)}\n`, "utf8");
  console.log(`Synced catalog.json with ${updatedBooks.length} book(s).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
