# Math

## Purpose

Show TeX math in Markdown notes as formulas. The source in the note never
changes.

Take a note to LaTeX: copy it as a complete LaTeX document, copy only its
formulas, or send it to your own
[LaTeX Editor](https://github.com/mbianchidev/latex-editor).

## Enablement and permissions

This plugin requires Denote 1.1.8 or newer and is disabled by default. Enabling
it asks for these permissions, named as Denote shows them:

- **Render bounded diagrams in an isolated local sandbox** draws the formulas.
- **Register commands** adds the three LaTeX commands to the command palette.
- **Observe note lifecycle events** tells the plugin which note you opened or
  edited last, so that a command knows the current note. Events carry the path
  only, never the text.
- **Read vault content** reads the current note while one of the commands runs.
  The plugin never writes to the vault.
- **Write to the clipboard after an explicit action** is for the two copy
  commands.
- **Add status bar items** shows the result of a command in the status bar.
- **Connect to declared network hosts**, limited to `*.ts.net`, is for the
  command that sends a note to LaTeX Editor. It connects only to the address in
  the settings, over HTTPS, and only when you run that command. With the address
  empty, the plugin makes no connection.

The renderer still has no network or file access. Denote downloads and verifies
the package after you approve it, runs the renderer in a sandbox that sees only
the TeX of one formula, and checks every formula again before it shows it. The
permissions above belong to the commands, which run outside the renderer.

Version 0.1.0 asked only for the renderer, so updating from it asks you to
approve the other permissions.

## Usage

### Formulas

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

### LaTeX commands

Open or edit a Markdown note, then run one of these from the command palette:

- **Math: copy the current note as a LaTeX document** puts a complete document
  on the clipboard. Paste it into a `.tex` file and compile it.
- **Math: copy the formulas of the current note as LaTeX** copies each formula
  in reading order, with a blank line between them.
- **Math: send the current note to LaTeX Editor** stores the same document in
  your LaTeX Editor, see below.

The commands act on the open Markdown note that you opened or edited last,
because Denote does not tell plugins which tab has the focus. They read the
saved note. Denote saves about a second after you stop typing. The status bar
shows the result until you edit, open, or close a note.

The document is an `article` that compiles on its own:

- `title`, `author`, and `date` from YAML frontmatter become the title block.
  Without a `title`, a single first-level heading at the top of the note is the
  title, and the other headings move up one level. Without any title there is no
  title block.
- Headings become sections without numbers. Remove
  `\setcounter{secnumdepth}{0}` to number them.
- Emphasis, strong and struck text, inline code, lists with nesting and tasks,
  block quotes, callouts, tables, horizontal rules, and forced line breaks
  become their LaTeX forms. Code blocks become `verbatim`.
- A formula in a line becomes `\(...\)`. A formula on its own, or a `math` code
  block, becomes `\[...\]`. An equation environment such as `align`, `equation`,
  `gather`, or `multline` stays as you wrote it, without `\[...\]` around it.
  Formulas are found by the same rules that draw them, so `$5 and $10` is text
  in the document too.
- Characters that LaTeX reads as commands, such as `%`, `&`, `_`, `#`, and `\`,
  are escaped in text and never inside formulas or code blocks.
- Links to web addresses use `hyperref`. Links to other notes keep their text.
- The preamble loads `amsmath`, `amssymb`, and `mathtools`, and other packages
  only when the note needs them: `hyperref` for links, `mhchem`, `cancel`,
  `braket`, `xcolor`, and `cases` for formulas that use them, and `ulem` for
  struck text when it is installed.

Some things stay readable text instead of stopping the compiler: an image is
named but not included, because its file is not part of the document. HTML is
shown as written. Footnotes are shown as written. HTML comments become LaTeX
comments.

### LaTeX Editor

LaTeX Editor is an app that you host yourself. It answers over plain HTTP, which
Denote plugins cannot reach, so put it behind
[Tailscale Serve](https://tailscale.com/kb/1312/serve) on the computer that runs
it. For a LaTeX Editor on port 8080 and a free HTTPS port 8443:

```bash
tailscale serve --bg --https=8443 8080
```

Then enter `https://<device>.<tailnet>.ts.net:8443` as **LaTeX Editor address**
in the settings of this plugin. Denote must run on a device of the same tailnet.

The first time you send a note, the command creates a project named after the
note file, with the document as `main.tex`. Sending the note again updates
`main.tex` and keeps the other files of the project. Open the project in LaTeX
Editor to compile it. If the project is already open in a browser tab, reload
the tab: it holds its own copy and would save that back.

The command checks that LaTeX Editor answers at the address before it sends
anything. It never replaces work that is not its own: when a project with that
name was not sent by Denote, belongs to another note, or has a `main.tex` that
was edited in LaTeX Editor, the command stops and says so. LaTeX Editor keeps no
history, so rename or delete that project there to send the note again.

LaTeX Editor has no sign-in. Everyone who can open its address can read the
notes you send.

## Settings

**LaTeX Editor address** is empty by default, which keeps sending off. It must
start with `https://` and name a host that ends in `.ts.net`, such as
`https://<device>.<tailnet>.ts.net`. A port and a path are allowed. Any other
address is refused with an explanation when you run the command.

Formulas use the color and the size of the text around them.

## Disable behavior

Disabling, removing, or updating the plugin shows the source of each formula
again and removes the commands and the status bar text. Denote deletes the
package code and the drawn formulas. Notes stay the same, and so do projects
that you sent to LaTeX Editor. The plugin stores nothing besides its setting,
which stays until you choose **Delete saved data** for the plugin.

## Troubleshooting

A formula that cannot be read shows its source and the reason, such as an unknown
command or a missing brace. Commands that add links, styles, HTML, or images, or
that load more code, are not available.

A formula can have up to 32 KiB, 1,000 lines, 4 KiB in one line, and 10,000
drawn parts. Denote stops a formula that takes longer than five seconds.

Letters that the math font does not have, such as Chinese characters in `\text`,
use a system font.

- **"Open or edit a Markdown note first".** The plugin learns a note when you
  open or edit it. It starts again, and knows no note, after you enable it, save
  its settings, or restart Denote. Type in the note or open it again, then run
  the command again.
- **The LaTeX is from another note, or misses the last words.** The commands use
  the note that you opened or edited last, as it was last saved. Type in the
  note you mean, wait a second, and run the command again.
- **The document does not compile.** MathJax accepts some input that LaTeX does
  not, such as `_` inside `\text{...}`, or a command from a package that your
  TeX installation does not have. The error of the compiler names the line. A
  note with emoji or letters outside Latin script needs XeLaTeX or LuaLaTeX and
  a font that has them. pdfLaTeX stops at such a character.
- **"can only connect over HTTPS" or "end in .ts.net".** Denote lets this plugin
  reach only HTTPS hosts under `ts.net`. An address such as
  `http://localhost:8080` cannot work. Use the Tailscale Serve address.
- **"could not be reached".** Check that LaTeX Editor and Tailscale Serve are
  running, and that this computer is connected to the tailnet.
- **"does not answer as LaTeX Editor".** Another app is served at the address,
  or the address has a wrong port or path. Nothing was sent.
- **"was changed in LaTeX Editor" or "that Denote did not send".** The command
  will not replace that `main.tex`. Rename or delete the project in LaTeX
  Editor, or rename the note, then send again.
- **The copy commands say the LaTeX is more than 1 MiB.** That is the most
  Denote lets a plugin copy or send. Split the note.

## Third-party licenses

The package includes MathJax 4.1.3, its TeX font, and mhchemParser 4.2.1, all
under the Apache License 2.0. The licenses are in `legal/`.
