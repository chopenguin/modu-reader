(function () {
  "use strict";

  const $ = (selector) => document.querySelector(selector);
  const $$ = (selector) => Array.from(document.querySelectorAll(selector));
  const shell = $("#readerShell");
  const viewport = $("#readingViewport");
  const article = $("#novelArticle");
  const chapterList = $("#chapterList");
  const defaults = { theme: "dark", font: "serif", size: 19, line: 1.95, width: 720 };
  let settings = loadSettings();
  let chapters = [];
  let saveTimer = 0;

  function loadSettings() {
    try {
      return Object.assign({}, defaults, JSON.parse(localStorage.getItem("modu-pages-settings") || "{}"));
    } catch (_) {
      return Object.assign({}, defaults);
    }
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

  async function fetchText(url) {
    const response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw new Error("無法讀取 " + url);
    return response.text();
  }

  async function loadLibrary() {
    try {
      const manifestUrl = new URL("library/library.json", document.baseURI);
      manifestUrl.searchParams.set("v", Date.now());
      const response = await fetch(manifestUrl, { cache: "no-store" });
      if (!response.ok) throw new Error("找不到 library/library.json");
      const manifest = await response.json();
      if (!Array.isArray(manifest.chapters) || !manifest.chapters.length) throw new Error("書庫還沒有章節");

      document.title = "墨讀｜" + (manifest.title || "我的小說書庫");
      $("#libraryTitle").textContent = manifest.title || "我的小說書庫";
      $("#libraryDescription").textContent = manifest.description || "從電腦整理，在任何裝置安靜閱讀。";
      $("#chapterCount").textContent = manifest.chapters.length + " 個章節";

      chapters = await Promise.all(manifest.chapters.map(async (chapter, index) => {
        const file = chapter.file;
        const chapterUrl = new URL("library/" + file, document.baseURI);
        chapterUrl.searchParams.set("v", Date.now());
        const content = await fetchText(chapterUrl);
        const title = chapter.title || ModuMarkdown.titleFromFile(file);
        const parsed = ModuMarkdown.parse(content, {
          baseUrl: new URL("library/" + file, document.baseURI),
          idPrefix: "chapter-" + (index + 1)
        });
        return { index, file, title, content, parsed };
      }));

      renderLibrary();
      restoreProgress();
    } catch (error) {
      article.innerHTML = '<div class="error-state"><h1>書庫尚未準備好</h1><p>' +
        ModuMarkdown.escapeHtml(error.message) +
        "。如果你直接雙擊 index.html，請改用「啟動本機管理.cmd」預覽，或上傳到 GitHub Pages 後開啟。</p></div>";
      $("#currentChapter").textContent = "無法開啟書庫";
    }
  }

  function renderLibrary() {
    chapterList.innerHTML = chapters.map((chapter) =>
      '<button class="chapter-link" data-chapter="' + chapter.index + '">' +
      "<small>" + String(chapter.index + 1).padStart(2, "0") + "</small>" +
      "<span>" + ModuMarkdown.escapeHtml(chapter.title) + "</span></button>"
    ).join("");

    article.innerHTML = chapters.map((chapter) =>
      '<section class="chapter-section" data-chapter="' + chapter.index + '" id="book-chapter-' + chapter.index + '">' +
      chapter.parsed.html + "</section>"
    ).join("");

    chapterList.querySelectorAll("button").forEach((button) => {
      button.addEventListener("click", () => goToChapter(Number(button.dataset.chapter)));
    });
    article.querySelectorAll("img").forEach((image) => {
      image.addEventListener("click", () => openLightbox(image));
    });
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

  function updateProgress() {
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
    saveTimer = setTimeout(() => localStorage.setItem("modu-pages-progress", String(max <= 0 ? 0 : viewport.scrollTop / max)), 120);
  }

  function restoreProgress() {
    const progress = Number(localStorage.getItem("modu-pages-progress") || 0);
    requestAnimationFrame(() => {
      const max = viewport.scrollHeight - viewport.clientHeight;
      viewport.scrollTop = Math.max(0, Math.min(max, max * progress));
      updateProgress();
    });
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
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      toggleSearch(true);
    }
    if (event.key === "Escape") {
      toggleSearch(false);
      closeDrawers();
    }
  });

  applySettings();
  loadLibrary();
})();
