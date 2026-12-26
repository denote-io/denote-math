import { readMath } from "./math";

export type Inline =
  | { type: "text"; value: string }
  | { type: "code"; value: string }
  | { type: "math"; tex: string; double: boolean }
  | { type: "emphasis" | "strong" | "strike"; children: Inline[] }
  | { type: "link"; url: string; children: Inline[] }
  | { type: "image"; alt: string; url: string }
  | { type: "break" };

/** Link targets by normalized label, from `[label]: target` lines. */
export type References = ReadonlyMap<string, string>;

interface Delimiter {
  type: "delimiter";
  char: "*" | "_" | "~";
  length: number;
  original: number;
  canOpen: boolean;
  canClose: boolean;
}

type Item = Inline | Delimiter;

/** Links inside link text beyond this depth stay text, so that no note can exhaust the call stack. */
const MAX_LINK_DEPTH = 8;

const PUNCTUATION = /[\p{P}\p{S}]/u;
const ESCAPABLE = /[!-/:-@[-`{-~]/;
const ESCAPED = /\\([!-/:-@[-`{-~])/g;
const AUTOLINK = /<([A-Za-z][A-Za-z0-9+.-]{1,31}:[^\s<>]*)>/y;
const EMAIL = /<([^\s<>@]+@[^\s<>@]+\.[^\s<>@]+)>/y;
const BARE_URL = /https?:\/\/[^\s<]+/y;
const ENTITY = /&(#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/y;

const ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: "\u00a0",
  copy: "\u00a9",
  reg: "\u00ae",
  trade: "\u2122",
  hellip: "\u2026",
  ndash: "\u2013",
  mdash: "\u2014",
  larr: "\u2190",
  rarr: "\u2192",
};

export function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, " ").toLowerCase();
}

function runLength(source: string, index: number, char: string): number {
  let end = index;
  while (source[end] === char) {
    end += 1;
  }
  return end - index;
}

/** Index of the next run of exactly `length` backticks, or -1. */
function findTicks(source: string, from: number, length: number): number {
  let index = from;
  while (index < source.length) {
    if (source[index] !== "`") {
      index += 1;
      continue;
    }
    const run = runLength(source, index, "`");
    if (run === length) {
      return index;
    }
    index += run;
  }
  return -1;
}

function skipSpace(source: string, from: number): number {
  let index = from;
  while (index < source.length && /\s/.test(source[index])) {
    index += 1;
  }
  return index;
}

function decodeEntity(name: string): string | null {
  if (!name.startsWith("#")) {
    return ENTITIES[name] ?? null;
  }
  const hex = name[1] === "x" || name[1] === "X";
  const code = Number.parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
  const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
  return valid ? String.fromCodePoint(code) : "\ufffd";
}

function delimiter(
  char: Delimiter["char"],
  length: number,
  previous: string,
  next: string,
): Delimiter {
  const spaceBefore = previous === "" || /\s/.test(previous);
  const spaceAfter = next === "" || /\s/.test(next);
  const punctuationBefore = PUNCTUATION.test(previous);
  const punctuationAfter = PUNCTUATION.test(next);
  const left = !spaceAfter && (!punctuationAfter || spaceBefore || punctuationBefore);
  const right = !spaceBefore && (!punctuationBefore || spaceAfter || punctuationAfter);
  // An underscore inside a word, as in snake_case, is text.
  const word = char === "_";
  return {
    type: "delimiter",
    char,
    length,
    original: length,
    canOpen: left && (!word || !right || punctuationBefore),
    canClose: right && (!word || !left || punctuationAfter),
  };
}

function flatten(items: readonly Item[]): Inline[] {
  const result: Inline[] = [];
  for (const item of items) {
    const node: Inline =
      item.type === "delimiter"
        ? { type: "text", value: item.char.repeat(item.length) }
        : item;
    const last = result[result.length - 1];
    if (node.type === "text" && last?.type === "text") {
      last.value += node.value;
    } else {
      result.push(node.type === "text" ? { ...node } : node);
    }
  }
  return result;
}

function pairs(opener: Delimiter, closer: Delimiter): boolean {
  if (opener.char !== closer.char || !opener.canOpen) {
    return false;
  }
  if (opener.char === "~") {
    return true;
  }
  // CommonMark: runs that can both open and close pair only when their lengths do not add up to a multiple of three.
  const ambiguous = opener.canClose || closer.canOpen;
  const sum = opener.original + closer.original;
  return !(ambiguous && sum % 3 === 0 && (opener.original % 3 !== 0 || closer.original % 3 !== 0));
}

