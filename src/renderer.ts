import {
  MAX_PLUGIN_DIAGRAM_ERROR_MESSAGE,
  MAX_PLUGIN_DIAGRAM_LINE_BYTES,
  MAX_PLUGIN_DIAGRAM_SOURCE_BYTES,
  MAX_PLUGIN_DIAGRAM_SOURCE_LINES,
  MAX_PLUGIN_DIAGRAM_SVG_BYTES,
  type PluginDiagramRenderError,
  type PluginDiagramRendererModule,
  type PluginDiagramTheme,
} from "@denote/plugin-sdk";
import { liteAdaptor } from "@mathjax/src/js/adaptors/liteAdaptor.js";
import type { LiteElement } from "@mathjax/src/js/adaptors/lite/Element.js";
import { RegisterHTMLHandler } from "@mathjax/src/js/handlers/html.js";
import { TeX } from "@mathjax/src/js/input/tex.js";
import TexError from "@mathjax/src/js/input/tex/TexError.js";
import { mathjax } from "@mathjax/src/js/mathjax.js";
import { SVG } from "@mathjax/src/js/output/svg.js";
import "@mathjax/src/js/input/tex/ams/AmsConfiguration.js";
import "@mathjax/src/js/input/tex/base/BaseConfiguration.js";
import "@mathjax/src/js/input/tex/boldsymbol/BoldsymbolConfiguration.js";
import "@mathjax/src/js/input/tex/braket/BraketConfiguration.js";
import "@mathjax/src/js/input/tex/cancel/CancelConfiguration.js";
import "@mathjax/src/js/input/tex/cases/CasesConfiguration.js";
import "@mathjax/src/js/input/tex/color/ColorConfiguration.js";
import "@mathjax/src/js/input/tex/configmacros/ConfigMacrosConfiguration.js";
import "@mathjax/src/js/input/tex/mathtools/MathtoolsConfiguration.js";
import "@mathjax/src/js/input/tex/mhchem/MhchemConfiguration.js";
import "@mathjax/src/js/input/tex/newcommand/NewcommandConfiguration.js";
import "@mathjax/src/js/input/tex/textmacros/TextMacrosConfiguration.js";

// Without html, action, require, autoload and setoptions: TeX cannot add links,
// styles or ids, load code, or change how it is read.
const PACKAGES = [
  "base", "ams", "boldsymbol", "braket", "cancel", "cases", "color",
  "configmacros", "mathtools", "mhchem", "newcommand", "textmacros",
];

/** Numbers stand next to the formula, so that its size does not depend on the page. */
const MACROS = {
  tag: ["\\qquad\\text{(#1)}", 1],
  notag: "",
  nonumber: "",
};

const MAX_ELEMENTS = 10_000;

const COLORS: Record<PluginDiagramTheme, string> = {
  dark: "#e8e5de",
  light: "#252722",
  "high-contrast": "CanvasText",
};

const ATTRIBUTES = new Set([
  "d", "fill", "font-family", "font-size", "font-weight", "height", "points",
  "preserveAspectRatio", "rx", "ry", "stroke", "stroke-dasharray",
  "stroke-linecap", "stroke-width", "transform", "viewBox", "width", "x", "x1",
  "x2", "y", "y1", "y2",
]);
const COLOR = /^(?:[a-z]+|#[\da-f]{3,8}|rgba?\([\d\s.,%/]+\))$/i;

const encoder = new TextEncoder();
const byteLength = (text: string) => encoder.encode(text).byteLength;

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);

class UnsafeSource extends Error {}
class EmptyFormula extends Error {}

