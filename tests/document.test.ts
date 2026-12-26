import { describe, expect, it } from "vitest";
import { noteToLatex } from "../src/latex/document";

/** The part of the document between `\begin{document}` and `\end{document}`. */
function body(markdown: string): string {
  const latex = noteToLatex(markdown);
  const start = latex.indexOf("\\begin{document}\n") + "\\begin{document}\n".length;
  return latex.slice(start, latex.lastIndexOf("\\end{document}")).trim();
}

function preamble(markdown: string): string {
  const latex = noteToLatex(markdown);
  return latex.slice(0, latex.indexOf("\\begin{document}"));
}

describe("document", () => {
  it("writes a complete article with a minimal preamble", () => {
    expect(noteToLatex("Plain *words*.\n")).toBe(
      [
        "\\documentclass{article}",
        "\\usepackage{amsmath}",
        "\\usepackage{amssymb}",
        "\\usepackage{mathtools}",
        "\\setcounter{secnumdepth}{0}",
        "",
        "\\begin{document}",
        "",
        "Plain \\emph{words}.",
        "",
        "\\end{document}",
        "",
      ].join("\n"),
    );
  });

  it("stays a valid document for an empty note", () => {
    expect(noteToLatex("")).toContain("\\begin{document}\n\n\\end{document}\n");
    expect(noteToLatex("---\ntitle: Only a title\n---\n")).toContain("\\maketitle");
  });

  it("loads packages only for what the note uses", () => {
    expect(preamble("Text.")).not.toMatch(/hyperref|graphicx|ulem|mhchem/);
    expect(preamble("[site](https://example.com)")).toContain("\\usepackage{hyperref}");
    expect(preamble("$\\ce{H2O}$")).toContain("\\usepackage[version=4]{mhchem}");
    expect(preamble("$\\cancel{x}$ and $\\braket{a|b}$ and $\\color{red} x$")).toMatch(
      /\\usepackage\{cancel\}\n\\usepackage\{braket\}\n\\usepackage\{xcolor\}/,
    );
    expect(preamble("~~old~~")).toContain(
      "\\IfFileExists{ulem.sty}{\\usepackage[normalem]{ulem}}{\\providecommand{\\sout}[1]{#1}}",
    );
    expect(preamble("![chart](assets/chart.png)")).not.toContain("graphicx");
  });
});

describe("frontmatter", () => {
  it("turns title, author, and date into the title block", () => {
    const latex = noteToLatex(
      [
        "---",
        'title: "Synthetic note: part 1"',
        "author: Ada Example",
        "date: 2026-01-02",
        "tags: [draft, sample]",
        "---",
        "# Start",
        "",
        "Text.",
      ].join("\n"),
    );
    expect(latex).toContain("\\title{Synthetic note: part 1}");
    expect(latex).toContain("\\author{Ada Example}");
    expect(latex).toContain("\\date{2026-01-02}");
    expect(latex).toContain("\\begin{document}\n\n\\maketitle\n\n\\section{Start}\n\nText.");
    expect(latex).not.toContain("tags");
  });

  it("reads several authors as an inline or a block list", () => {
    expect(noteToLatex("---\ntitle: T\nauthor: [Ada Example, 'Bo Sample']\n---\n")).toContain(
      "\\author{Ada Example \\and Bo Sample}",
    );
    expect(
      noteToLatex("---\ntitle: T\nauthors:\n  - Ada Example\n  - name: Bo Sample\n---\n"),
    ).toContain("\\author{Ada Example \\and Bo Sample}");
  });

  it("leaves the date empty instead of printing today", () => {
    expect(noteToLatex("---\ntitle: T\n---\nText.")).toContain("\\date{}");
  });

  it("escapes the values and keeps math in the title", () => {
    const latex = noteToLatex("---\ntitle: Cost & $x^2$\nauthor: R&D_1\n---\n");
    expect(latex).toContain("\\title{Cost \\& \\(x^2\\)}");
    expect(latex).toContain("\\author{R\\&D\\_1}");
  });

  it("does not print a title block without a title", () => {
    const latex = noteToLatex("---\nauthor: Ada Example\ndate: 2026-01-02\n---\nText.");
    expect(latex).not.toMatch(/\\maketitle|\\author|\\date/);
    expect(body("---\nauthor: Ada Example\n---\nText.")).toBe("Text.");
  });

  it("keeps a note that only looks like frontmatter", () => {
    expect(body("---\nnot closed\n\nText.")).toContain("not closed");
    expect(body("---\n: [broken\n---\nText.")).toBe("Text.");
  });

  it("uses a single first heading as the title", () => {
    const latex = noteToLatex("# Field notes\n\n## Day one\n\n### Morning\n\nText.");
    expect(latex).toContain("\\title{Field notes}");
    expect(latex).toContain("\\maketitle\n\n\\section{Day one}\n\n\\subsection{Morning}");
  });

  it("keeps first-level headings as sections when there are several", () => {
    expect(body("# One\n\n# Two")).toBe("\\section{One}\n\n\\section{Two}");
  });
});

