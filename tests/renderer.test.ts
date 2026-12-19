import { describe, expect, it } from "vitest";
import { isPluginDiagramRenderResult } from "@denote/plugin-sdk";
import { renderDiagram } from "../src/renderer";

const render = async (source: string, theme: "dark" | "light" | "high-contrast" = "dark") => {
  const result = await renderDiagram({ source, theme });
  expect(isPluginDiagramRenderResult(result)).toBe(true);
  return result;
};
const draw = async (source: string, theme?: "dark" | "light" | "high-contrast") => {
  const result = await render(source, theme);
  if (result.status === "error") throw new Error(result.error.message);
  const root = new DOMParser().parseFromString(result.svg, "image/svg+xml").documentElement;
  expect(root.localName).toBe("svg");
  return root;
};
const fail = async (source: string) => {
  const result = await render(source);
  if (result.status === "success") throw new Error("Expected an error.");
  return result.error;
};
const size = (root: Element) => root.getAttribute("viewBox")!.split(" ").map(Number);

describe("formulas", () => {
  it.each([
    "x^2 + y_1",
    "\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}",
    "\\sum_{n=1}^{\\infty} \\frac{1}{n^2} = \\frac{\\pi^2}{6}",
    "\\int_0^1 x \\, dx \\quad \\lim_{x \\to 0} f(x)",
    "\\left( \\begin{bmatrix} 1 & 2 \\\\ 3 & 4 \\end{bmatrix} \\right)",
    "\\begin{aligned} a &= b \\\\ c &= d \\end{aligned}",
    "\\begin{align} a &= b \\tag{1} \\\\ c &= d \\notag \\end{align}",
    "f(x) = \\begin{cases} 1 & x > 0 \\\\ 0 & \\text{otherwise} \\end{cases}",
    "\\begin{array}{|c|c|} \\hline a & b \\\\ \\hline \\end{array}",
    "\\mathbb{R} \\mathcal{L} \\mathfrak{g} \\mathbf{x} \\mathrm{d} \\mathsf{s} \\mathtt{t} \\mathscr{F}",
    "\\overbrace{a + b}^{n} \\underbrace{c}_{m} \\widehat{xyz} \\vec{v} \\overline{AB}",
    "\\cancel{x} \\boxed{y} \\boldsymbol{\\alpha} \\bra{\\psi} \\xrightarrow{f} \\coloneqq",
    "\\ce{2H2 + O2 -> 2H2O}",
    "\\text{Über 100 € und } x",
    "\\newcommand{\\half}[1]{\\frac{#1}{2}} \\half{x}",
    "a \\\\ b",
    "\\textstyle \\sum_{i} x_i",
    "a < b > c \\& \\% \\$ \\#",
  ])("draws %s", async (source) => {
    const root = await draw(source);
    expect(root.querySelector("path, text")).not.toBeNull();
    const [, y, width, height] = size(root);
    expect(width).toBeGreaterThan(0);
    // The baseline is at zero, so that a formula can stand in a line of text.
    expect(y).toBeLessThanOrEqual(0);
    expect(height).toBeGreaterThan(0);
  });

  it("follows the theme, and keeps a color from the formula", async () => {
    const dark = await draw("x");
    const light = await draw("x", "light");
    expect(dark.getAttribute("color")).not.toBe(light.getAttribute("color"));
    expect((await draw("x", "high-contrast")).getAttribute("color")).toBe("CanvasText");
    expect(dark.querySelector("g")!.getAttribute("fill")).toBe("currentColor");
    expect((await draw("\\color{red}{x}")).querySelector("[fill=red]")).not.toBeNull();
  });

  it("puts a number next to the formula", async () => {
    expect(size(await draw("x \\tag{1}"))[2]).toBeGreaterThan(size(await draw("x"))[2] + 2000);
  });

  it("draws the same formula the same way every time", async () => {
    expect(await render("\\sqrt{x}")).toEqual(await render("\\sqrt{x}"));
  });

  it("forgets the macros of the formula before", async () => {
    await draw("\\newcommand{\\mine}{x} \\mine");
    await draw("\\def\\frac{y} \\frac");
    expect((await fail("\\mine")).message).toContain("\\mine");
    expect(size(await draw("\\frac{a}{b}"))[3]).toBeGreaterThan(1500);
  });
});

describe("safety", () => {
  it.each([
    "\\href{javascript:alert(1)}{x}",
    "\\class{a}{x}",
    "\\cssId{a}{x}",
    "\\style{background: url(https://example.test)}{x}",
    "\\require{html} x",
    "\\toggle{a}{b}\\endtoggle",
    "\\setOptions{packages: []} x",
    "\\data{a=b}{x}",
    "\\includegraphics{https://example.test/a.png}",
  ])("rejects %s", async (source) => {
    expect((await fail(source)).code).toBe("PARSE_ERROR");
  });

  it.each(["\\color{url(https://example.test)}{x}", "\\color{red;x}{x}", "\\color{javascript:x}{x}"])("rejects the color in %s", async (source) => {
    expect((await fail(source)).code).toMatch(/UNSAFE_SOURCE|PARSE_ERROR/);
  });

  it("returns only drawing elements and attributes", async () => {
    const root = await draw("\\text{<script>alert(1)</script> \"onload=\" javascript: é} \\fbox{x}");
    for (const element of [root, ...root.querySelectorAll("*")]) {
      expect(["svg", "g", "path", "rect", "line", "text", "polygon", "ellipse"]).toContain(element.localName);
      expect([...element.attributes].filter(({ name }) => /^(?:on|data-|aria-|style|href|class|id)/.test(name))).toEqual([]);
    }
  });

  it("stops macros that never end", async () => {
    expect((await fail("\\def\\a{\\a\\a} \\a")).code).toBe("PARSE_ERROR");
    expect((await fail("\\def\\a{x\\a} \\a")).code).toBe("PARSE_ERROR");
  });

  it("limits the source", async () => {
    expect((await fail("x".repeat(5000))).code).toBe("SOURCE_LIMIT");
    expect((await fail("x\n".repeat(1001))).code).toBe("SOURCE_LIMIT");
    expect((await fail("x ".repeat(2000) + "\n" + "y ".repeat(2000) + "\n" + "z ".repeat(2000))).code).toBe("UNSAFE_SOURCE");
  });
});

describe("errors", () => {
  it("names an unknown command and where it is", async () => {
    expect(await fail("a\nb + \\foo{x}")).toEqual({
      code: "PARSE_ERROR", message: "The command \\foo is not known.", line: 2, column: 5,
    });
  });

  it.each(["\\frac{a", "x^1^2", "\\begin{aligned} x", "\\left( x", "}"])("explains %s", async (source) => {
    const error = await fail(source);
    expect(error.code).toBe("PARSE_ERROR");
    expect(error.message).toMatch(/^[^\n]+[^.]\.$/);
  });

  it.each(["", " \n ", "{}", "\\quad"])("has nothing to draw for %j", async (source) => {
    await fail(source);
  });
});

it("draws every kind of formula inside a line", async () => {
  for (const source of ["\\sum_{i} x_i", "\\begin{align} a &= b \\\\ c &= d \\end{align}", "\\newcommand{\\a}{x} \\a"]) {
    await draw(`\\textstyle ${source}`);
  }
  const sum = "\\sum_{i=1}^n x_i";
  expect(size(await draw(`\\textstyle ${sum}`))[3]).toBeLessThan(size(await draw(sum))[3]);
  const long = Array.from({ length: 200 }, () => "a").join(" + ");
  expect(size(await draw(`\\textstyle ${long}`))[2]).toBeGreaterThan(200_000);
});
