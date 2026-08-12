(function () {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const sorter = new Intl.Collator("zh-Hant", { numeric: true, sensitivity: "base" });
  let rootHandle = null;
  let libraryHandle = null;
  let currentBookHandle = null;
  let chaptersHandle = null;
  let imagesHandle = null;
  let chapterEntries = [];
  let currentBook = null;
  let currentChapter = null;
  let pendingImage = null;
  let pendingPreviewUrl = "";
  let coverPreviewUrl = "";
  let dirty = false;
  let previewTimer = 0;
  let toastTimer = 0;
  let catalog = {
    title: "我的小說書架",
    description: "選一本作品，繼續上次停下來的地方。",
    books: []
  };
  let manifest = { title: "未命名作品", description: "", chapters: [] };

  function showToast(message) {
    clearTimeout(toastTimer);
    $("#adminToast").textContent = message;
    $("#adminToast").classList.add("show");
    toastTimer = setTimeout(() => $("#adminToast").classList.remove("show"), 2800);
  }

  function setStatus(message) {
    $("#saveStatus").textContent = message;
  }

  async function ensurePermission(handle) {
    if ((await handle.queryPermission({ mode: "readwrite" })) === "granted") return true;
    return (await handle.requestPermission({ mode: "readwrite" })) === "granted";
  }

  async function readTextFile(directory, name) {
    const handle = await directory.getFileHandle(name);
    return (await handle.getFile()).text();
  }

  async function writeTextFile(directory, name, content) {
    const handle = await directory.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
  }

  async function directoryFromPath(base, relativePath, create) {
    let directory = base;
    const parts = String(relativePath || ".").split("/").filter((part) => part && part !== ".");
    for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: Boolean(create) });
    return directory;
  }

  async function fileFromPath(base, relativePath) {
    const parts = String(relativePath).split("/").filter(Boolean);
    const name = parts.pop();
    const directory = await directoryFromPath(base, parts.join("/"), false);
    return directory.getFileHandle(name);
  }

  function manifestName(book) {
    return String(book.manifest || "book.json").split("/").filter(Boolean).pop();
  }

  function manifestUrl(book, suffix) {
    const base = new URL("library/" + book.manifest.replace(/^\/+/, ""), document.baseURI);
    return suffix ? new URL(suffix, new URL("./", base)) : base;
  }

  async function saveCatalog() {
    catalog.updatedAt = new Date().toISOString();
    await writeTextFile(libraryHandle, "catalog.json", JSON.stringify(catalog, null, 2) + "\n");
  }

  async function loadOrCreateCatalog() {
    try {
      catalog = Object.assign(catalog, JSON.parse(await readTextFile(libraryHandle, "catalog.json")));
      if (!Array.isArray(catalog.books)) catalog.books = [];
      return;
    } catch (_) {}
    catalog.books = [];
    await saveCatalog();
  }

  async function chooseProjectFolder() {
    if (!("showDirectoryPicker" in window)) {
      showToast("請使用電腦版 Chrome 或 Edge 開啟管理頁。");
      return;
    }
    try {
      const selected = await window.showDirectoryPicker({ mode: "readwrite" });
      if (!(await ensurePermission(selected))) throw new Error("沒有取得資料夾寫入權限。");
      rootHandle = selected;
      libraryHandle = await rootHandle.getDirectoryHandle("library", { create: true });
      await libraryHandle.getDirectoryHandle("books", { create: true });
      await loadOrCreateCatalog();
      $("#setupCard").hidden = true;
      $("#bookControls").hidden = false;
      $("#emptyMainAction").textContent = "請先選擇一部作品";
      $("#emptyMainAction").disabled = true;
      $("#editorEmptyHint").textContent = "資料夾已開啟。請從左側選擇作品與章節，或按「＋ 新增作品」。";
      setStatus("已開啟：" + selected.name);
      renderBookList();
      if (catalog.books.length) await selectBook(catalog.books[0].id, true);
      showToast("書架已開啟，可以管理多部作品。");
    } catch (error) {
      if (error.name !== "AbortError") showToast(error.message || "無法開啟資料夾。");
    }
  }

  function renderBookList() {
    const list = $("#adminBookList");
    if (!catalog.books.length) {
      list.innerHTML = '<p class="dialog-note">尚未建立作品。</p>';
      $("#bookSettings").hidden = true;
      return;
    }
    list.innerHTML = catalog.books.map((book, index) =>
      '<button class="admin-book-link' + (currentBook && currentBook.id === book.id ? " active" : "") + '" data-book="' + ModuMarkdown.escapeHtml(book.id) + '">' +
      '<small>' + String(index + 1).padStart(2, "0") + '</small><span>' + ModuMarkdown.escapeHtml(book.title || "未命名作品") + '</span></button>'
    ).join("");
    list.querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", () => selectBook(button.dataset.book));
    });
  }

  function resetEditor() {
    currentChapter = null;
    dirty = false;
    $("#editorActive").hidden = true;
    $("#editorEmpty").hidden = false;
    $("#editorEmptyHint").textContent = currentBook
      ? "作品已開啟。請從左側章節清單選擇一章；若清單是空的，先按「＋ 加入章節」。"
      : "請先選擇一部作品。";
  }

  async function selectBook(bookId, force) {
    if (!force && dirty && !window.confirm("目前章節尚未儲存，仍要切換作品嗎？")) return;
    const book = catalog.books.find((item) => item.id === bookId);
    if (!book) return;
    try {
      let manifestMissing = false;
      currentBook = book;
      currentBookHandle = await directoryFromPath(libraryHandle, book.directory, false);
      chaptersHandle = await currentBookHandle.getDirectoryHandle("chapters", { create: true });
      imagesHandle = await currentBookHandle.getDirectoryHandle("images", { create: true });
      try {
        manifest = JSON.parse(await readTextFile(currentBookHandle, manifestName(book)));
      } catch (_) {
        manifest = { title: book.title || "未命名作品", description: book.description || "", chapters: [] };
        manifestMissing = true;
      }
      $("#bookSettings").hidden = false;
      $("#bookTitle").value = manifest.title || book.title || "未命名作品";
      $("#bookDescription").value = manifest.description || book.description || "";
      $("#readingMode").value = manifest.readingMode === "episodes" || book.readingMode === "episodes" ? "episodes" : "continuous";
      if (manifestMissing) await saveManifest([]);
      resetEditor();
      renderBookList();
      await showCurrentCover();
      await refreshChapterList(true);
      setStatus("已選擇作品：" + $("#bookTitle").value);
    } catch (error) {
      showToast(error.message || "無法開啟作品資料夾。");
    }
  }

  function titleFromContent(content, fileName) {
    const match = String(content).match(/^#\s+(.+)$/m);
    return match ? match[1].replace(/[*_`~]/g, "").trim() : ModuMarkdown.titleFromFile(fileName);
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

  async function refreshChapterList(writeManifest) {
    if (!chaptersHandle) return;
    const found = [];
    for await (const entry of chaptersHandle.values()) {
      if (entry.kind === "file" && /\.(md|markdown|txt)$/i.test(entry.name)) {
        const file = await entry.getFile();
        const content = await file.text();
        found.push({
          name: entry.name,
          handle: entry,
          title: titleFromContent(content, entry.name),
          wordCount: readableCharacterCount(content)
        });
      }
    }
    chapterEntries = found.sort((a, b) => sorter.compare(a.name, b.name));
    if (writeManifest) await saveManifest(chapterEntries);
    renderChapterList();
  }

  function renderChapterList() {
    const list = $("#adminChapterList");
    if (!chapterEntries.length) {
      list.innerHTML = '<p class="dialog-note">尚未加入章節。</p>';
      return;
    }
    list.innerHTML = chapterEntries.map((entry, index) =>
      '<button class="admin-chapter-link" data-name="' + ModuMarkdown.escapeHtml(entry.name) + '">' +
      "<small>" + String(index + 1).padStart(2, "0") + "</small>" +
      "<span>" + ModuMarkdown.escapeHtml(entry.title) + "</span></button>"
    ).join("");
    list.querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", () => openChapter(button.dataset.name));
      button.classList.toggle("active", currentChapter && button.dataset.name === currentChapter.name);
    });
  }

  async function saveManifest(entries) {
    if (!currentBook || !currentBookHandle) return;
    manifest.title = $("#bookTitle").value.trim() || manifest.title || "未命名作品";
    manifest.description = $("#bookDescription").value.trim();
    manifest.readingMode = $("#readingMode").value === "episodes" ? "episodes" : "continuous";
    if (entries) {
      manifest.chapters = entries.map((entry) => ({ title: entry.title, file: "chapters/" + entry.name }));
      manifest.wordCount = entries.reduce((total, entry) => total + Number(entry.wordCount || 0), 0);
      manifest.readingMinutes = manifest.wordCount ? Math.ceil(manifest.wordCount / 500) : 0;
    }
    manifest.updatedAt = new Date().toISOString();
    currentBook.title = manifest.title;
    currentBook.description = manifest.description;
    currentBook.readingMode = manifest.readingMode;
    currentBook.chapterCount = Array.isArray(manifest.chapters) ? manifest.chapters.length : 0;
    currentBook.wordCount = Number(manifest.wordCount || 0);
    currentBook.readingMinutes = Number(manifest.readingMinutes || 0);
    await writeTextFile(currentBookHandle, manifestName(currentBook), JSON.stringify(manifest, null, 2) + "\n");
    await saveCatalog();
    renderBookList();
  }

  async function saveBookMetadata() {
    if (!currentBook) return;
    await saveManifest(chapterEntries);
    setStatus("作品資料已儲存");
    showToast("作品名稱、簡介與閱讀方式已更新。");
  }

  async function openChapter(name) {
    if (dirty && !window.confirm("目前章節尚未儲存，仍要切換章節嗎？")) return;
    const entry = chapterEntries.find((item) => item.name === name);
    if (!entry) return;
    const file = await entry.handle.getFile();
    currentChapter = entry;
    $("#chapterEditor").value = await file.text();
    $("#editorFileName").textContent = entry.name;
    $("#editorEmpty").hidden = true;
    $("#editorActive").hidden = false;
    dirty = false;
    setStatus("已開啟：" + entry.name);
    renderChapterList();
    updateCursorPosition();
    renderPreview();
  }

  function renderPreview() {
    if (!currentChapter || !currentBook) return;
    const parsed = ModuMarkdown.parse($("#chapterEditor").value, {
      baseUrl: manifestUrl(currentBook, "chapters/" + currentChapter.name),
      idPrefix: "preview"
    });
    $("#adminPreview").innerHTML = parsed.html;
  }

  function queuePreview() {
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 140);
  }

  function updateCursorPosition() {
    const editor = $("#chapterEditor");
    const before = editor.value.slice(0, editor.selectionStart);
    const lines = before.split("\n");
    $("#cursorPosition").textContent = "游標：第 " + lines.length + " 行，第 " + (lines[lines.length - 1].length + 1) + " 字";
  }

  async function saveCurrentChapter() {
    if (!currentChapter) return;
    try {
      setStatus("儲存中…");
      const writable = await currentChapter.handle.createWritable();
      await writable.write($("#chapterEditor").value);
      await writable.close();
      dirty = false;
      await refreshChapterList(false);
      await saveManifest(chapterEntries);
      setStatus("已儲存：" + currentChapter.name);
      showToast("章節與目前作品清單已儲存。");
    } catch (error) {
      setStatus("儲存失敗");
      showToast(error.message || "無法儲存章節。");
    }
  }

  async function deleteCurrentChapter() {
    if (!currentChapter || !chaptersHandle) return;
    const chapterName = currentChapter.name;
    const warning = dirty
      ? "章節「" + chapterName + "」有尚未儲存的修改。確定要直接刪除嗎？"
      : "確定要刪除章節「" + chapterName + "」嗎？";
    if (!window.confirm(warning + "\n\n刪除後無法從管理頁復原；章節使用過的圖片會保留。")) return;
    try {
      setStatus("正在刪除章節…");
      await chaptersHandle.removeEntry(chapterName);
      currentChapter = null;
      dirty = false;
      resetEditor();
      await refreshChapterList(true);
      setStatus("已刪除章節：" + chapterName);
      showToast("章節已刪除，作品統計與書架清單也已更新。");
    } catch (error) {
      setStatus("刪除失敗");
      showToast(error.message || "無法刪除章節。");
    }
  }

  function sanitizeImageName(fileName) {
    const dot = fileName.lastIndexOf(".");
    const extension = dot >= 0 ? fileName.slice(dot).toLowerCase() : "";
    const base = (dot >= 0 ? fileName.slice(0, dot) : fileName).normalize("NFKC")
      .replace(/\s+/g, "-").replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-")
      .replace(/-+/g, "-").replace(/(^-|-$)/g, "").slice(0, 80) || "image";
    return base + extension;
  }

  async function uniqueImageName(preferred) {
    const dot = preferred.lastIndexOf(".");
    const base = dot >= 0 ? preferred.slice(0, dot) : preferred;
    const extension = dot >= 0 ? preferred.slice(dot) : "";
    let candidate = preferred;
    let number = 2;
    while (true) {
      try {
        await imagesHandle.getFileHandle(candidate);
        candidate = base + "-" + number++ + extension;
      } catch (_) {
        return candidate;
      }
    }
  }

  function resetPendingImage() {
    pendingImage = null;
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    pendingPreviewUrl = "";
    $("#selectedImage").innerHTML = "<span>尚未選擇圖片</span>";
    $("#confirmInsert").disabled = true;
    $("#imageFile").value = "";
  }

  async function insertPendingImage() {
    if (!pendingImage || !currentChapter || !imagesHandle) return;
    try {
      setStatus("正在保存圖片…");
      const imageName = await uniqueImageName(sanitizeImageName(pendingImage.name));
      const imageHandle = await imagesHandle.getFileHandle(imageName, { create: true });
      const imageWriter = await imageHandle.createWritable();
      await imageWriter.write(pendingImage);
      await imageWriter.close();
      const editor = $("#chapterEditor");
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      const before = editor.value.slice(0, start);
      const after = editor.value.slice(end);
      const alt = ($("#imageAlt").value.trim() || imageName.replace(/\.[^.]+$/, "")).replaceAll("]", "");
      const prefix = before && !before.endsWith("\n\n") ? (before.endsWith("\n") ? "\n" : "\n\n") : "";
      const suffix = after && !after.startsWith("\n\n") ? (after.startsWith("\n") ? "\n" : "\n\n") : "";
      const insertion = prefix + "![" + alt + "](../images/" + imageName + ")" + suffix;
      editor.value = before + insertion + after;
      const cursor = before.length + insertion.length;
      editor.focus();
      editor.setSelectionRange(cursor, cursor);
      dirty = true;
      renderPreview();
      updateCursorPosition();
      $("#insertDialog").close();
      $("#imageAlt").value = "";
      resetPendingImage();
      await saveCurrentChapter();
      showToast("圖片已插入目前作品的正文游標位置。");
    } catch (error) {
      setStatus("插圖失敗");
      showToast(error.message || "無法插入圖片。");
    }
  }

  async function importChapterFiles(fileList) {
    if (!chaptersHandle) return;
    const files = Array.from(fileList || []).filter((file) => /\.(md|markdown|txt)$/i.test(file.name));
    if (!files.length) return;
    try {
      setStatus("正在加入章節…");
      for (const file of files) {
        let overwrite = true;
        try {
          await chaptersHandle.getFileHandle(file.name);
          overwrite = window.confirm("章節「" + file.name + "」已存在，要覆蓋嗎？");
        } catch (_) {}
        if (!overwrite) continue;
        const destination = await chaptersHandle.getFileHandle(file.name, { create: true });
        const writer = await destination.createWritable();
        await writer.write(file);
        await writer.close();
      }
      await refreshChapterList(true);
      setStatus("章節已加入");
      showToast("章節已加入目前作品，並依檔名順序更新。");
    } catch (error) {
      setStatus("加入失敗");
      showToast(error.message || "無法加入章節。");
    }
  }

  function makeBookId() {
    let id;
    do id = "book-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6);
    while (catalog.books.some((book) => book.id === id));
    return id;
  }

  async function createBook() {
    const title = $("#newBookTitle").value.trim();
    if (!title) {
      showToast("請輸入作品名稱。");
      $("#newBookTitle").focus();
      return;
    }
    try {
      const id = makeBookId();
      const directory = "books/" + id;
      const bookHandle = await directoryFromPath(libraryHandle, directory, true);
      await bookHandle.getDirectoryHandle("chapters", { create: true });
      await bookHandle.getDirectoryHandle("images", { create: true });
      const description = $("#newBookDescription").value.trim();
      await writeTextFile(bookHandle, "book.json", JSON.stringify({ title, description, readingMode: "continuous", chapters: [], wordCount: 0, readingMinutes: 0, updatedAt: new Date().toISOString() }, null, 2) + "\n");
      catalog.books.push({ id, title, description, readingMode: "continuous", directory, manifest: directory + "/book.json", cover: "", chapterCount: 0, wordCount: 0, readingMinutes: 0 });
      await saveCatalog();
      $("#bookDialog").close();
      $("#newBookTitle").value = "";
      $("#newBookDescription").value = "";
      renderBookList();
      await selectBook(id, true);
      showToast("新作品已建立，現在可以設定封面與加入章節。");
    } catch (error) {
      showToast(error.message || "無法建立作品。");
    }
  }

  async function deleteCurrentBook() {
    if (!currentBook || !libraryHandle) return;
    const book = currentBook;
    const title = book.title || "未命名作品";
    const parts = String(book.directory || "").split("/").filter(Boolean);
    if (parts.length !== 2 || parts[0] !== "books" || !/^[a-z0-9][a-z0-9-]*$/i.test(parts[1])) {
      showToast("作品資料夾路徑不安全，已取消刪除。");
      return;
    }
    if (!window.confirm(
      "確定要刪除作品「" + title + "」嗎？\n\n" +
      "它的封面、全部章節與圖片都會永久刪除，且無法從管理頁復原。"
    )) return;
    try {
      setStatus("正在刪除作品…");
      const deletedIndex = catalog.books.findIndex((item) => item.id === book.id);
      const originalBooks = catalog.books.slice();
      catalog.books = catalog.books.filter((item) => item.id !== book.id);
      await saveCatalog();
      const booksHandle = await libraryHandle.getDirectoryHandle("books");
      try {
        await booksHandle.removeEntry(parts[1], { recursive: true });
      } catch (error) {
        catalog.books = originalBooks;
        await saveCatalog();
        throw error;
      }

      if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
      coverPreviewUrl = "";
      currentBook = null;
      currentBookHandle = null;
      chaptersHandle = null;
      imagesHandle = null;
      chapterEntries = [];
      currentChapter = null;
      manifest = { title: "未命名作品", description: "", chapters: [] };
      dirty = false;
      $("#bookSettings").hidden = true;
      $("#adminChapterList").innerHTML = "";
      resetEditor();
      renderBookList();

      if (catalog.books.length) {
        const nextIndex = Math.min(Math.max(deletedIndex, 0), catalog.books.length - 1);
        await selectBook(catalog.books[nextIndex].id, true);
      } else {
        $("#editorEmptyHint").textContent = "書架目前沒有作品；按左側「＋ 新增作品」即可建立一本新書。";
        setStatus("作品已刪除，書架目前是空的");
      }
      showToast("作品「" + title + "」及其資料夾已刪除。");
    } catch (error) {
      setStatus("刪除失敗");
      showToast(error.message || "無法刪除作品。");
    }
  }

  function coverExtension(file) {
    const map = { "image/jpeg": ".jpg", "image/png": ".png", "image/gif": ".gif", "image/webp": ".webp" };
    return map[file.type] || "";
  }

  function displayCoverFile(file) {
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    coverPreviewUrl = URL.createObjectURL(file);
    $("#adminCover").innerHTML = '<img src="' + coverPreviewUrl + '" alt="目前封面">';
  }

  async function showCurrentCover() {
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    coverPreviewUrl = "";
    if (!currentBook || !currentBook.cover) {
      $("#adminCover").innerHTML = "<i>尚未設定封面</i>";
      return;
    }
    try {
      const handle = await fileFromPath(libraryHandle, currentBook.cover);
      displayCoverFile(await handle.getFile());
    } catch (_) {
      $("#adminCover").innerHTML = "<i>找不到目前封面，請重新選擇</i>";
    }
  }

  async function saveCover(file) {
    const extension = coverExtension(file);
    if (!extension || !currentBookHandle) {
      showToast("封面只支援 JPG、PNG、GIF 與 WebP。");
      return;
    }
    try {
      const name = "cover" + extension;
      const handle = await currentBookHandle.getFileHandle(name, { create: true });
      const writer = await handle.createWritable();
      await writer.write(file);
      await writer.close();
      currentBook.cover = currentBook.directory + "/" + name;
      await saveCatalog();
      displayCoverFile(file);
      showToast("作品封面已儲存，書架會顯示新封面。");
    } catch (error) {
      showToast(error.message || "無法儲存封面。");
    }
  }

  $("#chooseFolder").addEventListener("click", chooseProjectFolder);
  $("#chooseFolderCard").addEventListener("click", chooseProjectFolder);
  $("#emptyMainAction").addEventListener("click", chooseProjectFolder);
  $("#addBook").addEventListener("click", () => $("#bookDialog").showModal());
  $("#closeBookDialog").addEventListener("click", () => $("#bookDialog").close());
  $("#confirmAddBook").addEventListener("click", createBook);
  $("#addChapters").addEventListener("click", () => $("#chapterFiles").click());
  $("#chapterFiles").addEventListener("change", (event) => {
    importChapterFiles(event.target.files);
    event.target.value = "";
  });
  $("#syncLibrary").addEventListener("click", async () => {
    await refreshChapterList(true);
    showToast("目前作品的章節清單已重新整理。");
  });
  $("#bookTitle").addEventListener("change", saveBookMetadata);
  $("#bookDescription").addEventListener("change", saveBookMetadata);
  $("#readingMode").addEventListener("change", saveBookMetadata);
  $("#chooseCover").addEventListener("click", () => $("#coverFile").click());
  $("#coverFile").addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    if (file) saveCover(file);
    event.target.value = "";
  });
  $("#chapterEditor").addEventListener("input", () => {
    dirty = true;
    setStatus("尚未儲存");
    updateCursorPosition();
    queuePreview();
  });
  $("#chapterEditor").addEventListener("click", updateCursorPosition);
  $("#chapterEditor").addEventListener("keyup", updateCursorPosition);
  $("#saveChapter").addEventListener("click", saveCurrentChapter);
  $("#deleteChapter").addEventListener("click", deleteCurrentChapter);
  $("#deleteBook").addEventListener("click", deleteCurrentBook);
  $("#insertImage").addEventListener("click", () => {
    if (!currentChapter) return;
    resetPendingImage();
    $("#insertDialog").showModal();
  });
  $("#closeInsertDialog").addEventListener("click", () => $("#insertDialog").close());
  $("#pickImage").addEventListener("click", () => $("#imageFile").click());
  $("#imageFile").addEventListener("change", (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    if (!/^image\/(jpeg|png|gif|webp)$/i.test(file.type)) {
      showToast("只支援 JPG、PNG、GIF 與 WebP。");
      return;
    }
    pendingImage = file;
    if (pendingPreviewUrl) URL.revokeObjectURL(pendingPreviewUrl);
    pendingPreviewUrl = URL.createObjectURL(file);
    $("#selectedImage").innerHTML = '<img src="' + pendingPreviewUrl + '" alt="">';
    $("#confirmInsert").disabled = false;
  });
  $("#confirmInsert").addEventListener("click", insertPendingImage);
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      saveCurrentChapter();
    }
  });
  window.addEventListener("beforeunload", (event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = "";
  });

  if (!("showDirectoryPicker" in window)) {
    $("#chooseFolder").textContent = "請改用 Chrome";
    $("#chooseFolderCard").textContent = "請改用 Chrome 或 Edge";
  }
})();
