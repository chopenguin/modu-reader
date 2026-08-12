(function () {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));
  const shell = $("#readerShell");
  const shelf = $("#bookshelfPage");
  const viewport = $("#readingViewport");
  const article = $("#novelArticle");
  const chapterList = $("#chapterList");
  const defaults = { theme: "dark", font: "serif", size: 19, line: 1.95, width: 720 };
  const progressKey = "modu-pages-progress-v2";
  let settings = loadSettings();
  let catalog = { title: "我的小說書架", description: "選一本作品開始閱讀。", books: [] };
  let currentBook = null;
  let chapters = [];
  let readingMode = "continuous";
  let currentEpisodeIndex = -1;
  let saveTimer = 0;
  let loadToken = 0;
  let restoring = false;

  function loadSettings() {
    try {
      return Object.assign({}, defaults, JSON.parse(localStorage.getItem("modu-pages-settings") || "{}"));
    } catch (_) {
      return Object.assign({}, defaults);
    }
  }

  function loadProgressStore() {
    try {
      const value = JSON.parse(localStorage.getItem(progressKey) || "{}");
      if (!value.books || typeof value.books !== "object") value.books = {};
      return value;
    } catch (_) {
      return { books: {} };
    }
  }

  function findBook(bookId) {
    return catalog.books.find((book) => book.id === bookId || (Array.isArray(book.legacyIds) && book.legacyIds.includes(bookId)));
  }

  function migrateProgressAliases() {
    const store = loadProgressStore();
    let changed = false;
    catalog.books.forEach((book) => {
      const aliases = Array.isArray(book.legacyIds) ? book.legacyIds : [];
      if (!store.books[book.id]) {
        const previousId = aliases.find((id) => store.books[id]);
        if (previousId) {
          store.books[book.id] = store.books[previousId];
          changed = true;
        }
      }
      if (aliases.includes(store.lastBookId)) {
        store.lastBookId = book.id;
        changed = true;
      }
    });
    if (changed) localStorage.setItem(progressKey, JSON.stringify(store));
  }

  function saveSettings() {
    localStorage.setItem("modu-pages-settings", JSON.stringify(settings));
  }

  function applySettings() {
    shell.classList.remove("paper", "night");
    if (settings.theme !== "dark") shell.classList.add(settings.theme);
    article.classList.toggle("serif", settings.font === "serif");
    article.classList.toggle("sans", settings.font === "sans");
    article.style.setProperty("--reader-size", settings.size + "px");
    article.style.setProperty("--reader-line", settings.line);
    article.style.setProperty("--reader-width", settings.width + "px");
    $("#readerEnd").style.setProperty("--reader-width", settings.width + "px");
    $("#fontSize").value = settings.size;
    $("#lineHeight").value = settings.line;
    $("#contentWidth").value = settings.width;
    $("#fontSizeValue").textContent = settings.size + "px";
    $("#lineHeightValue").textContent = Number(settings.line).toFixed(2);
    $("#contentWidthValue").textContent = settings.width + "px";
    $$("[data-theme]").forEach((button) => button.classList.toggle("active", button.dataset.theme === settings.theme));
    $$("[data-font]").forEach((button) => button.classList.toggle("active", button.dataset.font === settings.font));
    saveSettings();
  }

  async function fetchJson(url) {
    const requestUrl = new URL(url);
    requestUrl.searchParams.set("v", Date.now());
    const response = await fetch(requestUrl, { cache: "no-store" });
    if (!response.ok) throw new Error("無法讀取 " + url.pathname);
    return response.json();
  }

  async function fetchText(url) {
    const requestUrl = new URL(url);
    requestUrl.searchParams.set("v", Date.now());
    const response = await fetch(requestUrl, { cache: "no-store" });
    if (!response.ok) throw new Error("無法讀取 " + url.pathname);
    return response.text();
  }

  function bookCoverUrl(book) {
    return book.cover ? new URL("library/" + book.cover.replace(/^\/+/, ""), document.baseURI).href : "";
  }

  function formatWordCount(value) {
    return new Intl.NumberFormat("zh-Hant").format(Math.max(0, Number(value) || 0)) + " 字";
  }

  function formatReadingTime(value) {
    const minutes = Math.max(0, Math.ceil(Number(value) || 0));
    if (minutes < 60) return "約 " + minutes + " 分鐘";
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;
    return "約 " + hours + " 小時" + (remainder ? " " + remainder + " 分" : "");
  }

  function renderShelf() {
    $("#shelfTitle").textContent = catalog.title || "我的小說書架";
    $("#shelfDescription").textContent = catalog.description || "選一本作品，繼續上次停下來的地方。";
    document.title = "墨讀｜" + (catalog.title || "我的小說書架");
    const store = loadProgressStore();
    if (!catalog.books.length) {
      $("#bookGrid").innerHTML = '<div class="shelf-empty"><h2>書架還是空的</h2><p>請在電腦管理頁新增第一部作品。</p><a href="admin.html">前往管理書庫</a></div>';
      return;
    }
    $("#bookGrid").innerHTML = catalog.books.map((book) => {
      const saved = store.books[book.id] || {};
      const percent = Math.max(0, Math.min(100, Math.round(Number(saved.scrollRatio || 0) * 100)));
      const unit = book.readingMode === "episodes" ? "話" : "個章節";
      const cover = bookCoverUrl(book);
      const coverHtml = cover
        ? '<img src="' + ModuMarkdown.escapeHtml(cover) + '" alt="' + ModuMarkdown.escapeHtml(book.title || "作品封面") + '">'
        : '<span>' + ModuMarkdown.escapeHtml((book.title || "書").slice(0, 1)) + "</span>";
      return '<button class="book-card" data-book="' + ModuMarkdown.escapeHtml(book.id) + '">' +
        '<span class="book-cover">' + coverHtml + '</span>' +
        '<span class="book-card-copy"><small>' + (percent ? "繼續閱讀 · " + percent + "%" : "尚未開始") + '</small>' +
        '<strong>' + ModuMarkdown.escapeHtml(book.title || "未命名作品") + '</strong>' +
        '<span>' + ModuMarkdown.escapeHtml(book.description || "點一下翻開作品。") + '</span>' +
        '<i class="book-meta"><span>' + (Number(book.chapterCount) || 0) + ' ' + unit + '</span>' +
        '<span>' + formatWordCount(book.wordCount) + '</span>' +
        '<span>' + formatReadingTime(book.readingMinutes) + '</span></i></span></button>';
    }).join("");
    $("#bookGrid").querySelectorAll(".book-card").forEach((button) => {
      button.addEventListener("click", () => openBook(button.dataset.book));
    });
  }

  async function loadCatalog() {
    try {
      catalog = await fetchJson(new URL("library/catalog.json", document.baseURI));
      if (!Array.isArray(catalog.books)) catalog.books = [];
      migrateProgressAliases();
      renderShelf();
      const requestedBook = new URL(location.href).searchParams.get("book");
      const requestedEpisode = new URL(location.href).searchParams.get("episode") || "";
      const requestedEntry = requestedBook && findBook(requestedBook);
      if (requestedEntry) {
        if (requestedEntry.id !== requestedBook) {
          const url = new URL(location.href);
          url.searchParams.set("book", requestedEntry.id);
          history.replaceState({ book: requestedEntry.id }, "", url);
        }
        await openBook(requestedEntry.id, false, requestedEpisode);
      }
    } catch (error) {
      $("#bookGrid").innerHTML = '<div class="shelf-empty"><h2>書架尚未準備好</h2><p>' +
        ModuMarkdown.escapeHtml(error.message) + '</p><a href="admin.html">前往管理書庫</a></div>';
    }
  }

  async function loadChapter(chapter) {
    if (chapter.parsed) return chapter;
    chapter.content = await fetchText(chapter.chapterUrl);
    chapter.parsed = ModuMarkdown.parse(chapter.content, {
      baseUrl: chapter.chapterUrl,
      idPrefix: currentBook.id + "-chapter-" + (chapter.index + 1)
    });
    return chapter;
  }

  async function openBook(bookId, updateHistory = true, requestedEpisode = "") {
    const book = findBook(bookId);
    if (!book) return;
    if (currentBook) saveProgress();
    const token = ++loadToken;
    currentBook = book;
    chapters = [];
    readingMode = book.readingMode === "episodes" ? "episodes" : "continuous";
    currentEpisodeIndex = -1;
    shelf.hidden = true;
    shell.hidden = false;
    $("#episodePicker").hidden = true;
    $("#chooseEpisodes").hidden = true;
    $("#searchButton").hidden = false;
    article.hidden = false;
    viewport.scrollTop = 0;
    article.innerHTML = '<div class="loading-state"><img src="assets/modu-icon.png" alt=""><h1>正在翻開書頁</h1><p>載入作品與章節中⋯⋯</p></div>';
    chapterList.innerHTML = '<div class="chapter-skeleton"></div><div class="chapter-skeleton short"></div>';
    $("#readerEnd").hidden = true;
    if (updateHistory) {
      const url = new URL(location.href);
      url.searchParams.set("book", book.id);
      url.searchParams.delete("episode");
      history.pushState({ book: book.id }, "", url);
    }

    try {
      const manifestUrl = new URL("library/" + book.manifest.replace(/^\/+/, ""), document.baseURI);
      const manifest = await fetchJson(manifestUrl);
      if (token !== loadToken) return;
      if (!Array.isArray(manifest.chapters) || !manifest.chapters.length) throw new Error("這部作品還沒有章節");
      const manifestBase = new URL("./", manifestUrl);
      readingMode = manifest.readingMode === "episodes" || book.readingMode === "episodes" ? "episodes" : "continuous";
      const definitions = manifest.chapters.map((chapter, index) => {
        const file = chapter.file;
        const chapterUrl = new URL(file, manifestBase);
        const title = chapter.title || ModuMarkdown.titleFromFile(file);
        return { index, file, title, chapterUrl, content: "", parsed: null };
      });
      const loaded = readingMode === "continuous"
        ? await Promise.all(definitions.map((chapter) => loadChapter(chapter)))
        : definitions;
      if (token !== loadToken) return;
      chapters = loaded;
      currentBook.title = manifest.title || book.title;
      currentBook.description = manifest.description || book.description;
      currentBook.chapterCount = chapters.length;
      currentBook.readingMode = readingMode;
      document.title = "墨讀｜" + currentBook.title;
      $("#libraryTitle").textContent = currentBook.title;
      $("#libraryDescription").textContent = currentBook.description || "從電腦整理，在任何裝置安靜閱讀。";
      $("#chapterCount").textContent = chapters.length + (readingMode === "episodes" ? " 話" : " 個章節");
      $("#chooseEpisodes").hidden = readingMode !== "episodes";
      $("#searchInput").placeholder = readingMode === "episodes" ? "搜尋目前這一話…" : "搜尋所有章節…";
      renderBook();
      if (readingMode === "episodes") {
        const requestedIndex = chapters.findIndex((chapter) => chapter.file === requestedEpisode);
        if (requestedIndex >= 0) await openEpisode(requestedIndex, false);
      } else {
        restoreProgress();
      }
    } catch (error) {
      article.innerHTML = '<div class="error-state"><h1>作品尚未準備好</h1><p>' +
        ModuMarkdown.escapeHtml(error.message) + "。請在電腦管理頁確認章節與作品資料。</p></div>";
      $("#currentChapter").textContent = "無法開啟作品";
    }
  }

  function renderBook() {
    const saved = loadProgressStore().books[currentBook.id] || {};
    chapterList.innerHTML = chapters.map((chapter) =>
      '<button class="chapter-link" data-chapter="' + chapter.index + '">' +
      "<small>" + String(chapter.index + 1).padStart(2, "0") + "</small>" +
      "<span>" + ModuMarkdown.escapeHtml(chapter.title) + "</span>" +
      (readingMode === "episodes" && saved.chapterFile === chapter.file ? '<em class="last-read-note">上次讀到</em>' : "") + "</button>"
    ).join("");
    chapterList.querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", () => goToChapter(Number(button.dataset.chapter)));
    });
    if (readingMode === "episodes") {
      renderEpisodePicker();
      return;
    }
    article.hidden = false;
    $("#episodePicker").hidden = true;
    article.innerHTML = chapters.map((chapter) => chapterSectionHtml(chapter)).join("");
    prepareRenderedArticle();
  }

  function chapterSectionHtml(chapter) {
    return '<section class="chapter-section" data-chapter="' + chapter.index + '" data-file="' + ModuMarkdown.escapeHtml(chapter.file) + '" id="book-chapter-' + chapter.index + '">' +
      chapter.parsed.html + "</section>";
  }

  function prepareRenderedArticle() {
    article.querySelectorAll(".chapter-section").forEach((section) => {
      let blockIndex = 0;
      section.querySelectorAll("h1,h2,h3,h4,h5,h6,p,blockquote,pre,figure,li,hr").forEach((block) => {
        block.dataset.readingBlock = String(blockIndex++);
      });
    });
    article.querySelectorAll("img").forEach((image) => image.addEventListener("click", () => openLightbox(image)));
    $("#readerEnd").hidden = false;
    updateProgress();
  }

  function renderEpisodePicker() {
    const saved = loadProgressStore().books[currentBook.id] || {};
    const percent = Math.max(0, Math.min(100, Math.round(Number(saved.scrollRatio || 0) * 100)));
    $("#episodeList").innerHTML = chapters.map((chapter) => {
      const isLastRead = saved.chapterFile === chapter.file;
      return '<button class="episode-card" data-chapter="' + chapter.index + '">' +
        '<span class="episode-number">' + String(chapter.index + 1).padStart(2, "0") + '</span>' +
        '<span class="episode-copy"><strong>' + ModuMarkdown.escapeHtml(chapter.title) + '</strong><small>第 ' + (chapter.index + 1) + ' 話</small></span>' +
        (isLastRead ? '<span class="episode-last-read">上次讀到' + (percent ? " · " + percent + "%" : "") + '</span>' : "") +
        '</button>';
    }).join("");
    $("#episodeList").querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", () => openEpisode(Number(button.dataset.chapter)));
    });
    showEpisodePicker(false);
  }

  function showEpisodePicker(updateHistory = true) {
    if (readingMode !== "episodes") return;
    if (currentEpisodeIndex >= 0) saveProgress();
    currentEpisodeIndex = -1;
    article.hidden = true;
    $("#episodePicker").hidden = false;
    $("#readerEnd").hidden = true;
    $("#chooseEpisodes").hidden = true;
    $("#searchButton").hidden = true;
    $("#currentChapter").textContent = "選擇一話開始閱讀";
    $("#readingProgress").style.width = "0%";
    $("#progressNumber").textContent = "0%";
    viewport.scrollTop = 0;
    chapterList.querySelectorAll("button").forEach((button) => button.classList.remove("active"));
    renderEpisodePickerStatus();
    if (updateHistory) {
      const url = new URL(location.href);
      url.searchParams.set("book", currentBook.id);
      url.searchParams.delete("episode");
      history.pushState({ book: currentBook.id }, "", url);
    }
  }

  function renderEpisodePickerStatus() {
    const saved = loadProgressStore().books[currentBook.id] || {};
    const percent = Math.max(0, Math.min(100, Math.round(Number(saved.scrollRatio || 0) * 100)));
    $("#episodeList").querySelectorAll(".episode-card").forEach((button) => {
      const chapter = chapters[Number(button.dataset.chapter)];
      let badge = button.querySelector(".episode-last-read");
      const isLastRead = chapter && saved.chapterFile === chapter.file;
      if (isLastRead && !badge) {
        badge = document.createElement("span");
        badge.className = "episode-last-read";
        button.appendChild(badge);
      }
      if (badge) {
        badge.hidden = !isLastRead;
        badge.textContent = "上次讀到" + (percent ? " · " + percent + "%" : "");
      }
    });
    chapterList.querySelectorAll("button").forEach((button) => {
      const chapter = chapters[Number(button.dataset.chapter)];
      let note = button.querySelector(".last-read-note");
      const isLastRead = chapter && saved.chapterFile === chapter.file;
      if (isLastRead && !note) {
        note = document.createElement("em");
        note.className = "last-read-note";
        button.appendChild(note);
      }
      if (note) {
        note.hidden = !isLastRead;
        note.textContent = "上次讀到";
      }
    });
  }

  async function openEpisode(index, updateHistory = true) {
    const chapter = chapters[index];
    if (!chapter || readingMode !== "episodes") return;
    const token = loadToken;
    const bookId = currentBook.id;
    if (currentEpisodeIndex >= 0 && currentEpisodeIndex !== index) saveProgress();
    currentEpisodeIndex = index;
    $("#episodePicker").hidden = true;
    article.hidden = false;
    $("#chooseEpisodes").hidden = false;
    $("#searchButton").hidden = false;
    $("#readerEnd").hidden = true;
    article.innerHTML = '<div class="loading-state"><img src="assets/modu-icon.png" alt=""><h1>正在載入這一話</h1><p>' + ModuMarkdown.escapeHtml(chapter.title) + '</p></div>';
    viewport.scrollTop = 0;
    try {
      await loadChapter(chapter);
      if (token !== loadToken || !currentBook || currentBook.id !== bookId || currentEpisodeIndex !== index) return;
      article.innerHTML = chapterSectionHtml(chapter);
      prepareRenderedArticle();
      chapterList.querySelectorAll("button").forEach((button) => {
        button.classList.toggle("active", Number(button.dataset.chapter) === index);
      });
      if (updateHistory) {
        const url = new URL(location.href);
        url.searchParams.set("book", currentBook.id);
        url.searchParams.set("episode", chapter.file);
        history.pushState({ book: currentBook.id, episode: chapter.file }, "", url);
      }
      const saved = loadProgressStore().books[currentBook.id];
      if (saved && saved.chapterFile === chapter.file) restoreProgress();
      else {
        viewport.scrollTop = 0;
        updateProgress();
        saveProgress();
      }
    } catch (error) {
      article.innerHTML = '<div class="error-state"><h1>這一話無法開啟</h1><p>' + ModuMarkdown.escapeHtml(error.message) + '</p></div>';
      $("#currentChapter").textContent = "無法開啟這一話";
    }
  }

  function goToChapter(index) {
    if (readingMode === "episodes") {
      openEpisode(index);
      closeDrawers();
      return;
    }
    const chapter = $("#book-chapter-" + index);
    if (chapter) chapter.scrollIntoView({ behavior: "smooth", block: "start" });
    closeDrawers();
  }

  function currentChapterIndex() {
    if (readingMode === "episodes") return Math.max(0, currentEpisodeIndex);
    let active = 0;
    const top = viewport.getBoundingClientRect().top + 150;
    article.querySelectorAll(".chapter-section").forEach((section) => {
      if (section.getBoundingClientRect().top <= top) active = Number(section.dataset.chapter) || 0;
    });
    return active;
  }

  function readingAnchor() {
    const blocks = Array.from(article.querySelectorAll("[data-reading-block]"));
    if (!blocks.length) return { chapterFile: "", blockIndex: 0, blockOffset: 0 };
    const marker = viewport.getBoundingClientRect().top + Math.min(180, viewport.clientHeight * 0.28);
    let active = blocks[0];
    for (const block of blocks) {
      if (block.getBoundingClientRect().top <= marker) active = block;
      else break;
    }
    return {
      chapterFile: active.closest(".chapter-section")?.dataset.file || "",
      blockIndex: Number(active.dataset.readingBlock) || 0,
      blockOffset: Math.round(marker - active.getBoundingClientRect().top)
    };
  }

  function saveProgress() {
    if (!currentBook || !chapters.length || restoring) return;
    if (readingMode === "episodes" && (currentEpisodeIndex < 0 || !$("#episodePicker").hidden)) return;
    const max = viewport.scrollHeight - viewport.clientHeight;
    const index = currentChapterIndex();
    const anchor = readingAnchor();
    const store = loadProgressStore();
    store.lastBookId = currentBook.id;
    store.books[currentBook.id] = {
      chapterFile: anchor.chapterFile || (chapters[index] ? chapters[index].file : ""),
      blockIndex: anchor.blockIndex,
      blockOffset: anchor.blockOffset,
      scrollRatio: max <= 0 ? 0 : viewport.scrollTop / max,
      updatedAt: new Date().toISOString()
    };
    localStorage.setItem(progressKey, JSON.stringify(store));
  }

  function updateProgress() {
    if (!currentBook || !chapters.length) return;
    if (readingMode === "episodes" && (currentEpisodeIndex < 0 || !$("#episodePicker").hidden)) return;
    const max = viewport.scrollHeight - viewport.clientHeight;
    const value = max <= 0 ? 0 : Math.min(100, viewport.scrollTop / max * 100);
    const index = currentChapterIndex();
    $("#readingProgress").style.width = value + "%";
    $("#progressNumber").textContent = Math.round(value) + "%";
    if (chapters[index]) $("#currentChapter").textContent = chapters[index].title;
    chapterList.querySelectorAll("button").forEach((button) => {
      button.classList.toggle("active", Number(button.dataset.chapter) === index);
    });
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveProgress, 140);
  }

  function restoreProgress() {
    const saved = loadProgressStore().books[currentBook.id];
    if (readingMode === "episodes" && (!saved || !chapters[currentEpisodeIndex] || saved.chapterFile !== chapters[currentEpisodeIndex].file)) {
      restoring = false;
      viewport.scrollTop = 0;
      updateProgress();
      return;
    }
    restoring = true;
    const restore = () => {
      const max = viewport.scrollHeight - viewport.clientHeight;
      let top = max * Number((saved && saved.scrollRatio) || 0);
      if (saved && Number.isFinite(Number(saved.blockIndex))) {
        const section = Array.from(article.querySelectorAll(".chapter-section")).find((item) => item.dataset.file === saved.chapterFile);
        const block = section && section.querySelector('[data-reading-block="' + Number(saved.blockIndex) + '"]');
        if (block) {
          const viewportTop = viewport.getBoundingClientRect().top;
          const markerOffset = Math.min(180, viewport.clientHeight * 0.28);
          top = viewport.scrollTop + block.getBoundingClientRect().top - viewportTop - markerOffset + Number(saved.blockOffset || 0);
        }
      }
      viewport.scrollTop = Math.max(0, Math.min(max, top));
      restoring = false;
      updateProgress();
    };
    requestAnimationFrame(() => requestAnimationFrame(restore));
    setTimeout(() => {
      if (!restoring) return;
      restore();
    }, 300);
  }

  function showShelf(updateHistory = true) {
    saveProgress();
    loadToken++;
    currentBook = null;
    chapters = [];
    readingMode = "continuous";
    currentEpisodeIndex = -1;
    shell.hidden = true;
    shelf.hidden = false;
    closeDrawers();
    renderShelf();
    if (updateHistory) {
      const url = new URL(location.href);
      url.searchParams.delete("book");
      url.searchParams.delete("episode");
      history.pushState({}, "", url);
    }
  }

  function closeDrawers() {
    shell.classList.remove("library-open", "display-open");
    $("#displayPanel").classList.remove("open");
  }

  function openLightbox(image) {
    $("#lightboxImage").src = image.currentSrc || image.src;
    $("#lightboxImage").alt = image.alt || "";
    $("#lightboxCaption").textContent = image.alt || "";
    $("#imageLightbox").showModal();
  }

  function toggleSearch(open) {
    $("#searchPopover").hidden = !open;
    if (open) setTimeout(() => $("#searchInput").focus(), 0);
    else {
      $("#searchInput").value = "";
      $("#searchCount").textContent = "";
    }
  }

  $("#openLibrary").addEventListener("click", () => shell.classList.add("library-open"));
  $("#closeLibrary").addEventListener("click", closeDrawers);
  $("#backToShelf").addEventListener("click", () => showShelf());
  $("#backToShelfSide").addEventListener("click", () => showShelf());
  $("#chooseEpisodes").addEventListener("click", () => showEpisodePicker());
  $("#displayButton").addEventListener("click", () => {
    shell.classList.add("display-open");
    $("#displayPanel").classList.add("open");
  });
  $("#closeDisplay").addEventListener("click", closeDrawers);
  $("#drawerBackdrop").addEventListener("click", closeDrawers);
  $("#searchButton").addEventListener("click", () => toggleSearch(true));
  $("#closeSearch").addEventListener("click", () => toggleSearch(false));
  $("#searchInput").addEventListener("input", (event) => {
    const term = event.target.value.trim().toLowerCase();
    if (!term) {
      $("#searchCount").textContent = "";
      return;
    }
    const text = article.innerText.toLowerCase();
    let count = 0;
    let position = 0;
    while ((position = text.indexOf(term, position)) !== -1) {
      count++;
      position += term.length;
    }
    $("#searchCount").textContent = count + " 處";
    if (count && typeof window.find === "function") window.find(event.target.value, false, false, true, false, false, false);
  });
  $("#backToTop").addEventListener("click", () => viewport.scrollTo({ top: 0, behavior: "smooth" }));
  $("#closeLightbox").addEventListener("click", () => $("#imageLightbox").close());
  $("#imageLightbox").addEventListener("click", (event) => {
    if (event.target === $("#imageLightbox")) $("#imageLightbox").close();
  });
  viewport.addEventListener("scroll", updateProgress, { passive: true });
  window.addEventListener("pagehide", saveProgress);
  window.addEventListener("popstate", () => {
    const url = new URL(location.href);
    const requestedBook = url.searchParams.get("book");
    const requestedEpisode = url.searchParams.get("episode") || "";
    const requestedEntry = requestedBook && findBook(requestedBook);
    if (requestedEntry && currentBook && currentBook.id === requestedEntry.id && readingMode === "episodes") {
      const index = chapters.findIndex((chapter) => chapter.file === requestedEpisode);
      if (index >= 0) openEpisode(index, false);
      else showEpisodePicker(false);
    } else if (requestedEntry) openBook(requestedEntry.id, false, requestedEpisode);
    else showShelf(false);
  });
  $$("[data-theme]").forEach((button) => button.addEventListener("click", () => {
    settings.theme = button.dataset.theme;
    applySettings();
  }));
  $$("[data-font]").forEach((button) => button.addEventListener("click", () => {
    settings.font = button.dataset.font;
    applySettings();
  }));
  $("#fontSize").addEventListener("input", (event) => { settings.size = Number(event.target.value); applySettings(); });
  $("#lineHeight").addEventListener("input", (event) => { settings.line = Number(event.target.value); applySettings(); });
  $("#contentWidth").addEventListener("input", (event) => { settings.width = Number(event.target.value); applySettings(); });
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f" && currentBook) {
      event.preventDefault();
      toggleSearch(true);
    }
    if (event.key === "Escape") {
      toggleSearch(false);
      closeDrawers();
    }
  });

  applySettings();
  loadCatalog();
})();
