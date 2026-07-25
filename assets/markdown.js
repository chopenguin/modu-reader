(function (global) {
  "use strict";

  function escapeHtml(value) {
    return String(value)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }

  function safeUrl(rawValue, baseUrl, image) {
    try {
      const value = rawValue.replaceAll("&amp;", "&");
      const url = new URL(value, baseUrl);
      if (url.protocol === "http:" || url.protocol === "https:") return escapeHtml(url.href);
      if (image && url.protocol === "data:" && /^data:image\//i.test(value)) return escapeHtml(value);
    } catch (_) {}
    return "#";
  }

  function inlineMarkdown(value, baseUrl) {
    return escapeHtml(value)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/!\[([^\]]*)]\(([^)\s]+)\)/g, function (_, alt, source) {
        const url = safeUrl(source, baseUrl, true);
        const caption = alt
          ? '<span class="image-caption">' + alt + "</span>"
          : "";
        return '<img src="' + url + '" alt="' + alt + '" loading="lazy">' + caption;
      })
      .replace(/\[([^\]]+)]\(([^)\s]+)\)/g, function (_, label, source) {
        return '<a href="' + safeUrl(source, baseUrl, false) + '" target="_blank" rel="noreferrer">' + label + "</a>";
      })
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/__([^_]+)__/g, "<strong>$1</strong>")
      .replace(/~~([^~]+)~~/g, "<del>$1</del>")
      .replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  }

  function plainHeading(value) {
    return value
      .replace(/!\[([^\]]*)]\([^)]*\)/g, "$1")
      .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
      .replace(/[*_`~]/g, "")
      .trim();
  }

  function slugify(value, index, prefix) {
    const slug = value
      .toLowerCase()
      .trim()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/(^-|-$)/g, "");
    return (prefix || "section") + "-" + (slug || index + 1) + "-" + (index + 1);
  }

  function parseMarkdown(source, options) {
    const config = options || {};
    const baseUrl = config.baseUrl || document.baseURI;
    const prefix = config.idPrefix || "section";
    const lines = String(source || "").replace(/\r\n?/g, "\n").split("\n");
    const output = [];
    const headings = [];
    let paragraph = [];
    let listType = null;
    let inCode = false;
    let code = [];

    function flushParagraph() {
      if (!paragraph.length) return;
      output.push("<p>" + inlineMarkdown(paragraph.join(" "), baseUrl) + "</p>");
      paragraph = [];
    }

    function closeList() {
      if (listType) output.push("</" + listType + ">");
      listType = null;
    }

    lines.forEach(function (line) {
      if (line.trim().startsWith("```")) {
        flushParagraph();
        closeList();
        if (inCode) {
          output.push("<pre><code>" + escapeHtml(code.join("\n")) + "</code></pre>");
          code = [];
        }
        inCode = !inCode;
        return;
      }

      if (inCode) {
        code.push(line);
        return;
      }

      const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
      const unorderedMatch = line.match(/^\s*[-*+]\s+(.+)$/);
      const orderedMatch = line.match(/^\s*\d+[.)]\s+(.+)$/);
      const imageOnlyMatch = line.trim().match(/^!\[([^\]]*)]\(([^)\s]+)\)$/);

      if (headingMatch) {
        flushParagraph();
        closeList();
        const level = headingMatch[1].length;
        const text = plainHeading(headingMatch[2]);
        const id = slugify(text, headings.length, prefix);
        headings.push({ id: id, level: level, text: text });
        output.push("<h" + level + ' id="' + id + '">' + inlineMarkdown(headingMatch[2], baseUrl) + "</h" + level + ">");
        return;
      }

      if (imageOnlyMatch) {
        flushParagraph();
        closeList();
        output.push('<figure class="story-image">' + inlineMarkdown(line.trim(), baseUrl) + "</figure>");
        return;
      }

      if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
        flushParagraph();
        closeList();
        output.push("<hr>");
        return;
      }

      if (line.startsWith("> ")) {
        flushParagraph();
        closeList();
        output.push("<blockquote>" + inlineMarkdown(line.slice(2), baseUrl) + "</blockquote>");
        return;
      }

      if (unorderedMatch || orderedMatch) {
        flushParagraph();
        const nextType = unorderedMatch ? "ul" : "ol";
        if (listType !== nextType) {
          closeList();
          listType = nextType;
          output.push("<" + nextType + ">");
        }
        output.push("<li>" + inlineMarkdown((unorderedMatch || orderedMatch)[1], baseUrl) + "</li>");
        return;
      }

      if (!line.trim()) {
        flushParagraph();
        closeList();
        return;
      }

      paragraph.push(line.trim());
    });

    flushParagraph();
    closeList();
    if (inCode && code.length) output.push("<pre><code>" + escapeHtml(code.join("\n")) + "</code></pre>");
    return { html: output.join("\n"), headings: headings };
  }

  function titleFromFile(fileName) {
    return String(fileName || "")
      .split("/")
      .pop()
      .replace(/\.(md|markdown|txt)$/i, "")
      .replace(/[_-]+/g, " ")
      .trim();
  }

  global.ModuMarkdown = {
    escapeHtml: escapeHtml,
    parse: parseMarkdown,
    titleFromFile: titleFromFile
  };
})(window);
