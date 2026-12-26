import { normalizeLabel, parseInlines, type Inline, type References } from "./inline";

export type Alignment = "l" | "c" | "r";

export interface ListItem {
  /** Null unless the item is a task. */
  checked: boolean | null;
  children: Block[];
}

export type Block =
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "code"; value: string }
  | { type: "math"; tex: string }
  | { type: "quote"; children: Block[] }
  | { type: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { type: "rule" }
  | { type: "table"; alignments: Alignment[]; rows: Inline[][][] }
  | { type: "html"; value: string }
  | { type: "comment"; value: string };

export interface Note {
  title: Inline[] | null;
  authors: string[];
  date: string | null;
  blocks: Block[];
}

const FENCE = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/;
const RULE = /^ {0,3}([-*_])[ \t]*(?:\1[ \t]*){2,}$/;
const QUOTE = /^ {0,3}>( ?)(.*)$/;
const LIST_MARKER = /^( {0,3})(?:([-+*])|(\d{1,9})([.)]))( +|$)(.*)$/;
const UNDERLINE = /^ {0,3}(=+|-+)[ \t]*$/;
const DEFINITION =
  /^ {0,3}\[(?!\^)((?:[^\]\\]|\\.)+)\]:[ \t]*<?([^\s>]+)>?(?:[ \t]+(?:"[^"]*"|'[^']*'|\([^)]*\)))?[ \t]*$/;
const TABLE_DIVIDER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const CALLOUT = /^(?:\[!([A-Za-z]+)\]|!\[([A-Za-z]+)\])[ \t]*(.*)$/;
const TASK = /^\[([ xX])\](?: +|$)(.*)$/;
const HTML_BLOCK =
  /^ {0,3}<\/?(?:address|article|aside|audio|blockquote|body|br|center|dd|details|dialog|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|iframe|img|li|main|nav|ol|p|pre|script|section|style|summary|table|tbody|td|tfoot|th|thead|tr|ul|video)(?=[\s/>]|$)/i;
const HTML_LINE = /^ {0,3}<\/?[A-Za-z][^<>]*>[ \t]*$/;
const HTML_COMMENT = /^ {0,3}<!--/;

/** Deeper quotes and lists stay text, so that no note can exhaust the call stack. */
const MAX_NESTING = 32;

const isBlank = (line: string) => line.trim() === "";
const indentOf = (line: string) => line.length - line.trimStart().length;

function fenceOf(line: string): { indent: number; closing: RegExp; info: string } | null {
  const match = FENCE.exec(line);
  if (!match) {
    return null;
  }
  const [, indent, marker, info] = match;
  const char = marker[0];
  if (char === "`" && info.includes("`")) {
    return null;
  }
  return {
    indent: indent.length,
    closing: new RegExp(`^ {0,3}${char}{${marker.length},}[ \\t]*$`),
    info: info.trim(),
  };
}

interface Marker {
  /** Same for the items of one list: the bullet, or the character after the number. */
  kind: string;
  ordered: boolean;
  start: number;
  /** Column where the text of the item starts. */
  content: number;
  rest: string;
}

function markerOf(line: string): Marker | null {
  const match = LIST_MARKER.exec(line);
  if (!match || RULE.test(line)) {
    return null;
  }
  const [, indent, bullet, number, delimiter, gap, rest] = match;
  const width = indent.length + (bullet ?? `${number}${delimiter}`).length;
  // More than four spaces after the marker start an indented code block inside the item.
  const spaces = rest === "" || gap.length > 4 ? 1 : gap.length;
  return {
    kind: bullet ?? delimiter,
    ordered: bullet === undefined,
    start: bullet === undefined ? Number(number) : 1,
    content: width + spaces,
    rest: " ".repeat(gap.length - Math.min(gap.length, spaces)) + rest,
  };
}

/** Whether a line ends the paragraph before it without a blank line. */
function interruptsParagraph(line: string): boolean {
  if (fenceOf(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || HTML_BLOCK.test(line)) {
    return true;
  }
  const marker = markerOf(line);
  return marker !== null && marker.rest.trim() !== "" && (!marker.ordered || marker.start === 1);
}

/** Whether `line` can continue the paragraph that `previous` belongs to without the indent or `>` of its container. */
function continuesLazily(previous: string, line: string): boolean {
  return (
    !isBlank(line) &&
    !isBlank(previous) &&
    !fenceOf(previous) &&
    !HEADING.test(previous) &&
    !RULE.test(previous) &&
    !interruptsParagraph(line)
  );
}

function splitRow(line: string): { cells: string[]; leadingPipe: boolean } {
  let row = line.trim();
  const leadingPipe = row.startsWith("|");
  if (leadingPipe) {
    row = row.slice(1);
  }
  if (row.endsWith("|") && !row.endsWith("\\|")) {
    row = row.slice(0, -1);
  }
  const cells: string[] = [];
  let cell = "";
  for (let index = 0; index < row.length; index += 1) {
    if (row[index] === "\\" && row[index + 1] === "|") {
      cell += "|";
      index += 1;
    } else if (row[index] === "|") {
      cells.push(cell);
      cell = "";
    } else {
      cell += row[index];
    }
  }
  cells.push(cell);
  return { cells, leadingPipe };
}

function startsTable(lines: readonly string[], index: number): boolean {
  const divider = lines[index + 1];
  return (
    lines[index].includes("|") &&
    divider !== undefined &&
    divider.includes("|") &&
    TABLE_DIVIDER.test(divider) &&
    splitRow(lines[index]).cells.length === splitRow(divider).cells.length
  );
}

function collectReferences(lines: readonly string[]): Map<string, string> {
  const references = new Map<string, string>();
  let closing: RegExp | null = null;
  for (const line of lines) {
    if (closing) {
      closing = closing.test(line) ? null : closing;
      continue;
    }
    const fence = fenceOf(line);
    if (fence) {
      closing = fence.closing;
      continue;
    }
    const definition = DEFINITION.exec(line);
    const label = definition ? normalizeLabel(definition[1]) : "";
    if (definition && !references.has(label)) {
      references.set(label, definition[2]);
    }
  }
  return references;
}

class BlockParser {
  constructor(private readonly references: References) {}

  parse(lines: readonly string[], depth = 0): Block[] {
    const blocks: Block[] = [];
    const nests = depth < MAX_NESTING;
    let index = 0;
    while (index < lines.length) {
      const line = lines[index];
      if (isBlank(line) || DEFINITION.test(line)) {
        index += 1;
        continue;
      }
      const fence = fenceOf(line);
      const heading = HEADING.exec(line);
      if (fence) {
        index = this.fenced(lines, index, fence, blocks);
      } else if (heading) {
        blocks.push({ type: "heading", level: heading[1].length, children: this.headingText(heading[2] ?? "") });
        index += 1;
      } else if (RULE.test(line)) {
        blocks.push({ type: "rule" });
        index += 1;
      } else if (nests && QUOTE.test(line)) {
        index = this.quote(lines, index, depth, blocks);
      } else if (nests && markerOf(line)) {
        index = this.list(lines, index, depth, blocks);
      } else if (/^ {4}/.test(line)) {
        index = this.indented(lines, index, blocks);
      } else if (HTML_COMMENT.test(line) || HTML_BLOCK.test(line) || HTML_LINE.test(line)) {
        index = this.html(lines, index, blocks);
      } else if (startsTable(lines, index)) {
        index = this.table(lines, index, blocks);
      } else {
        index = this.paragraph(lines, index, blocks);
      }
    }
    return blocks;
  }

  private headingText(source: string): Inline[] {
    const text = /^#+$/.test(source.trim()) ? "" : source.replace(/[ \t]+#+[ \t]*$/, "").trim();
    return parseInlines(text, this.references);
  }

  private fenced(
    lines: readonly string[],
    start: number,
    fence: NonNullable<ReturnType<typeof fenceOf>>,
    blocks: Block[],
  ): number {
    const body: string[] = [];
    let index = start + 1;
    while (index < lines.length && !fence.closing.test(lines[index])) {
      const line = lines[index];
      body.push(line.slice(Math.min(fence.indent, indentOf(line))));
      index += 1;
    }
    const language = fence.info.split(/\s+/)[0].toLowerCase();
    blocks.push(
      language === "math"
        ? { type: "math", tex: body.join("\n") }
        : { type: "code", value: body.join("\n") },
    );
    return index + 1;
  }

  private quote(lines: readonly string[], start: number, depth: number, blocks: Block[]): number {
    const inner: string[] = [];
    let index = start;
    while (index < lines.length) {
      const quoted = QUOTE.exec(lines[index]);
      if (quoted) {
        inner.push(quoted[2]);
      } else if (inner.length > 0 && continuesLazily(inner[inner.length - 1], lines[index])) {
        inner.push(lines[index]);
      } else {
        break;
      }
      index += 1;
    }
    const callout = CALLOUT.exec(inner[0]);
    const label = callout ? (callout[1] ?? callout[2]) : "";
    if (callout) {
      inner[0] = callout[3];
    }
    const children = this.parse(inner, depth + 1);
    if (label !== "") {
      const name = label[0].toUpperCase() + label.slice(1).toLowerCase();
      children.unshift({
        type: "paragraph",
        children: [{ type: "strong", children: [{ type: "text", value: name }] }],
      });
    }
    blocks.push({ type: "quote", children });
    return index;
  }

  private list(lines: readonly string[], start: number, depth: number, blocks: Block[]): number {
    const first = markerOf(lines[start]) as Marker;
    const items: ListItem[] = [];
    let index = start;
    while (index < lines.length) {
      const marker = markerOf(lines[index]);
      if (!marker || marker.kind !== first.kind) {
        break;
      }
      const body = [marker.rest];
      index += 1;
      while (index < lines.length) {
        const line = lines[index];
        if (isBlank(line)) {
          let next = index + 1;
          while (next < lines.length && isBlank(lines[next])) {
            next += 1;
          }
          if (next === lines.length || indentOf(lines[next]) < marker.content) {
            break;
          }
          body.push(...lines.slice(index, next).map(() => ""));
          index = next;
        } else if (indentOf(line) >= marker.content) {
          body.push(line.slice(marker.content));
          index += 1;
        } else if (!markerOf(line) && continuesLazily(body[body.length - 1], line)) {
          body.push(line.trimStart());
          index += 1;
        } else {
          break;
        }
      }
      const task = TASK.exec(body[0]);
      if (task) {
        body[0] = task[2];
      }
      items.push({
        checked: task ? task[1] !== " " : null,
        children: this.parse(body, depth + 1),
      });
      let next = index;
      while (next < lines.length && isBlank(lines[next])) {
        next += 1;
      }
      if (next < lines.length && markerOf(lines[next])?.kind === first.kind) {
        index = next;
      }
    }
    blocks.push({ type: "list", ordered: first.ordered, start: first.start, items });
    return index;
  }

  private indented(lines: readonly string[], start: number, blocks: Block[]): number {
    const body: string[] = [];
    let index = start;
    while (index < lines.length && (/^ {4}/.test(lines[index]) || isBlank(lines[index]))) {
      body.push(lines[index].slice(4));
      index += 1;
    }
    while (isBlank(body[body.length - 1])) {
      body.pop();
    }
    blocks.push({ type: "code", value: body.join("\n") });
    return index;
  }

  private html(lines: readonly string[], start: number, blocks: Block[]): number {
    const body: string[] = [];
    let index = start;
    const comment = HTML_COMMENT.test(lines[start]);
    while (index < lines.length && (comment || !isBlank(lines[index]))) {
      body.push(lines[index]);
      index += 1;
      if (comment && lines[index - 1].includes("-->")) {
        break;
      }
    }
    const value = body.join("\n");
    const hidden = /^\s*<!--([\s\S]*?)-->\s*$/.exec(value);
    blocks.push(hidden ? { type: "comment", value: hidden[1].trim() } : { type: "html", value });
    return index;
  }

  private table(lines: readonly string[], start: number, blocks: Block[]): number {
    const cellsOf = (line: string): Inline[][] => {
      const { cells, leadingPipe } = splitRow(line);
      return cells.map((cell, column) => {
        const before = /^\s/.test(cell) ? " " : column === 0 && !leadingPipe ? "" : "|";
        return parseInlines(cell.trim(), this.references, before);
      });
    };
    const header = cellsOf(lines[start]);
    const alignments = splitRow(lines[start + 1]).cells.map((cell): Alignment => {
      const rule = cell.trim();
      return rule.endsWith(":") ? (rule.startsWith(":") ? "c" : "r") : "l";
    });
    const rows = [header];
    let index = start + 2;
    while (index < lines.length && !isBlank(lines[index]) && !interruptsParagraph(lines[index])) {
      const row = cellsOf(lines[index]).slice(0, header.length);
      while (row.length < header.length) {
        row.push([]);
      }
      rows.push(row);
      index += 1;
    }
    blocks.push({ type: "table", alignments, rows });
    return index;
  }

  private paragraph(lines: readonly string[], start: number, blocks: Block[]): number {
    const body = [lines[start].trimStart()];
    let index = start + 1;
    while (index < lines.length && !isBlank(lines[index])) {
      const line = lines[index];
      const underline = UNDERLINE.exec(line);
      if (underline) {
        blocks.push({
          type: "heading",
          level: underline[1][0] === "=" ? 1 : 2,
          children: parseInlines(body.join("\n").trim(), this.references),
        });
        return index + 1;
      }
      if (interruptsParagraph(line) || startsTable(lines, index)) {
        break;
      }
      body.push(line.trimStart());
      index += 1;
    }
    blocks.push({
      type: "paragraph",
      children: parseInlines(body.join("\n").trimEnd(), this.references),
    });
    return index;
  }
}

function unquote(value: string): string {
  const text = value.trim();
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(text);
      return typeof parsed === "string" ? parsed : text.slice(1, -1);
    } catch {
      return text.slice(1, -1);
    }
  }
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) {
    return text.slice(1, -1).replace(/''/g, "'");
  }
  return text.replace(/\s+#.*$/, "");
}

