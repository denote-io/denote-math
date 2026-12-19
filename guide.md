# Math

## Purpose

Show TeX math in Markdown notes as formulas. The source in the note never
changes.

## Enablement and permissions

This plugin requires Denote 1.1.8 or newer and is disabled by default. Enabling
it asks only for **Diagram renderer**. Denote downloads and verifies the package
after you approve it, runs it in a sandbox without network access, and checks
every formula again before it shows it.

## Usage

Write math as on GitHub:

- `$x^2$` inside a line of text
- `` $`x^2`$ `` inside a line, when the formula has characters that Markdown uses
- `$$` before and after a formula that stands on its own
- a fenced code block with the language `math`

As on GitHub, a formula starts after a space or an opening parenthesis, and no
space follows its first dollar sign. No letter or digit follows its last one, so
prices such as `$5 and $10` stay text. The form with backticks has fewer limits:
only a letter cannot stand right before it. Write `\$` for a dollar sign that
must not start a formula.

Select a formula to edit its source. Return finishes a formula in a line,
Command-Return or Ctrl-Enter one that stands on its own. Escape cancels. A
formula that you type as text is drawn when it is complete.

GitHub removes the backslash in `\{` and `\_`. Denote keeps it, as TeX does. Use
`\lbrace` and `\rbrace`, or the form with backticks, for braces that both show.

Formulas use MathJax 4.1.3 with the TeX commands of LaTeX and AMS math. The
packages `boldsymbol`, `braket`, `cancel`, `cases`, `color`, `mathtools`,
`mhchem`, `newcommand`, and `textmacros` are included, so `\begin{aligned}`,
`\ce{H2O}`, and `\newcommand` work. A macro works only in the formula that
defines it. `\tag{1}` puts the number next to the formula. Automatic numbers,
`\label`, and `\ref` across formulas are not available.

## Settings

This plugin has no settings. Formulas use the color and the size of the text
around them.

## Disable behavior

Disabling, removing, or updating the plugin shows the source of each formula
again. Denote deletes the package code and the drawn formulas. Notes stay the
same.

## Troubleshooting

A formula that cannot be read shows its source and the reason, such as an unknown
command or a missing brace. Commands that add links, styles, HTML, or images, or
that load more code, are not available.

A formula can have up to 32 KiB, 1,000 lines, 4 KiB in one line, and 10,000
drawn parts. Denote stops a formula that takes longer than five seconds.

Letters that the math font does not have, such as Chinese characters in `\text`,
use a system font.

## Third-party licenses

The package includes MathJax 4.1.3, its TeX font, and mhchemParser 4.2.1, all
under the Apache License 2.0. The licenses are in `legal/`.