/** Pairs the delimiter runs as CommonMark does, innermost first. */
function resolveEmphasis(items: Item[]): Inline[] {
  let index = 0;
  while (index < items.length) {
    const closer = items[index];
    if (closer.type !== "delimiter" || !closer.canClose) {
      index += 1;
      continue;
    }
    let openerIndex = index - 1;
    while (openerIndex >= 0) {
      const candidate = items[openerIndex];
      if (candidate.type === "delimiter" && pairs(candidate, closer)) {
        break;
      }
      openerIndex -= 1;
    }
    if (openerIndex < 0) {
      if (!closer.canOpen) {
        items[index] = { type: "text", value: closer.char.repeat(closer.length) };
      }
      index += 1;
      continue;
    }
    const opener = items[openerIndex] as Delimiter;
    const used = closer.char === "~" || (opener.length >= 2 && closer.length >= 2) ? 2 : 1;
    const children = flatten(items.slice(openerIndex + 1, index));
    const node: Inline =
      closer.char === "~"
        ? { type: "strike", children }
        : { type: used === 2 ? "strong" : "emphasis", children };
    opener.length -= used;
    closer.length -= used;
    items.splice(openerIndex + 1, index - openerIndex - 1, node);
    index = openerIndex + 2;
    if (opener.length === 0) {
      items.splice(openerIndex, 1);
      index -= 1;
    }
    if (closer.length === 0) {
      items.splice(index, 1);
    }
  }
  return flatten(items);
}

/** Index of the bracket that closes the one at `open`, or -1. */
function closingBracket(source: string, open: number): number {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\") {
      index += 1;
    } else if (char === "`") {
      const run = runLength(source, index, "`");
      const close = findTicks(source, index + run, run);
      index = (close === -1 ? index : close) + run - 1;
    } else if (char === "[") {
      depth += 1;
    } else if (char === "]") {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return -1;
}

/** Reads `target "title")` after the opening parenthesis of a link. */
function readTarget(source: string, from: number): { url: string; end: number } | null {
  let index = skipSpace(source, from);
  let url: string;
  if (source[index] === "<") {
    const close = source.indexOf(">", index + 1);
    if (close === -1 || source.slice(index, close).includes("\n")) {
      return null;
    }
    url = source.slice(index + 1, close);
    index = close + 1;
  } else {
    const start = index;
    let depth = 0;
    while (index < source.length) {
      const char = source[index];
      if (char === "\\" && index + 1 < source.length) {
        index += 2;
        continue;
      }
      if (/\s/.test(char) || (char === ")" && depth === 0)) {
        break;
      }
      depth += char === "(" ? 1 : char === ")" ? -1 : 0;
      index += 1;
    }
    url = source.slice(start, index);
  }
  index = skipSpace(source, index);
  const quote = source[index];
  if (quote === '"' || quote === "'" || quote === "(") {
    const close = source.indexOf(quote === "(" ? ")" : quote, index + 1);
    if (close === -1) {
      return null;
    }
    index = skipSpace(source, close + 1);
  }
  return source[index] === ")" ? { url: url.replace(ESCAPED, "$1"), end: index + 1 } : null;
}

interface LinkSource {
  text: string;
  url: string;
  end: number;
}

/** Reads `[text](target)`, `[text][label]`, `[label][]`, or `[label]` at the bracket at `open`. */
function readLink(source: string, open: number, references: References): LinkSource | null {
  const close = closingBracket(source, open);
  if (close === -1) {
    return null;
  }
  const text = source.slice(open + 1, close);
  if (source[close + 1] === "(") {
    const target = readTarget(source, close + 2);
    if (target) {
      return { text, ...target };
    }
  }
  if (source[close + 1] === "[") {
    const labelEnd = source.indexOf("]", close + 2);
    if (labelEnd !== -1) {
      const url = references.get(normalizeLabel(source.slice(close + 2, labelEnd) || text));
      if (url !== undefined) {
        return { text, url, end: labelEnd + 1 };
      }
    }
  }
  const url = references.get(normalizeLabel(text));
  return url === undefined ? null : { text, url, end: close + 1 };
}

