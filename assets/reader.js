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
      const cover = bookCoverUrl(book);
      const coverHtml = cover
        ? '<img src="' + ModuMarkdown.escapeHtml(cover) + '" alt="' + ModuMarkdown.escapeHtml(book.title || "作品封面") + '">'
        : '<span>' + ModuMarkdown.escapeHtml((book.title || "書").slice(0, 1)) + "</span>";
      return '<button class="book-card" data-book="' + ModuMarkdown.escapeHtml(book.id) + '">' +
        '<span class="book-cover">' + coverHtml + '</span>' +
        '<span class="book-card-copy"><small>' + (percent ? "繼續閱讀 · " + percent + "%" : "尚未開始") + '</small>' +
        '<strong>' + ModuMarkdown.escapeHtml(book.title || "未命名作品") + '</strong>' +
        '<span>' + ModuMarkdown.escapeHtml(book.description || "點一下翻開作品。") + '</span>' +
        '<i class="book-meta"><span>' + (Number(book.chapterCount) || 0) + ' 個章節</span>' +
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
      const requestedEntry = requestedBook && findBook(requestedBook);
      if (requestedEntry) {
        if (requestedEntry.id !== requestedBook) {
          const url = new URL(location.href);
          url.searchParams.set("book", requestedEntry.id);
          history.replaceState({ book: requestedEntry.id }, "", url);
        }
        await openBook(requestedEntry.id, false);
      }
    } catch (error) {
      $("#bookGrid").innerHTML = '<div class="shelf-empty"><h2>書架尚未準備好</h2><p>' +
        ModuMarkdown.escapeHtml(error.message) + '</p><a href="admin.html">前往管理書庫</a></div>';
    }
  }

  async function openBook(bookId, updateHistory = true) {
    const book = findBook(bookId);
    if (!book) return;
    if (currentBook) saveProgress();
    const token = ++loadToken;
    currentBook = book;
    chapters = [];
    shelf.hidden = true;
    shell.hidden = false;
    viewport.scrollTop = 0;
    article.innerHTML = '<div class="loading-state"><img src="assets/modu-icon.png" alt=""><h1>正在翻開書頁</h1><p>載入作品與章節中⋯⋯</p></div>';
    chapterList.innerHTML = '<div class="chapter-skeleton"></div><div class="chapter-skeleton short"></div>';
    $("#readerEnd").hidden = true;
    if (updateHistory) {
      const url = new URL(location.href);
      url.searchParams.set("book", book.id);
      history.pushState({ book: book.id }, "", url);
    }

    try {
      const manifestUrl = new URL("library/" + book.manifest.replace(/^\/+/, ""), document.baseURI);
      const manifest = await fetchJson(manifestUrl);
      if (token !== loadToken) return;
      if (!Array.isArray(manifest.chapters) || !manifest.chapters.length) throw new Error("這部作品還沒有章節");
      const manifestBase = new URL("./", manifestUrl);
      const loaded = await Promise.all(manifest.chapters.map(async (chapter, index) => {
        const file = chapter.file;
        const chapterUrl = new URL(file, manifestBase);
        const content = await fetchText(chapterUrl);
        const title = chapter.title || ModuMarkdown.titleFromFile(file);
        const parsed = ModuMarkdown.parse(content, {
          baseUrl: chapterUrl,
          idPrefix: book.id + "-chapter-" + (index + 1)
        });
        return { index, file, title, content, parsed };
      }));
      if (token !== loadToken) return;
      chapters = loaded;
      currentBook.title = manifest.title || book.title;
      currentBook.description = manifest.description || book.description;
      currentBook.chapterCount = chapters.length;
      document.title = "墨讀｜" + currentBook.title;
      $("#libraryTitle").textContent = currentBook.title;
      $("#libraryDescription").textContent = currentBook.description || "從電腦整理，在任何裝置安靜閱讀。";
      $("#chapterCount").textContent = chapters.length + " 個章節";
      renderBook();
      restoreProgress();
    } catch (error) {
      article.innerHTML = '<div class="error-state"><h1>作品尚未準備好</h1><p>' +
        ModuMarkdown.escapeHtml(error.message) + "。請在電腦管理頁確認章節與作品資料。</p></div>";
      $("#currentChapter").textContent = "無法開啟作品";
    }
  }

  function renderBook() {
    chapterList.innerHTML = chapters.map((chapter) =>
      '<button class="chapter-link" data-chapter="' + chapter.index + '">' +
      "<small>" + String(chapter.index + 1).padStart(2, "0") + "</small>" +
      "<span>" + ModuMarkdown.escapeHtml(chapter.title) + "</span></button>"
    ).join("");
    article.innerHTML = chapters.map((chapter) =>
      '<section class="chapter-section" data-chapter="' + chapter.index + '" data-file="' + ModuMarkdown.escapeHtml(chapter.file) + '" id="book-chapter-' + chapter.index + '">' +
      chapter.parsed.html + "</section>"
    ).join("");

    article.querySelectorAll(".chapter-section").forEach((section) => {
      let blockIndex = 0;
      section.querySelectorAll("h1,h2,h3,h4,h5,h6,p,blockquote,pre,figure,li,hr").forEach((block) => {
        block.dataset.readingBlock = String(blockIndex++);
      });
    });
    chapterList.querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", () => goToChapter(Number(button.dataset.chapter)));
    });
    article.querySelectorAll("img").forEach((image) => image.addEventListener("click", () => openLightbox(image)));
    $("#readerEnd").hidden = false;
    updateProgress();
  }

  function goToChapter(index) {
    const chapter = $("#book-chapter-" + index);
    if (chapter) chapter.scrollIntoView({ behavior: "smooth", block: "start" });
    closeDrawers();
  }

  function currentChapterIndex() {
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
    shell.hidden = true;
    shelf.hidden = false;
    closeDrawers();
    renderShelf();
    if (updateHistory) {
      const url = new URL(location.href);
      url.searchParams.delete("book");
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
    const requestedBook = new URL(location.href).searchParams.get("book");
    if (requestedBook) openBook(requestedBook, false);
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