describe("blocks", () => {
  it("maps heading levels", () => {
    expect(body("# A\n# B\n## C\n### D\n#### E\n##### F\n###### G\n")).toBe(
      [
        "\\section{A}",
        "\\section{B}",
        "\\subsection{C}",
        "\\subsubsection{D}",
        "\\paragraph{E}",
        "\\subparagraph{F}",
        "\\subparagraph{G}",
      ].join("\n\n"),
    );
  });

  it("reads closing hashes and underlined headings", () => {
    expect(body("## Closed ##\n\nUnder\n-----\n\nOver\n====\n\n#not a heading")).toBe(
      "\\subsection{Closed}\n\n\\subsection{Under}\n\n\\section{Over}\n\n\\#not a heading",
    );
  });

  it("joins the lines of a paragraph and keeps forced line breaks", () => {
    expect(body("one\ntwo  \nthree\\\nfour  ")).toBe("one\ntwo\\newline\nthree\\newline\nfour");
  });

  it("nests unordered, ordered, and task lists", () => {
    expect(
      body(
        [
          "- first",
          "  1. inner one",
          "  2. inner two",
          "- second",
          "",
          "  More text.",
          "- [ ] open",
          "- [x] done",
        ].join("\n"),
      ),
    ).toBe(
      [
        "\\begin{itemize}",
        "\\item first",
        "",
        "\\begin{enumerate}",
        "\\item inner one",
        "\\item inner two",
        "\\end{enumerate}",
        "\\item second",
        "",
        "More text.",
        "\\item[$\\square$] open",
        "\\item[$\\boxtimes$] done",
        "\\end{itemize}",
      ].join("\n"),
    );
  });

  it("keeps the first number of an ordered list", () => {
    expect(body("3. three\n4. four")).toBe(
      "\\begin{enumerate}\n\\setcounter{enumi}{2}\n\\item three\n\\item four\n\\end{enumerate}",
    );
  });

  it("does not start a list in the middle of a sentence", () => {
    expect(body("The year was\n2019. It rained.")).toBe("The year was\n2019. It rained.");
  });

  it("stops nesting where LaTeX would stop", () => {
    const deep = Array.from({ length: 8 }, (_, level) => `${"  ".repeat(level)}- level ${level}`);
    const latex = body(deep.join("\n"));
    expect(latex.match(/\\begin\{itemize\}/g)).toHaveLength(4);
    expect(latex).toContain("\\textbullet{} level 7");
  });

  it("writes block quotes and labels callouts", () => {
    expect(body("> quoted *text*\n> second line\n\n> [!WARNING]\n> Careful.")).toBe(
      [
        "\\begin{quote}",
        "quoted \\emph{text}",
        "second line",
        "\\end{quote}",
        "",
        "\\begin{quote}",
        "\\textbf{Warning}",
        "",
        "Careful.",
        "\\end{quote}",
      ].join("\n"),
    );
    expect(body(">![info] Short form")).toContain("\\textbf{Info}\n\nShort form");
  });

  it("keeps code as it is", () => {
    expect(body("```python\nprint(100 % 7)  # {x}_y & $z$\n```")).toBe(
      "\\begin{verbatim}\nprint(100 % 7)  # {x}_y & $z$\n\\end{verbatim}",
    );
    expect(body("    indented $x$\n    code")).toBe(
      "\\begin{verbatim}\nindented $x$\ncode\n\\end{verbatim}",
    );
  });

  it("ends a code block only where the note ends it", () => {
    const latex = noteToLatex("```latex\n\\end{verbatim}\n```");
    expect(latex).toContain("\\usepackage{verbatim}\n\\newenvironment{notecode}{\\verbatim}{\\endverbatim}");
    expect(latex).toContain("\\begin{notecode}\n\\end{verbatim}\n\\end{notecode}");
  });

  it("keeps an unclosed code block to the end of the note", () => {
    expect(body("```\nopen\n$x$")).toBe("\\begin{verbatim}\nopen\n$x$\n\\end{verbatim}");
  });

  it("draws horizontal rules", () => {
    expect(body("a\n\n---\n\nb\n\n* * *")).toBe(
      [
        "a",
        "\\begin{center}\\rule{0.5\\linewidth}{0.5pt}\\end{center}",
        "b",
        "\\begin{center}\\rule{0.5\\linewidth}{0.5pt}\\end{center}",
      ].join("\n\n"),
    );
  });

  it("writes tables with their alignment", () => {
    expect(
      body("| Name | Value | Unit |\n| :-- | :-: | --: |\n| Speed | $v$ | m/s |\n| A\\|B | *x* |"),
    ).toBe(
      [
        "\\begin{center}",
        "\\begin{tabular}{lcr}",
        "\\hline",
        "Name & Value & Unit \\\\",
        "\\hline",
        "Speed & \\(v\\) & m/s \\\\",
        "A\\textbar{}B & \\emph{x} &  \\\\",
        "\\hline",
        "\\end{tabular}",
        "\\end{center}",
      ].join("\n"),
    );
  });

  it("shows HTML as text and keeps comments as comments", () => {
    expect(body("<div class=\"box\">\n<b>50%</b>\n</div>\n\n<!-- toc -->\n\nText <br> here.")).toBe(
      [
        "\\begin{verbatim}",
        "<div class=\"box\">",
        "<b>50%</b>",
        "</div>",
        "\\end{verbatim}",
        "",
        "% toc",
        "",
        "Text \\textless{}br\\textgreater{} here.",
      ].join("\n"),
    );
  });
});