/** Drops the punctuation that ends a sentence, not an address. */
function trimBareUrl(url: string): string {
  let end = url.length;
  for (;;) {
    const last = url[end - 1];
    if (/[?!.,:;*_~'"]/.test(last)) {
      end -= 1;
    } else if (last === ")" && url.slice(0, end).split(")").length > url.slice(0, end).split("(").length) {
      end -= 1;
    } else {
      return url.slice(0, end);
    }
  }
}

/**
 * Reads the Markdown of one paragraph, heading, or table cell. `before` is the
 * character in front of the source, which decides whether a formula or an
 * emphasis can start at its first character.
 */
export function parseInlines(
  source: string,
  references: References,
  before = "",
  depth = 0,
): Inline[] {
  const items: Item[] = [];
  let text = "";
  const push = (item: Item) => {
    if (text !== "") {
      items.push({ type: "text", value: text });
      text = "";
    }
    items.push(item);
  };

  let index = 0;
  while (index < source.length) {
    const char = source[index];
    const previous = index === 0 ? before : source[index - 1];

    if (char === "\\") {
      const next = source[index + 1];
      if (next === "\n") {
        push({ type: "break" });
        index = skipSpace(source, index + 2);
      } else if (next !== undefined && ESCAPABLE.test(next)) {
        text += next;
        index += 2;
      } else {
        text += char;
        index += 1;
      }
      continue;
    }

    if (char === "\n") {
      const hard = / {2,}$/.test(text);
      text = text.replace(/[ \t]+$/, "");
      if (hard) {
        push({ type: "break" });
      } else {
        text += "\n";
      }
      index = skipSpace(source, index + 1);
      continue;
    }

    if (char === "`") {
      const run = runLength(source, index, "`");
      const close = findTicks(source, index + run, run);
      if (close === -1) {
        text += "`".repeat(run);
      } else {
        let value = source.slice(index + run, close).replace(/\n/g, " ");
        if (value.startsWith(" ") && value.endsWith(" ") && value.trim() !== "") {
          value = value.slice(1, -1);
        }
        push({ type: "code", value });
      }
      index = close === -1 ? index + run : close + run;
      continue;
    }

    if (char === "$") {
      const math = readMath(source, index, previous);
      if (math) {
        push({ type: "math", tex: math.tex, double: math.double });
        index = math.end;
      } else {
        text += char;
        index += 1;
      }
      continue;
    }

    if (char === "[" || (char === "!" && source[index + 1] === "[")) {
      const image = char === "!";
      const link =
        depth < MAX_LINK_DEPTH ? readLink(source, image ? index + 1 : index, references) : null;
      if (link && image) {
        push({ type: "image", alt: link.text.replace(ESCAPED, "$1"), url: link.url });
      } else if (link) {
        push({
          type: "link",
          url: link.url,
          children: parseInlines(link.text, references, "[", depth + 1),
        });
      } else {
        text += char;
      }
      index = link ? link.end : index + 1;
      continue;
    }

    if (char === "<") {
      const comment = source.startsWith("<!--", index) ? source.indexOf("-->", index + 4) : -1;
      if (comment !== -1) {
        index = comment + 3;
        continue;
      }
      AUTOLINK.lastIndex = index;
      EMAIL.lastIndex = index;
      const address = AUTOLINK.exec(source);
      const email = address ? null : EMAIL.exec(source);
      const match = address ?? email;
      if (match) {
        push({
          type: "link",
          url: email ? `mailto:${match[1]}` : match[1],
          children: [{ type: "text", value: match[1] }],
        });
        index += match[0].length;
      } else {
        text += char;
        index += 1;
      }
      continue;
    }

    if (char === "h" && (previous === "" || /[\s(*_~]/.test(previous))) {
      BARE_URL.lastIndex = index;
      const url = trimBareUrl(BARE_URL.exec(source)?.[0] ?? "");
      if (/^https?:\/\/[^/]/.test(url)) {
        push({ type: "link", url, children: [{ type: "text", value: url }] });
        index += url.length;
        continue;
      }
    }

    if (char === "&") {
      ENTITY.lastIndex = index;
      const match = ENTITY.exec(source);
      const decoded = match ? decodeEntity(match[1]) : null;
      text += decoded ?? char;
      index += decoded !== null && match ? match[0].length : 1;
      continue;
    }

    if (char === "*" || char === "_" || char === "~") {
      const run = runLength(source, index, char);
      if (char === "~" && run !== 2) {
        text += char.repeat(run);
      } else {
        push(delimiter(char, run, previous, source[index + run] ?? ""));
      }
      index += run;
      continue;
    }

    text += char;
    index += 1;
  }

  if (text !== "") {
    items.push({ type: "text", value: text });
  }
  return resolveEmphasis(items);
}
