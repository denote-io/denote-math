import { describe, expect, it } from "vitest";
import { noteFormulas } from "../src/latex/document";

describe("formulas", () => {
  it("lists the formulas of a note in order, ready for LaTeX", () => {
    const note = [
      "---",
      "title: Synthetic $t$",
      "---",
      "# Heading with $h$",
      "",
      "Text with $a_1$ and **$b$**, but not $5 or `$c$`.",
      "",
      "$$",
      "d = e",
      "$$",
      "",
      "- item $f$",
      "  > quote $`g`$",
      "",
      "| Cell |",
      "| --- |",
      "| $\\|i\\|$ |",
      "",
      "```math",
      "\\begin{align}",
      "j &= k",
      "\\end{align}",
      "```",
      "",
      "```",
      "$not math$",
      "```",
    ].join("\n");
    expect(noteFormulas(note)).toEqual([
      "\\(h\\)",
      "\\(a_1\\)",
      "\\(b\\)",
      "\\[\nd = e\n\\]",
      "\\(f\\)",
      "\\(g\\)",
      "\\(|i|\\)",
      "\\begin{align}\nj &= k\n\\end{align}",
    ]);
  });

  it("returns nothing for a note without math", () => {
    expect(noteFormulas("Costs $5 and $10.")).toEqual([]);
  });
});