describe("text", () => {
  it("escapes every LaTeX special character", () => {
    expect(body("50% of #1 & a_b {x} ~ ^ \\ < > | [y] `")).toBe(
      "50\\% of \\#1 \\& a\\_b \\{x\\} \\textasciitilde{} \\textasciicircum{} \\textbackslash{} \\textless{} \\textgreater{} \\textbar{} {[}y{]} \\textasciigrave{}",
    );
  });

  it("keeps dollar signs that are not math as text", () => {
    expect(body("costs $5 and $10 today, or US$5")).toBe("costs \\$5 and \\$10 today, or US\\$5");
    expect(body("\\$x\\$ and \\*not emphasis\\*")).toBe("\\$x\\$ and *not emphasis*");
  });

  it("keeps hyphens apart and drops control characters", () => {
    expect(body("a -- b --- c\u0007\u0000")).toBe("a -\\/- b -\\/-\\/- c");
  });

  it("writes emphasis, strong, and struck text", () => {
    expect(body("*a* _b_ **c** __d__ ***e*** ~~f~~ snake_case_name 2*3*4")).toBe(
      "\\emph{a} \\emph{b} \\textbf{c} \\textbf{d} \\emph{\\textbf{e}} \\sout{f} snake\\_case\\_name 2\\emph{3}4",
    );
    expect(body("**bold with *nested* text**")).toBe("\\textbf{bold with \\emph{nested} text}");
    expect(body("a * not closed and ** neither")).toBe("a * not closed and ** neither");
  });

  it("escapes inline code", () => {
    expect(body("Run `rm -rf $HOME/{a,b}_c` and ``a ` b``.")).toBe(
      "Run \\texttt{rm -rf \\$HOME/\\{a,b\\}\\_c} and \\texttt{a \\textasciigrave{} b}.",
    );
  });

  it("links web addresses and keeps other links as text", () => {
    expect(body("[the *site*](https://example.com/a_b?x=1&y=2#top \"Title\")")).toBe(
      "\\href{https://example.com/a_b?x=1\\&y=2\\#top}{the \\emph{site}}",
    );
    expect(body("<https://example.com/100%25> and https://example.org/path.")).toBe(
      "\\url{https://example.com/100\\%25} and \\url{https://example.org/path}.",
    );
    expect(body("[other note](folder/Other%20note.md) and [top](#start)")).toBe("other note and top");
    expect(body("[spaces](<https://example.com/a b>)")).toBe("\\href{https://example.com/a\\%20b}{spaces}");
  });

  it("resolves reference links and hides their definitions", () => {
    expect(body("See [the docs][docs] and [docs].\n\n[docs]: https://example.com/docs")).toBe(
      "See \\href{https://example.com/docs}{the docs} and \\href{https://example.com/docs}{docs}.",
    );
  });

  it("names images instead of including files that are not there", () => {
    expect(body("![A chart](assets/chart_1.png)")).toBe("{[}Image: A chart{]}");
    expect(body("![](assets/chart_1.png)")).toBe("{[}Image: assets/chart\\_1.png{]}");
  });

  it("reads character references", () => {
    expect(body("a &amp; b &lt; c &#35; d &nbsp;e &unknown;")).toBe(
      "a \\& b \\textless{} c \\# d ~e \\&unknown;",
    );
  });
});

