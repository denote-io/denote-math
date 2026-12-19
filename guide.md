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

A dollar sign is an ordinary character when a space follows it, when a space
stands before the closing sign, or when a digit follows the closing sign. Prices
such as `$5 and $10` stay text. Write `\$` for a dollar sign in any other place.

Select a formula to edit its source.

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
