(function () {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const sorter = new Intl.Collator("zh-Hant", { numeric: true, sensitivity: "base" });
  let rootHandle = null;
  let libraryHandle = null;
  let chaptersHandle = null;
  let imagesHandle = null;
  let chapterEntries = [];
  let currentChapter = null;
  let pendingImage = null;
  let pendingPreviewUrl = "";
  let dirty = false;
  let previewTimer = 0;
  let toastTimer = 0;
  let manifest = {
    title: "我的小說書庫",
    description: "從電腦整理，在任何裝置安靜閱讀。",
    chapters: []
  };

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
    const file = await handle.getFile();
    return file.text();
  }

  async function writeTextFile(directory, name, content) {
    const handle = await directory.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(content);
    await writable.close();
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
      chaptersHandle = await libraryHandle.getDirectoryHandle("chapters", { create: true });
      imagesHandle = await libraryHandle.getDirectoryHandle("images", { create: true });

      try {
        manifest = Object.assign(manifest, JSON.parse(await readTextFile(libraryHandle, "library.json")));
      } catch (_) {
        await saveManifest([]);
      }

      $("#bookTitle").value = manifest.title || "我的小說書庫";
      $("#setupCard").hidden = true;
      $("#bookControls").hidden = false;
      $("#emptyMainAction").textContent = "請從左側選擇章節";
      $("#emptyMainAction").disabled = true;
      $("#editorEmptyHint").textContent = "資料夾已開啟。請從左側章節清單選擇一章；若清單是空的，先按「＋ 加入章節」。";
      setStatus("已開啟：" + selected.name);
      await refreshChapterList(true);
      showToast("書庫已開啟，可以選擇章節編輯。");
    } catch (error) {
      if (error.name !== "AbortError") showToast(error.message || "無法開啟資料夾。");
    }
  }

  function titleFromContent(content, fileName) {
    const match = String(content).match(/^#\s+(.+)$/m);
    return match ? match[1].replace(/[*_`~]/g, "").trim() : ModuMarkdown.titleFromFile(fileName);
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
          title: titleFromContent(content, entry.name)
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
    manifest.title = $("#bookTitle").value.trim() || manifest.title || "我的小說書庫";
    if (entries) {
      manifest.chapters = entries.map((entry) => ({
        title: entry.title,
        file: "chapters/" + entry.name
      }));
    }
    manifest.updatedAt = new Date().toISOString();
    await writeTextFile(libraryHandle, "library.json", JSON.stringify(manifest, null, 2) + "\n");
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
    if (!currentChapter) return;
    const baseUrl = new URL("library/chapters/" + currentChapter.name, document.baseURI);
    const parsed = ModuMarkdown.parse($("#chapterEditor").value, {
      baseUrl: baseUrl,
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
    const line = lines.length;
    const column = lines[lines.length - 1].length + 1;
    $("#cursorPosition").textContent = "游標：第 " + line + " 行，第 " + column + " 字";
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
      showToast("章節與書庫清單已儲存。");
    } catch (error) {
      setStatus("儲存失敗");
      showToast(error.message || "無法儲存章節。");
    }
  }

  function sanitizeImageName(fileName) {
    const dot = fileName.lastIndexOf(".");
    const extension = dot >= 0 ? fileName.slice(dot).toLowerCase() : "";
    const base = (dot >= 0 ? fileName.slice(0, dot) : fileName)
      .normalize("NFKC")
      .replace(/\s+/g, "-")
      .replace(/[<>:"/\\|?*\u0000-\u001F]/g, "-")
      .replace(/-+/g, "-")
      .replace(/(^-|-$)/g, "")
      .slice(0, 80) || "image";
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
        candidate = base + "-" + number + extension;
        number++;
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
      const markdown = "![" + alt + "](../images/" + imageName + ")";
      const insertion = prefix + markdown + suffix;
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
      showToast("圖片已插入正文游標位置。");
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
      showToast("章節已加入，並依檔名順序更新清單。");
    } catch (error) {
      setStatus("加入失敗");
      showToast(error.message || "無法加入章節。");
    }
  }

  $("#chooseFolder").addEventListener("click", chooseProjectFolder);
  $("#chooseFolderCard").addEventListener("click", chooseProjectFolder);
  $("#emptyMainAction").addEventListener("click", chooseProjectFolder);
  $("#addChapters").addEventListener("click", () => $("#chapterFiles").click());
  $("#chapterFiles").addEventListener("change", (event) => {
    importChapterFiles(event.target.files);
    event.target.value = "";
  });
  $("#syncLibrary").addEventListener("click", async () => {
    await refreshChapterList(true);
    showToast("章節清單已重新整理。");
  });
  $("#bookTitle").addEventListener("change", async () => {
    if (!libraryHandle) return;
    await saveManifest(chapterEntries);
    showToast("書庫名稱已更新。");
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
