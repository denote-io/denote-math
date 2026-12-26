import type { Inline } from "./inline";
import { parseNote, type Block } from "./markdown";

const HEADINGS = [
  "section",
  "subsection",
  "subsubsection",
  "paragraph",
  "subparagraph",
  "subparagraph",
];
const ENUMERATE_COUNTERS = ["enumi", "enumii", "enumiii", "enumiv"];
/** LaTeX stops with an error past these depths. A quote counts as a list. */
const MAX_LISTS = 6;
const MAX_SAME_LISTS = 4;

const LINE_BREAK = "\\newline\n";
const WEB_ADDRESS = /^(?:https?|ftp|mailto|tel):/i;

/** Environments that start math on their own, so `\[` around them is an error. */
const EQUATION =
  /^\\begin\{((?:equation|align|alignat|flalign|gather|multline|eqnarray|displaymath|math|numcases|subnumcases)\*?)\}/;

/** Packages for commands that Denote draws but plain LaTeX with amsmath does not know. */
const MATH_PACKAGES: ReadonlyArray<readonly [RegExp, string]> = [
  [/\\(?:ce|pu)\s*\{/, "\\usepackage[version=4]{mhchem}"],
  [/\\(?:b|x)?cancel(?:to)?\b/, "\\usepackage{cancel}"],
  [/\\(?:[bB]ra|[kK]et|[bB]raket|[kK]etbra|[sS]et)\b/, "\\usepackage{braket}"],
  [/\\(?:color|textcolor|colorbox|fcolorbox|definecolor)\b/, "\\usepackage{xcolor}"],
  [/\\begin\{(?:sub)?numcases\}/, "\\usepackage{cases}"],
  [/\\require\b/, "\\providecommand{\\require}[1]{}"],
];

const TEXT_ESCAPES: Readonly<Record<string, string>> = {
  "\\": "\\textbackslash{}",
  "{": "\\{",
  "}": "\\}",
  $: "\\$",
  "%": "\\%",
  "&": "\\&",
  "#": "\\#",
  _: "\\_",
  "^": "\\textasciicircum{}",
  "~": "\\textasciitilde{}",
  "<": "\\textless{}",
  ">": "\\textgreater{}",
  "|": "\\textbar{}",
  // Braces keep a bracket from being read as an optional argument, as after \item.
  "[": "{[}",
  "]": "{]}",
  "`": "\\textasciigrave{}",
  "\u00a0": "~",
};

/** Text for LaTeX, with every special character as itself. Not for math or code blocks. */
function escapeText(text: string): string {
  return text
    .replace(/[\\{}$%&#_^~<>|[\]`\u00a0]/g, (char) => TEXT_ESCAPES[char])
    // Two hyphens would join into a dash. An empty group does not keep them apart in XeLaTeX.
    .replace(/-(?=-)/g, "-\\/");
}

/** A web address for `\href` and `\url`, also inside the argument of another command. */
function escapeUrl(url: string): string {
  let encoded = "";
  for (const char of url) {
    if (/[A-Za-z0-9\-._~:/?#@!&'()*+,;=%]/.test(char)) {
      encoded += char;
    } else {
      const code = char.codePointAt(0) ?? 0xfffd;
      encoded += encodeURIComponent(code >= 0xd800 && code <= 0xdfff ? "\ufffd" : char);
    }
  }
  return encoded.replace(/[%#&]/g, "\\$&");
}

function plainText(children: readonly Inline[]): string {
  return children
    .map((child) => {
      if (child.type === "text" || child.type === "code") {
        return child.value;
      }
      return "children" in child ? plainText(child.children) : "\u0000";
    })
    .join("");
}

/** A formula as LaTeX writes it: `\(x\)` in a line, `\[x\]` on its own, an equation environment as it is. */
function formulaToLatex(tex: string, display: boolean): string {
  // TeX stops at a blank line inside math.
  const source = tex.replace(/\n[ \t]*(?=\n)/g, "").trim();
  const environment = EQUATION.exec(source)?.[1];
  if (
    environment !== undefined &&
    source.endsWith(`\\end{${environment}}`) &&
    source.split(`\\begin{${environment}}`).length === 2
  ) {
    return source;
  }
  if (display) {
    return `\\[\n${source}\n\\]`;
  }
  // A comment would hide the closing delimiter on the same line.
  const comment = /(?<!\\)(?:\\\\)*%[^\n]*$/.test(source);
  return `\\(${source}${comment ? "\n" : ""}\\)`;
}

interface Formula {
  tex: string;
  display: boolean;
}

/** Denote sets a formula with two dollar signs on its own when it is the whole paragraph. */
function displayFormula(children: readonly Inline[]): string | null {
  const [only] = children;
  return children.length === 1 && only.type === "math" && only.double ? only.tex : null;
}

function inlineFormulas(children: readonly Inline[], formulas: Formula[]): void {
  for (const child of children) {
    if (child.type === "math") {
      formulas.push({ tex: child.tex, display: false });
    } else if ("children" in child) {
      inlineFormulas(child.children, formulas);
    }
  }
}

function blockFormulas(blocks: readonly Block[], formulas: Formula[]): void {
  for (const block of blocks) {
    if (block.type === "math") {
      formulas.push({ tex: block.tex, display: true });
    } else if (block.type === "paragraph") {
      const display = displayFormula(block.children);
      if (display === null) {
        inlineFormulas(block.children, formulas);
      } else {
        formulas.push({ tex: display, display: true });
      }
    } else if (block.type === "heading") {
      inlineFormulas(block.children, formulas);
    } else if (block.type === "quote") {
      blockFormulas(block.children, formulas);
    } else if (block.type === "list") {
      block.items.forEach((item) => blockFormulas(item.children, formulas));
    } else if (block.type === "table") {
      block.rows.forEach((row) => row.forEach((cell) => inlineFormulas(cell, formulas)));
    }
  }
}

function verbatimSources(blocks: readonly Block[]): string[] {
  return blocks.flatMap((block) => {
    if (block.type === "code" || block.type === "html") {
      return [block.value];
    }
    if (block.type === "quote") {
      return verbatimSources(block.children);
    }
    return block.type === "list"
      ? block.items.flatMap((item) => verbatimSources(item.children))
      : [];
  });
}

interface Depth {
  lists: number;
  bullets: number;
  numbers: number;
}

class Writer {
  links = false;
  strike = false;

  constructor(
    /** Name of the environment for code, one that no code block of the note ends. */
    private readonly code: string,
    /** Levels to lift headings by when the first one is the title. */
    private readonly lift: number,
  ) {}

  inlines(children: readonly Inline[]): string {
    const parts: string[] = [];
    for (const child of children) {
      if (child.type !== "break") {
        parts.push(this.inline(child));
      } else if (parts.join("").trim() !== "") {
        // \newline at the start of a paragraph is an error.
        parts.push(LINE_BREAK);
      }
    }
    while (parts[parts.length - 1] === LINE_BREAK) {
      parts.pop();
    }
    return parts.join("");
  }

  private inline(node: Exclude<Inline, { type: "break" }>): string {
    switch (node.type) {
      case "text":
        return escapeText(node.value);
      case "code":
        return `\\texttt{${escapeText(node.value)}}`;
      case "math":
        return formulaToLatex(node.tex, false);
      case "emphasis":
        return `\\emph{${this.inlines(node.children)}}`;
      case "strong":
        return `\\textbf{${this.inlines(node.children)}}`;
      case "strike":
        this.strike = true;
        return `\\sout{${this.inlines(node.children)}}`;
      case "image":
        // The image file is not part of the document, so including it would stop the compiler.
        return escapeText(`[Image: ${node.alt.trim() === "" ? node.url : node.alt}]`);
      case "link": {
        const text = this.inlines(node.children);
        if (!WEB_ADDRESS.test(node.url)) {
          return text;
        }
        this.links = true;
        const url = escapeUrl(node.url);
        const bare = text.trim() === "" || plainText(node.children) === node.url;
        return bare ? `\\url{${url}}` : `\\href{${url}}{${text}}`;
      }
    }
  }

  blocks(blocks: readonly Block[], depth: Depth = { lists: 0, bullets: 0, numbers: 0 }): string {
    return blocks
      .map((block) => this.block(block, depth))
      .filter((latex) => latex !== "")
      .join("\n\n");
  }

  private block(block: Block, depth: Depth): string {
    switch (block.type) {
      case "heading": {
        const level = Math.max(1, block.level - this.lift);
        return `\\${HEADINGS[level - 1]}{${this.inlines(block.children)}}`;
      }
      case "paragraph": {
        const display = displayFormula(block.children);
        return display === null ? this.inlines(block.children) : formulaToLatex(display, true);
      }
      case "math":
        return formulaToLatex(block.tex, true);
      case "code":
      case "html":
        return `\\begin{${this.code}}\n${block.value.replace(/\t/g, "    ")}\n\\end{${this.code}}`;
      case "comment":
        return block.value
          .split("\n")
          .map((line) => `% ${line}`.trimEnd())
          .join("\n");
      case "rule":
        return "\\begin{center}\\rule{0.5\\linewidth}{0.5pt}\\end{center}";
      case "quote": {
        const inner = this.blocks(block.children, { ...depth, lists: depth.lists + 1 });
        return inner === "" || depth.lists >= MAX_LISTS ? inner : `\\begin{quote}\n${inner}\n\\end{quote}`;
      }
      case "table": {
        const rows = block.rows.map((row) => {
          const cells = row.map((cell) => this.inlines(cell));
          // A star after \\ is read as part of it.
          return `${cells.join(" & ").replace(/^\*/, "{}*")} \\\\`;
        });
        return [
          "\\begin{center}",
          `\\begin{tabular}{${block.alignments.join("")}}`,
          "\\hline",
          rows[0],
          "\\hline",
          ...rows.slice(1),
          "\\hline",
          "\\end{tabular}",
          "\\end{center}",
        ].join("\n");
      }
      case "list":
        return this.list(block, depth);
    }
  }

  private list(list: Extract<Block, { type: "list" }>, depth: Depth): string {
    const same = list.ordered ? depth.numbers : depth.bullets;
    const inner: Depth = {
      lists: depth.lists + 1,
      bullets: depth.bullets + (list.ordered ? 0 : 1),
      numbers: depth.numbers + (list.ordered ? 1 : 0),
    };
    if (depth.lists >= MAX_LISTS || same >= MAX_SAME_LISTS) {
      return list.items
        .map((item, index) => {
          const marker = list.ordered ? `${list.start + index}.` : "\\textbullet{}";
          return `${marker} ${this.blocks(item.children, depth)}`.trimEnd();
        })
        .join("\n\n");
    }
    const environment = list.ordered ? "enumerate" : "itemize";
    const lines = [`\\begin{${environment}}`];
    if (list.ordered && list.start !== 1) {
      lines.push(`\\setcounter{${ENUMERATE_COUNTERS[same]}}{${list.start - 1}}`);
    }
    for (const item of list.items) {
      const box = item.checked === null ? "" : item.checked ? "[$\\boxtimes$]" : "[$\\square$]";
      lines.push(`\\item${box} ${this.blocks(item.children, inner)}`.trimEnd());
    }
    lines.push(`\\end{${environment}}`);
    return lines.join("\n");
  }
}

/** The formulas of a note in reading order, each ready to paste into a LaTeX document. */
export function noteFormulas(markdown: string): string[] {
  const formulas: Formula[] = [];
  blockFormulas(parseNote(markdown).blocks, formulas);
  return formulas.map((formula) => formulaToLatex(formula.tex, formula.display));
}

/**
 * Turns a Denote note into a LaTeX article that compiles on its own. What LaTeX
 * cannot show without files or packages the reader may not have (images, HTML)
 * stays readable text instead of stopping the compiler.
 */
export function noteToLatex(markdown: string): string {
  const note = parseNote(markdown);
  let { title, blocks } = note;
  let lift = 0;
  const [first] = blocks;
  const topHeadings = blocks.filter((block) => block.type === "heading" && block.level === 1);
  if (title === null && first?.type === "heading" && first.level === 1 && topHeadings.length === 1) {
    title = first.children;
    blocks = blocks.slice(1);
    lift = 1;
  }

  const sources = verbatimSources(blocks);
  let code = "verbatim";
  while (sources.some((source) => source.includes(`\\end{${code}}`))) {
    code = code === "verbatim" ? "notecode" : `${code}x`;
  }

  const writer = new Writer(code, lift);
  const body = writer.blocks(blocks);
  const heading = title === null ? "" : writer.inlines(title);

  const formulas: Formula[] = [];
  blockFormulas(
    title === null ? blocks : [{ type: "heading", level: 1, children: title }, ...blocks],
    formulas,
  );
  const math = formulas.map((formula) => formula.tex).join("\n");

  const lines = [
    "\\documentclass{article}",
    "\\usepackage{amsmath}",
    "\\usepackage{amssymb}",
    "\\usepackage{mathtools}",
    ...MATH_PACKAGES.filter(([command]) => command.test(math)).map(([, line]) => line),
  ];
  if (writer.strike) {
    // Without ulem the text stays, only the line through it is lost.
    lines.push("\\IfFileExists{ulem.sty}{\\usepackage[normalem]{ulem}}{\\providecommand{\\sout}[1]{#1}}");
  }
  if (code !== "verbatim") {
    lines.push("\\usepackage{verbatim}", `\\newenvironment{${code}}{\\verbatim}{\\endverbatim}`);
  }
  if (writer.links) {
    lines.push("\\usepackage{hyperref}");
  }
  lines.push("\\setcounter{secnumdepth}{0}", "");
  if (title !== null) {
    lines.push(`\\title{${heading}}`);
    if (note.authors.length > 0) {
      lines.push(`\\author{${note.authors.map(escapeText).join(" \\and ")}}`);
    }
    lines.push(`\\date{${escapeText(note.date ?? "")}}`, "");
  }
  lines.push("\\begin{document}", "");
  if (title !== null) {
    lines.push("\\maketitle", "");
  }
  if (body !== "") {
    lines.push(body, "");
  }
  lines.push("\\end{document}", "");
  return lines.join("\n");
}
