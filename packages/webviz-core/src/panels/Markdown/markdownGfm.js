// @flow
//
//  Copyright (c) 2027-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

// Local GitHub Flavored Markdown renderer. Feature set follows the public
// Markdown panel page, the GFM spec, and remark-gfm: CommonMark plus
// autolink literals, footnotes, strikethrough, tables, and task lists.

const DISALLOWED_HTML = new Set([
  "title",
  "textarea",
  "style",
  "xmp",
  "iframe",
  "noembed",
  "noframes",
  "script",
  "plaintext",
]);

const SAFE_HTML_TAGS = new Set([
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "code",
  "dd",
  "del",
  "div",
  "dl",
  "dt",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "input",
  "kbd",
  "li",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
]);

type Align = "left" | "center" | "right" | null;

type ListItem = {|
  content: string,
  checked: ?boolean,
  children: mixed,
|};

type Block =
  | {| type: "heading", level: number, text: string |}
  | {| type: "paragraph", text: string |}
  | {| type: "code", lang: string, text: string |}
  | {| type: "blockquote", blocks: Block[] |}
  | {| type: "list", ordered: boolean, start: number, items: ListItem[] |}
  | {| type: "table", aligns: Align[], header: string[], rows: string[][] |}
  | {| type: "hr" |}
  | {| type: "html", html: string |}
  | {| type: "footnotes", items: Array<{| id: string, blocks: Block[] |}> |};

type FootnoteMap = { [string]: string };

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripControlChars(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 32 && code !== 127) {
      out += text[i];
    }
  }
  return out;
}

function sanitizeUrl(url: string): string {
  const trimmed = stripControlChars(url).trim();
  if (!trimmed) {
    return "";
  }
  if (
    /^(https?:|mailto:)/i.test(trimmed) ||
    trimmed.startsWith("/") ||
    trimmed.startsWith("#") ||
    trimmed.startsWith(".")
  ) {
    return trimmed;
  }
  if (!/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    return trimmed;
  }
  return "";
}

function isBlank(line: string): boolean {
  return /^\s*$/.test(line);
}

function indentOf(line: string): number {
  const match = line.match(/^ */);
  return match ? match[0].length : 0;
}

function stripIndent(line: string, count: number): string {
  let index = 0;
  let removed = 0;
  while (index < line.length && removed < count && line[index] === " ") {
    index += 1;
    removed += 1;
  }
  return line.slice(index);
}

function normalizeNewlines(source: string): string {
  return source.replace(/\r\n?/g, "\n");
}

function splitTableRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith("|")) {
    text = text.slice(1);
  }
  if (text.endsWith("|") && !text.endsWith("\\|")) {
    text = text.slice(0, -1);
  }
  const cells = [];
  let current = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\" && text[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (ch === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  cells.push(current.trim());
  return cells;
}

function parseAlignments(line: string): ?(Align[]) {
  const cells = splitTableRow(line);
  if (cells.length === 0) {
    return null;
  }
  const aligns = [];
  for (const cell of cells) {
    if (!/^:?-+:?$/.test(cell.replace(/\s/g, ""))) {
      return null;
    }
    const compact = cell.replace(/\s/g, "");
    const left = compact.startsWith(":");
    const right = compact.endsWith(":");
    if (left && right) {
      aligns.push("center");
    } else if (right) {
      aligns.push("right");
    } else if (left) {
      aligns.push("left");
    } else {
      aligns.push(null);
    }
  }
  return aligns;
}

function isTableStart(lines: string[], index: number): boolean {
  if (index + 1 >= lines.length) {
    return false;
  }
  if (!lines[index].includes("|") || isBlank(lines[index])) {
    return false;
  }
  return parseAlignments(lines[index + 1]) != null;
}