/** Items of `[a, "b, c"]`, split at the commas outside quotes. */
function inlineList(value: string): string[] {
  const items: string[] = [];
  let item = "";
  let quote = "";
  for (const char of value.slice(1, -1)) {
    if (quote === "" && char === ",") {
      items.push(item);
      item = "";
      continue;
    }
    if (quote === "" && (char === '"' || char === "'")) {
      quote = char;
    } else if (char === quote) {
      quote = "";
    }
    item += char;
  }
  items.push(item);
  return items.map(unquote).filter((entry) => entry !== "");
}

interface Metadata {
  title: string | null;
  authors: string[];
  date: string | null;
}

/** Reads the title, authors, and date of YAML frontmatter. Other keys and anything unreadable are skipped. */
function readMetadata(lines: readonly string[]): Metadata {
  const metadata: Metadata = { title: null, authors: [], date: null };
  for (let index = 0; index < lines.length; index += 1) {
    const entry = /^(title|authors?|date)[ \t]*:(.*)$/.exec(lines[index]);
    if (!entry) {
      continue;
    }
    const nested: string[] = [];
    while (index + 1 < lines.length && /^(?:\s|$)/.test(lines[index + 1])) {
      index += 1;
      nested.push(lines[index].trim());
    }
    let value = entry[2].trim();
    const values =
      value === ""
        ? nested
            .map((line) => /^-\s+(?:name[ \t]*:)?(.*)$/.exec(line)?.[1] ?? "")
            .map(unquote)
            .filter((item) => item !== "")
        : value.startsWith("[") && value.endsWith("]")
          ? inlineList(value)
          : [];
    if (/^[|>][+-]?$/.test(value)) {
      value = nested.filter((line) => line !== "").join(" ");
    } else {
      value = unquote(value);
    }
    if (entry[1].startsWith("author")) {
      metadata.authors = values.length > 0 ? values : value === "" ? [] : [value];
    } else if (value !== "" && values.length === 0) {
      metadata[entry[1] as "title" | "date"] = value;
    }
  }
  return metadata;
}

/** Reads a Denote note: optional YAML frontmatter, then Markdown as GitHub writes it. */
export function parseNote(markdown: string): Note {
  const lines = markdown
    .replace(/^\ufeff/, "")
    .replace(/\r\n?/g, "\n")
    // Control characters are not valid in a TeX file.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .split("\n")
    .map((line) => line.replace(/^[ \t]*\t[ \t]*/, (indent) => indent.replace(/\t/g, "    ")));

  let metadata: Metadata = { title: null, authors: [], date: null };
  let body = lines;
  if (lines[0].trimEnd() === "---") {
    const end = lines.findIndex((line, index) => index > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(line));
    if (end !== -1) {
      metadata = readMetadata(lines.slice(1, end));
      body = lines.slice(end + 1);
    }
  }

  const references = collectReferences(body);
  return {
    title: metadata.title === null ? null : parseInlines(metadata.title, references),
    authors: metadata.authors,
    date: metadata.date,
    blocks: new BlockParser(references).parse(body),
  };
}
