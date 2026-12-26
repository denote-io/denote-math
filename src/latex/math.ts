/** A formula in a line of text, found where Denote finds it. */
export interface MathSpan {
  /** Index after the last dollar sign. */
  end: number;
  tex: string;
  /** Written with two dollar signs, so it can stand on its own. */
  double: boolean;
}

const WORD = /[\p{L}\p{N}_]/u;
const LETTER = /\p{L}/u;

const isSpace = (char: string) => char === "" || char === " " || char === "\t" || char === "\n";
/** The characters that end Markdown or HTML formatting, and an opening parenthesis. */
const canFollow = (previous: string) => isSpace(previous) || /[(*_~>`]/.test(previous);

/** The TeX between the dollar signs, read with the expression Denote uses. */
function texOf(value: string): string {
  const match = /^(\$\$\s*|\$`+|\$)([\s\S]*?)(\s*\$\$|`+\$|\$)$/.exec(value);
  return (match?.[2] ?? value).trim();
}

/**
 * Reads the formula that starts at the dollar sign at `start`, or returns null
 * where Denote shows text. `previous` is the character before the dollar sign,
 * empty at the start of the text. The rules mirror Denote's own reader, so that
 * `$5 and $10` stays text and a formula is the same in the note and in LaTeX.
 */
export function readMath(text: string, start: number, previous: string): MathSpan | null {
  const first = text[start + 1] ?? "";
  let end: number;
  if (first === "`" && !LETTER.test(previous)) {
    end = endOfTicked(text, start + 1);
  } else if (!canFollow(previous)) {
    return null;
  } else if (first === "$") {
    end = endOfDouble(text, start + 2);
  } else if (isSpace(first)) {
    return null;
  } else {
    end = endOfSingle(text, start + 1);
  }
  if (end === -1) {
    return null;
  }
  const value = text.slice(start, end);
  return { end, tex: texOf(value), double: value.startsWith("$$") };
}

/** A blank line ends the paragraph, and with it the formula. */
function crossesBlankLine(text: string, lineEnd: number): boolean {
  const next = text[lineEnd + 1];
  return next === undefined || next === "\n";
}

function endOfSingle(text: string, from: number): number {
  let ticks = 0;
  let index = from;
  while (index < text.length) {
    const char = text[index];
    if (char === "\n") {
      return -1;
    }
    if (char === "$") {
      return WORD.test(text[index + 1] ?? "") ? -1 : index + 1;
    }
    // Two backticks can be code, which comes first.
    if (char === "`" && ++ticks > 1) {
      return -1;
    }
    index += 1;
    if (char === "\\" && index < text.length && text[index] !== "\n") {
      index += 1;
    }
  }
  return -1;
}

function endOfDouble(text: string, from: number): number {
  let empty = true;
  let index = from;
  while (index < text.length) {
    const char = text[index];
    if (char === "\n") {
      if (crossesBlankLine(text, index)) {
        return -1;
      }
      index += 1;
      continue;
    }
    if (char === "$") {
      if (text[index + 1] !== "$") {
        empty = false;
        index += 1;
        continue;
      }
      if (empty || WORD.test(text[index + 2] ?? "")) {
        return -1;
      }
      return index + 2;
    }
    empty &&= isSpace(char);
    index += 1;
    if (char === "\\" && index < text.length && text[index] !== "\n") {
      index += 1;
    }
  }
  return -1;
}

function endOfTicked(text: string, from: number): number {
  let index = from;
  while (text[index] === "`") {
    index += 1;
  }
  const ticks = index - from;
  while (index < text.length) {
    const char = text[index];
    if (char === "\n") {
      if (crossesBlankLine(text, index)) {
        return -1;
      }
      index += 1;
      continue;
    }
    if (char !== "`") {
      index += 1;
      continue;
    }
    const run = index;
    while (text[index] === "`") {
      index += 1;
    }
    if (index - run !== ticks) {
      continue;
    }
    return text[index] === "$" ? index + 1 : -1;
  }
  return -1;
}