describe("math", () => {
  it("never escapes inside a formula", () => {
    expect(body("Euler: $e^{i\\pi} + 1 = 0$ and 100%, $a_1 & b \\% c$.")).toBe(
      "Euler: \\(e^{i\\pi} + 1 = 0\\) and 100\\%, \\(a_1 & b \\% c\\).",
    );
  });

  it("sets a formula that stands alone as display math", () => {
    expect(body("Before.\n\n$$\n\\int_0^1 x\\,dx = \\frac{1}{2}\n$$\n\nAfter $$x$$ inline.")).toBe(
      "Before.\n\n\\[\n\\int_0^1 x\\,dx = \\frac{1}{2}\n\\]\n\nAfter \\(x\\) inline.",
    );
    expect(body("- $$a + b$$")).toBe("\\begin{itemize}\n\\item \\[\na + b\n\\]\n\\end{itemize}");
  });

  it("sets a fenced math block as display math", () => {
    expect(body("```math\nE = mc^2\n\n% a comment\n```")).toBe("\\[\nE = mc^2\n% a comment\n\\]");
  });

  it("keeps an equation environment as it is", () => {
    const align = "\\begin{align}\na &= b \\\\\nc &= d\n\\end{align}";
    expect(body(`\`\`\`math\n${align}\n\`\`\``)).toBe(align);
    expect(body(`$$\n${align}\n$$`)).toBe(align);
    expect(body("$$\\begin{equation*}x\\end{equation*}$$")).toBe("\\begin{equation*}x\\end{equation*}");
  });

  it("wraps environments that need math around them", () => {
    expect(body("$$\\begin{aligned}a &= b\\end{aligned}$$")).toBe(
      "\\[\n\\begin{aligned}a &= b\\end{aligned}\n\\]",
    );
    expect(body("$$\\begin{align}a\\end{align} + \\begin{align}b\\end{align}$$")).toMatch(/^\\\[/);
  });

  it("reads the form with backticks", () => {
    expect(body("a $`x_1`$5 and $``a`b``$ and -$`y`$")).toBe(
      "a \\(x_1\\)5 and \\(a`b\\) and -\\(y\\)",
    );
  });

  it("closes a formula that ends in a comment on its own line", () => {
    expect(body("$x % note$ after")).toBe("\\(x % note\n\\) after");
  });

  it.each([
    ["a $x$ b", "a \\(x\\) b"],
    ["($x$)", "(\\(x\\))"],
    ["$x$, $y$.", "\\(x\\), \\(y\\)."],
    ["$x$-y", "\\(x\\)-y"],
    ["$x $", "\\(x\\)"],
    ["$2$", "\\(2\\)"],
    ["**$x$** and **a**$y$", "\\textbf{\\(x\\)} and \\textbf{a}\\(y\\)"],
    ["$a_1$ and $b_1$", "\\(a_1\\) and \\(b_1\\)"],
    ["a $$x$$ b", "a \\(x\\) b"],
    ["$$a$b$$", "\\[\na$b\n\\]"],
    ["$x$$y$", "\\(x\\)\\$y\\$"],
    ["$a*b$ c*d$ and $\\{x\\}$ and $a < b$", "\\(a*b\\) c*d\\$ and \\(\\{x\\}\\) and \\(a < b\\)"],
  ])("finds the formula in %s as Denote does", (markdown, latex) => {
    expect(body(markdown)).toBe(latex);
  });

  it.each([
    "$x$5",
    "5$x$",
    "a$x$b",
    "$ x$",
    "-$x$",
    '"$x$"',
    "x=$y$",
    "\u00e9$x$\u00e9",
    "$x$_a",
    "$a\nb$",
    "a$`x`$b",
    "a$$x$$b",
    "$$x$$5",
    "$$$$",
    "$$ $$",
    "$$x$",
    "[$x$](https://example.com)",
  ])("leaves %s without a formula as Denote does", (markdown) => {
    expect(body(markdown)).not.toMatch(/\\\(|\\\[/);
  });

  it("gives code the first claim on backticks", () => {
    expect(body("`$x$` and $a `b` c$")).toBe("\\texttt{\\$x\\$} and \\$a \\texttt{b} c\\$");
  });
});

describe("robustness", () => {
  it.each([
    "*",
    "**",
    "[",
    "[]()",
    "![",
    "$",
    "$$",
    "`",
    "```",
    "> ",
    "- ",
    "1.",
    "|",
    "| a |\n| - |",
    "<",
    "<!--",
    "\\",
    "---",
    "---\n---",
    "&#99999999;",
    "\ufeff# Title",
    "a\r\nb\rc",
    "\t- tab\n\t\tcode",
    "[a](<b",
    "[a][",
    "~~",
    "_ _ _ _",
  ])("does not fail on %j", (markdown) => {
    const latex = noteToLatex(markdown);
    expect(latex).toMatch(/^\\documentclass\{article\}/);
    expect(latex).toMatch(/\\end\{document\}\n$/);
  });

  it("stays within the call stack for absurd nesting", () => {
    expect(noteToLatex(`${">".repeat(20_000)} deep`)).toContain("deep");
    expect(noteToLatex(`${"- ".repeat(20_000)}deep`)).toContain("deep");
    expect(noteToLatex(`${"[".repeat(5_000)}deep${"](https://example.com)".repeat(5_000)}`)).toContain("deep");
  });

  it("handles a large note in reasonable time", () => {
    const note = Array.from({ length: 4000 }, (_, line) => `Line ${line} with $x_${line}$ and *text*.`);
    const started = Date.now();
    expect(noteToLatex(note.join("\n\n")).length).toBeGreaterThan(100_000);
    expect(Date.now() - started).toBeLessThan(5_000);
  });
});