function matchFence(line: string): ?{| marker: string, info: string |} {
  const match = line.match(/^( {0,3})(`{3,}|~{3,})(.*)$/);
  if (!match) {
    return null;
  }
  return { marker: match[2], info: match[3].trim() };
}

function matchAtx(line: string): ?{| level: number, text: string |} {
  const match = line.match(/^( {0,3})(#{1,6})(?:[ \t]+(.*?))?[ \t]*#*[ \t]*$/);
  if (!match) {
    return null;
  }
  return { level: match[2].length, text: (match[3] || "").replace(/[ \t]+#+$/, "").trim() };
}

function matchHr(line: string): boolean {
  return /^( {0,3})([-*_])(?:[ \t]*\2){2,}[ \t]*$/.test(line);
}

function matchSetext(line: string): ?number {
  if (/^( {0,3})=+[ \t]*$/.test(line)) {
    return 1;
  }
  if (/^( {0,3})-+[ \t]*$/.test(line)) {
    return 2;
  }
  return null;
}

function matchQuote(line: string): ?string {
  const match = line.match(/^( {0,3})>[ \t]?(.*)$/);
  return match ? match[2] : null;
}

function matchListMarker(line: string): ?{| ordered: boolean, start: number, content: string, indent: number |} {
  const unordered = line.match(/^( {0,3})([*+-])([ \t]+)(.*)$/);
  if (unordered) {
    return {
      ordered: false,
      start: 1,
      content: unordered[4],
      indent: unordered[1].length + 1 + unordered[3].length,
    };
  }
  const ordered = line.match(/^( {0,3})(\d{1,9})([.)])([ \t]+)(.*)$/);
  if (ordered) {
    return {
      ordered: true,
      start: Number(ordered[2]),
      content: ordered[5],
      indent: ordered[1].length + ordered[2].length + 1 + ordered[4].length,
    };
  }
  return null;
}

function matchTask(content: string): {| checked: ?boolean, text: string |} {
  const match = content.match(/^\[([ xX])\][ \t]+(.*)$/);
  if (!match) {
    return { checked: null, text: content };
  }
  return { checked: match[1] !== " ", text: match[2] };
}

function matchFootnoteDef(line: string): ?{| id: string, text: string |} {
  const match = line.match(/^\[\^([^\]]+)\]:[ \t]*(.*)$/);
  return match ? { id: match[1], text: match[2] } : null;
}

function isHtmlBlockStart(line: string): boolean {
  return /^( {0,3})<\/?[A-Za-z][A-Za-z0-9-]*(\s|>|\/>)/.test(line);
}

function extractFootnotes(lines: string[]): {| lines: string[], footnotes: FootnoteMap |} {
  const footnotes: FootnoteMap = {};
  const kept = [];
  for (let i = 0; i < lines.length; i++) {
    const def = matchFootnoteDef(lines[i]);
    if (!def) {
      kept.push(lines[i]);
      continue;
    }
    const parts = [def.text];
    while (i + 1 < lines.length && (/^(?: {4}|\t)/.test(lines[i + 1]) || isBlank(lines[i + 1]))) {
      if (!isBlank(lines[i + 1]) || (i + 2 < lines.length && /^(?: {4}|\t)/.test(lines[i + 2]))) {
        i += 1;
        parts.push(lines[i].replace(/^(?: {4}|\t)/, ""));
      } else {
        break;
      }
    }
    footnotes[def.id] = parts.join("\n");
  }
  return { lines: kept, footnotes };
}

function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (isBlank(line)) {
      index += 1;
      continue;
    }

    const fence = matchFence(line);
    if (fence) {
      const body = [];
      index += 1;
      while (index < lines.length) {
        const close = matchFence(lines[index]);
        if (
          close &&
          close.marker[0] === fence.marker[0] &&
          close.marker.length >= fence.marker.length &&
          close.info === ""
        ) {
          index += 1;
          break;
        }
        body.push(lines[index]);
        index += 1;
      }
      blocks.push({ type: "code", lang: fence.info.split(/\s+/)[0] || "", text: body.join("\n") });
      continue;
    }

    if (indentOf(line) >= 4) {
      const body = [];
      while (index < lines.length && (indentOf(lines[index]) >= 4 || (isBlank(lines[index]) && body.length > 0))) {
        if (isBlank(lines[index]) && (index + 1 >= lines.length || indentOf(lines[index + 1]) < 4)) {
          break;
        }
        body.push(isBlank(lines[index]) ? "" : stripIndent(lines[index], 4));
        index += 1;
      }
      blocks.push({ type: "code", lang: "", text: body.join("\n").replace(/\n+$/, "") });
      continue;
    }

    const heading = matchAtx(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading.level, text: heading.text });
      index += 1;
      continue;
    }

    if (matchHr(line)) {
      blocks.push({ type: "hr" });
      index += 1;
      continue;
    }

    if (matchQuote(line) != null) {
      const quoted = [];
      while (
        index < lines.length &&
        (matchQuote(lines[index]) != null ||
          (!isBlank(lines[index]) && quoted.length > 0 && !matchAtx(lines[index]) && !matchListMarker(lines[index])))
      ) {
        const inner = matchQuote(lines[index]);
        quoted.push(inner != null ? inner : lines[index]);
        index += 1;
        if (index < lines.length && isBlank(lines[index])) {
          break;
        }
      }
      blocks.push({ type: "blockquote", blocks: parseBlocks(quoted) });
      continue;
    }

    if (isTableStart(lines, index)) {
      const header = splitTableRow(lines[index]);
      const aligns = parseAlignments(lines[index + 1]) || header.map(() => null);
      index += 2;
      const rows = [];
      while (
        index < lines.length &&
        lines[index].includes("|") &&
        !isBlank(lines[index]) &&
        !matchFence(lines[index])
      ) {
        rows.push(splitTableRow(lines[index]));
        index += 1;
      }
      blocks.push({ type: "table", aligns, header, rows });
      continue;
    }

    const listMarker = matchListMarker(line);
    if (listMarker) {
      const items: ListItem[] = [];
      const ordered = listMarker.ordered;
      const start = listMarker.start;
      while (index < lines.length) {
        const marker = matchListMarker(lines[index]);
        if (!marker || marker.ordered !== ordered) {
          break;
        }
        const itemLines = [marker.content];
        const itemIndent = marker.indent;
        index += 1;
        while (index < lines.length) {
          if (isBlank(lines[index])) {
            const nextMarker = index + 1 < lines.length ? matchListMarker(lines[index + 1]) : null;
            if (nextMarker && nextMarker.ordered === ordered) {
              index += 1;
              break;
            }
            if (index + 1 < lines.length && indentOf(lines[index + 1]) >= itemIndent) {
              itemLines.push("");
              index += 1;
              continue;
            }
            break;
          }
          if (matchListMarker(lines[index]) && indentOf(lines[index]) < itemIndent) {
            break;
          }
          if (
            indentOf(lines[index]) >= itemIndent ||
            (!matchListMarker(lines[index]) &&
              !matchAtx(lines[index]) &&
              matchQuote(lines[index]) == null &&
              !matchHr(lines[index]))
          ) {
            itemLines.push(stripIndent(lines[index], Math.min(itemIndent, indentOf(lines[index]))));
            index += 1;
            continue;
          }
          break;
        }
        const task = matchTask(itemLines[0] || "");
        itemLines[0] = task.text;
        const nested = parseBlocks(itemLines);
        const firstParagraph = nested.length === 1 && nested[0].type === "paragraph" ? nested[0].text : null;
        items.push({
          content: firstParagraph != null ? firstParagraph : itemLines.join("\n"),
          checked: task.checked,
          children: firstParagraph != null ? null : nested,
        });
      }
      blocks.push({ type: "list", ordered, start, items });
      continue;
    }

    if (isHtmlBlockStart(line)) {
      const htmlLines = [];
      while (index < lines.length && !isBlank(lines[index])) {
        htmlLines.push(lines[index]);
        index += 1;
      }
      blocks.push({ type: "html", html: htmlLines.join("\n") });
      continue;
    }

    const paragraph = [line];
    index += 1;
    while (index < lines.length && !isBlank(lines[index])) {
      const next = lines[index];
      if (
        matchFence(next) ||
        matchAtx(next) ||
        matchHr(next) ||
        matchQuote(next) != null ||
        matchListMarker(next) ||
        isTableStart(lines, index) ||
        isHtmlBlockStart(next) ||
        indentOf(next) >= 4
      ) {
        break;
      }
      const setext = matchSetext(next);
      if (setext && paragraph.length > 0) {
        blocks.push({ type: "heading", level: setext, text: paragraph.join("\n") });
        index += 1;
        paragraph.length = 0;
        break;
      }
      paragraph.push(next);
      index += 1;
    }
    if (paragraph.length > 0) {
      blocks.push({ type: "paragraph", text: paragraph.join("\n") });
    }
  }
  return blocks;
}

function findClosing(source: string, start: number, open: string, close: string): number {
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    if (source[i] === "\\") {
      i += 1;
      continue;
    }
    if (source.startsWith(open, i)) {
      depth += 1;
      i += open.length - 1;
      continue;
    }
    if (source.startsWith(close, i)) {
      depth -= 1;
      if (depth === 0) {
        return i;
      }
      i += close.length - 1;
    }
  }
  return -1;
}

function parseLinkDestination(source: string, start: number): ?{| href: string, title: string, end: number |} {
  if (source[start] !== "(") {
    return null;
  }
  let i = start + 1;
  while (source[i] === " " || source[i] === "\t") {
    i += 1;
  }
  let href = "";
  if (source[i] === "<") {
    const close = source.indexOf(">", i + 1);
    if (close === -1) {
      return null;
    }
    href = source.slice(i + 1, close);
    i = close + 1;
  } else {
    const begin = i;
    let depth = 0;
    while (i < source.length) {
      const ch = source[i];
      if (ch === "\\" && i + 1 < source.length) {
        i += 2;
        continue;
      }
      if (ch === "(") {
        depth += 1;
      } else if (ch === ")") {
        if (depth === 0) {
          break;
        }
        depth -= 1;
      } else if ((ch === " " || ch === "\t") && depth === 0) {
        break;
      }
      i += 1;
    }
    href = source.slice(begin, i);
  }
  while (source[i] === " " || source[i] === "\t") {
    i += 1;
  }
  let title = "";
  if (source[i] === '"' || source[i] === "'") {
    const quote = source[i];
    const close = source.indexOf(quote, i + 1);
    if (close === -1) {
      return null;
    }
    title = source.slice(i + 1, close);
    i = close + 1;
    while (source[i] === " " || source[i] === "\t") {
      i += 1;
    }
  }
  if (source[i] !== ")") {
    return null;
  }
  return { href, title, end: i + 1 };
}

function renderAutolink(url: string, label: string): string {
  const href = sanitizeUrl(
    url.startsWith("www.") ? `http://${url}` : url.includes("@") && !url.includes(":") ? `mailto:${url}` : url
  );
  if (!href) {
    return escapeHtml(label);
  }
  return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
}

function sanitizeHtml(html: string): string {
  return html.replace(/<\/?([A-Za-z][A-Za-z0-9-]*)\b([^>]*)>/g, (full, rawName, rawAttrs) => {
    const name = String(rawName).toLowerCase();
    const closing = full.startsWith("</");
    if (DISALLOWED_HTML.has(name) || !SAFE_HTML_TAGS.has(name)) {
      return escapeHtml(full);
    }
    if (closing) {
      return `</${name}>`;
    }
    const attrs = [];
    const attrRe = /([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
    let match;
    while ((match = attrRe.exec(rawAttrs))) {
      const attr = match[1].toLowerCase();
      const value = match[3] != null ? match[3] : match[4] != null ? match[4] : match[5];
      if (attr.startsWith("on") || attr === "style" || attr === "srcset") {
        continue;
      }
      if (attr === "href" || attr === "src") {
        const safe = sanitizeUrl(value);
        if (!safe) {
          continue;
        }
        attrs.push(`${attr}="${escapeHtml(safe)}"`);
        continue;
      }
      if (
        ["alt", "title", "class", "id", "align", "checked", "disabled", "type", "colspan", "rowspan", "start"].includes(
          attr
        )
      ) {
        attrs.push(`${attr}="${escapeHtml(value)}"`);
      }
    }
    if (name === "a" && !attrs.some((item) => item.startsWith("href="))) {
      return `<a>`;
    }
    if (name === "input") {
      return `<input type="checkbox" disabled${
        attrs.includes('checked="checked"') || /\bchecked\b/.test(rawAttrs) ? " checked" : ""
      }>`;
    }
    const selfClosing = name === "br" || name === "hr" || name === "img" || full.endsWith("/>");
    return `<${name}${attrs.length ? ` ${attrs.join(" ")}` : ""}${selfClosing && name !== "a" ? "" : ""}>`;
  });
}

function renderInline(source: string, footnotes: FootnoteMap, footnoteOrder: string[]): string {
  let output = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === "\\" && i + 1 < source.length && /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/.test(source[i + 1])) {
      output += escapeHtml(source[i + 1]);
      i += 2;
      continue;
    }
    if (ch === "`") {
      let ticks = 1;
      while (source[i + ticks] === "`") {
        ticks += 1;
      }
      const close = source.indexOf("`".repeat(ticks), i + ticks);
      if (close !== -1) {
        output += `<code>${escapeHtml(source.slice(i + ticks, close).replace(/\n/g, " "))}</code>`;
        i = close + ticks;
        continue;
      }
    }
    if (source.startsWith("![", i)) {
      const labelEnd = findClosing(source, i + 1, "[", "]");
      if (labelEnd !== -1) {
        const dest = parseLinkDestination(source, labelEnd + 1);
        if (dest) {
          const src = sanitizeUrl(dest.href);
          const alt = source.slice(i + 2, labelEnd);
          output += src
            ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${
                dest.title ? ` title="${escapeHtml(dest.title)}"` : ""
              }>`
            : escapeHtml(alt);
          i = dest.end;
          continue;
        }
      }
    }
    if (ch === "[") {
      if (source[i + 1] === "^") {
        const close = source.indexOf("]", i + 2);
        if (close !== -1) {
          const id = source.slice(i + 2, close);
          if (footnotes[id] != null) {
            if (!footnoteOrder.includes(id)) {
              footnoteOrder.push(id);
            }
            const n = footnoteOrder.indexOf(id) + 1;
            output += `<sup class="md-footnote-ref"><a href="#fn-${escapeHtml(id)}" id="fnref-${escapeHtml(
              id
            )}">${n}</a></sup>`;
            i = close + 1;
            continue;
          }
        }
      }
      const labelEnd = findClosing(source, i, "[", "]");
      if (labelEnd !== -1) {
        const dest = parseLinkDestination(source, labelEnd + 1);
        if (dest) {
          const href = sanitizeUrl(dest.href);
          const label = renderInline(source.slice(i + 1, labelEnd), footnotes, footnoteOrder);
          output += href
            ? `<a href="${escapeHtml(href)}"${
                dest.title ? ` title="${escapeHtml(dest.title)}"` : ""
              } target="_blank" rel="noopener noreferrer">${label}</a>`
            : label;
          i = dest.end;
          continue;
        }
      }
    }
    if (ch === "<") {
      const close = source.indexOf(">", i + 1);
      if (close !== -1) {
        const inner = source.slice(i + 1, close);
        if (/^[A-Za-z][A-Za-z0-9+.-]*:[^\s>]+$/.test(inner) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inner)) {
          output += renderAutolink(inner.includes("@") && !inner.includes(":") ? `mailto:${inner}` : inner, inner);
          i = close + 1;
          continue;
        }
        if (/^\/?[A-Za-z][A-Za-z0-9-]*(\s[^>]*)?\/?$/.test(inner) || /^\/[A-Za-z]/.test(inner)) {
          output += sanitizeHtml(source.slice(i, close + 1));
          i = close + 1;
          continue;
        }
      }
    }
    if (source.startsWith("~~", i) || (ch === "~" && source[i + 1] !== "~" && source[i - 1] !== "~")) {
      const marker = source.startsWith("~~", i) ? "~~" : "~";
      const close = source.indexOf(marker, i + marker.length);
      if (close !== -1 && close > i + marker.length) {
        output += `<del>${renderInline(source.slice(i + marker.length, close), footnotes, footnoteOrder)}</del>`;
        i = close + marker.length;
        continue;
      }
    }
    if (source.startsWith("**", i) || source.startsWith("__", i)) {
      const marker = source.slice(i, i + 2);
      const close = source.indexOf(marker, i + 2);
      if (close !== -1 && close > i + 2) {
        output += `<strong>${renderInline(source.slice(i + 2, close), footnotes, footnoteOrder)}</strong>`;
        i = close + 2;
        continue;
      }
    }
    if ((ch === "*" || ch === "_") && source[i + 1] !== ch) {
      const close = source.indexOf(ch, i + 1);
      if (close !== -1 && close > i + 1 && source[i + 1] !== " " && source[close - 1] !== " ") {
        output += `<em>${renderInline(source.slice(i + 1, close), footnotes, footnoteOrder)}</em>`;
        i = close + 1;
        continue;
      }
    }
    if (ch === "&") {
      const entity = source.slice(i).match(/^&(#\d+|#x[0-9A-Fa-f]+|[A-Za-z][A-Za-z0-9]+);/);
      if (entity) {
        output += entity[0];
        i += entity[0].length;
        continue;
      }
    }
    const rest = source.slice(i);
    const urlMatch = rest.match(/^(https?:\/\/[^\s<]+[^\s<.,;:!?)\]])/i);
    if (urlMatch && (i === 0 || /[\s(]/.test(source[i - 1]))) {
      output += renderAutolink(urlMatch[1], urlMatch[1]);
      i += urlMatch[1].length;
      continue;
    }
    const wwwMatch = rest.match(/^(www\.[^\s<]+[^\s<.,;:!?)\]])/i);
    if (wwwMatch && (i === 0 || /[\s(]/.test(source[i - 1]))) {
      output += renderAutolink(wwwMatch[1], wwwMatch[1]);
      i += wwwMatch[1].length;
      continue;
    }
    const emailMatch = rest.match(/^([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/);
    if (emailMatch && (i === 0 || /[\s(]/.test(source[i - 1]))) {
      output += renderAutolink(`mailto:${emailMatch[1]}`, emailMatch[1]);
      i += emailMatch[1].length;
      continue;
    }
    if (ch === "\n") {
      const hard = i >= 2 && source[i - 1] === " " && source[i - 2] === " ";
      output += hard || (i >= 1 && source[i - 1] === "\\") ? "<br>\n" : "\n";
      i += 1;
      continue;
    }
    output += escapeHtml(ch);
    i += 1;
  }
  return output;
}

function alignAttr(align: Align): string {
  return align ? ` align="${align}"` : "";
}

function renderBlocks(blocks: Block[], footnotes: FootnoteMap, footnoteOrder: string[]): string {
  return blocks
    .map((block) => {
      if (block.type === "heading") {
        return `<h${block.level}>${renderInline(block.text, footnotes, footnoteOrder)}</h${block.level}>`;
      }
      if (block.type === "paragraph") {
        return `<p>${renderInline(block.text, footnotes, footnoteOrder)}</p>`;
      }
      if (block.type === "code") {
        const lang = block.lang ? ` class="language-${escapeHtml(block.lang)}"` : "";
        return `<pre><code${lang}>${escapeHtml(block.text)}</code></pre>`;
      }
      if (block.type === "blockquote") {
        return `<blockquote>${renderBlocks(block.blocks, footnotes, footnoteOrder)}</blockquote>`;
      }
      if (block.type === "hr") {
        return "<hr>";
      }
      if (block.type === "html") {
        return sanitizeHtml(block.html);
      }
      if (block.type === "table") {
        const header = block.header
          .map(
            (cell, index) =>
              `<th${alignAttr(block.aligns[index] || null)}>${renderInline(cell, footnotes, footnoteOrder)}</th>`
          )
          .join("");
        const rows = block.rows
          .map((row) => {
            const cells = block.header
              .map(
                (_, index) =>
                  `<td${alignAttr(block.aligns[index] || null)}>${renderInline(
                    row[index] || "",
                    footnotes,
                    footnoteOrder
                  )}</td>`
              )
              .join("");
            return `<tr>${cells}</tr>`;
          })
          .join("");
        return `<table><thead><tr>${header}</tr></thead><tbody>${rows}</tbody></table>`;
      }
      if (block.type === "list") {
        const tag = block.ordered ? "ol" : "ul";
        const start = block.ordered && block.start !== 1 ? ` start="${block.start}"` : "";
        const items = block.items
          .map((item) => {
            const checkbox =
              item.checked == null ? "" : `<input type="checkbox" disabled${item.checked ? " checked" : ""}> `;
            const nestedBlocks: ?(Block[]) = Array.isArray(item.children) ? item.children : null;
            const body = nestedBlocks
              ? renderBlocks(nestedBlocks, footnotes, footnoteOrder)
              : renderInline(item.content, footnotes, footnoteOrder);
            const taskClass = item.checked == null ? "" : ' class="task-list-item"';
            return `<li${taskClass}>${checkbox}${body}</li>`;
          })
          .join("");
        const listClass = block.items.some((item) => item.checked != null) ? ' class="contains-task-list"' : "";
        return `<${tag}${start}${listClass}>${items}</${tag}>`;
      }
      if (block.type === "footnotes") {
        const items = block.items
          .map((item) => {
            return `<li id="fn-${escapeHtml(item.id)}">${renderBlocks(
              item.blocks,
              footnotes,
              footnoteOrder
            )} <a href="#fnref-${escapeHtml(item.id)}" class="md-footnote-back">↩</a></li>`;
          })
          .join("");
        return `<section class="md-footnotes"><hr><ol>${items}</ol></section>`;
      }
      return "";
    })
    .join("\n");
}

export function markdownToHtml(source: string): string {
  const extracted = extractFootnotes(normalizeNewlines(source || "").split("\n"));
  const blocks = parseBlocks(extracted.lines);
  const footnoteOrder: string[] = [];
  const html = renderBlocks(blocks, extracted.footnotes, footnoteOrder);
  if (footnoteOrder.length === 0) {
    return html;
  }
  const items = footnoteOrder.map((id) => ({
    id,
    blocks: parseBlocks((extracted.footnotes[id] || "").split("\n")),
  }));
  return `${html}\n${renderBlocks([{ type: "footnotes", items }], extracted.footnotes, footnoteOrder)}`;
}

export function sanitizeMarkdownHtml(html: string): string {
  return sanitizeHtml(html);
}