export const renderDiagram: PluginDiagramRendererModule["renderDiagram"] =
  async ({ source, theme }) => {
    const lines = source.split(/\r\n?|\n/);
    if (
      byteLength(source) > MAX_PLUGIN_DIAGRAM_SOURCE_BYTES ||
      lines.length > MAX_PLUGIN_DIAGRAM_SOURCE_LINES ||
      lines.some((line) => byteLength(line) > MAX_PLUGIN_DIAGRAM_LINE_BYTES)
    ) {
      return failure("SOURCE_LIMIT", "The formula exceeds the 32 KiB, 1,000-line, or 4 KiB line limit.");
    }
    if (!source.trim()) return failure("PARSE_ERROR", "The formula is empty.");
    try {
      const svg = typeset(source);
      adaptor.setAttribute(svg, "color", COLORS[theme]);
      const output = adaptor.outerHTML(svg);
      if (byteLength(output) > MAX_PLUGIN_DIAGRAM_SVG_BYTES) {
        return failure("SOURCE_LIMIT", "The formula is too large to show.");
      }
      return { status: "success", svg: output, diagramType: "math", accessibleName: "Math formula" };
    } catch (caught) {
      return { status: "error", error: describe(caught, lines) };
    }
  };

/** Denote starts a formula inside a line with this. As TeX, an `align` after it would be an error. */
const INLINE = /^\\textstyle(?![A-Za-z]) ?/;

/** Every formula gets its own document, so that a macro never leaks into the next one. */
function typeset(source: string): LiteElement {
  const document = mathjax.document("", {
    InputJax: new TeX({
      packages: PACKAGES,
      macros: MACROS,
      formatError: (_: unknown, error: TexError) => { throw error; },
    }),
    OutputJax: new SVG({ fontCache: "none", displayOverflow: "overflow", linebreaks: { inline: false } }),
  });
  const inline = INLINE.test(source);
  const container = document.convert(source.replace(INLINE, ""), { display: !inline }) as LiteElement;
  const svg = adaptor.firstChild(container) as LiteElement;
  if (!svg || adaptor.kind(svg) !== "svg") throw new Error("MathJax returned no formula.");
  clean(svg, { left: MAX_ELEMENTS });
  const [, , width, height] = (adaptor.getAttribute(svg, "viewBox") ?? "").split(" ").map(Number);
  if (!(width > 0 && height > 0) || adaptor.tags(svg, "path").length + adaptor.tags(svg, "text").length === 0) {
    throw new EmptyFormula("The formula has nothing to show.");
  }
  adaptor.setAttribute(svg, "xmlns", "http://www.w3.org/2000/svg");
  return svg;
}

/** Keeps what draws the formula. The rest describes it for scripts and styles. */
function clean(element: LiteElement, budget: { left: number }): void {
  if (--budget.left < 0) throw new UnsafeSource("The formula has too many parts.");
  for (const { name, value } of adaptor.allAttributes(element)) {
    if (!ATTRIBUTES.has(name)) {
      adaptor.removeAttribute(element, name);
    } else if ((name === "fill" || name === "stroke") && !COLOR.test(value)) {
      throw new UnsafeSource(`"${value.slice(0, 40)}" is not a color.`);
    }
  }
  for (const child of adaptor.childNodes(element)) {
    if (adaptor.kind(child) !== "#text") clean(child as LiteElement, budget);
  }
}

function describe(caught: unknown, lines: string[]): PluginDiagramRenderError {
  const text = (caught instanceof Error || caught instanceof TexError ? caught.message : String(caught))
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim()
    .slice(0, MAX_PLUGIN_DIAGRAM_ERROR_MESSAGE) || "The formula could not be read.";
  if (caught instanceof UnsafeSource) return { code: "UNSAFE_SOURCE", message: text };
  if (caught instanceof EmptyFormula) return { code: "PARSE_ERROR", message: text };
  if (!(caught instanceof TexError)) return { code: "RENDER_ERROR", message: text };
  const command = caught.id === "UndefinedControlSequence" ? /\\\S+/.exec(text)?.[0] : undefined;
  const index = command ? lines.findIndex((line) => line.includes(command)) : -1;
  return {
    code: "PARSE_ERROR",
    message: command ? `The command ${command} is not known.` : `${text.replace(/\.$/, "")}.`,
    ...(index >= 0 ? { line: index + 1, column: lines[index].indexOf(command!) + 1 } : {}),
  };
}

function failure(code: PluginDiagramRenderError["code"], message: string) {
  return { status: "error" as const, error: { code, message } };
}
