# Math

Show TeX math in Markdown notes as formulas, in an isolated renderer without
network access. Take a note to LaTeX: copy it as a complete LaTeX document, copy
its formulas, or send it to your own
[LaTeX Editor](https://github.com/mbianchidev/latex-editor).

This is an optional [Denote](https://github.com/denote-io/denote) plugin. Its
user guide is [guide.md](guide.md); Denote shows the same guide in
**Settings → Plugins**.

## Install

Enable **Math** from **Settings → Plugins** in Denote. Denote downloads the
release archive pinned in its built-in catalog, verifies its size and SHA-256
digest, and only then loads the plugin in an isolated worker.

## Development

Use the Node.js version in `.node-version`.

```bash
npm ci
npm run typecheck
npm test
npm run check     # manifest, guide, and import boundaries
npm run package   # build, verify, and write .plugin-artifacts/denote.math-<version>.tgz
```

`npm run dev` rebuilds `.plugin-dev/denote.math.tgz` on every change. Load it
in Denote Development from **Settings → Plugins → Load local plugin archive**.
Disable the local plugin before loading rebuilt bytes with the same ID.

The build uses the [Denote plugin SDK](https://github.com/denote-io/denote-plugin-sdk)
and its `denote-plugin` command. The pinned Vite and Rolldown versions keep
archive bytes stable.

## How it works

`src/index.ts` registers a renderer for the language `math` and the LaTeX
commands. `src/renderer.ts` runs in Denote's diagram sandbox. It turns TeX into
SVG paths with MathJax, and keeps only drawing elements and attributes. Denote
sanitizes the result again.

Denote finds the math in a note and places the formulas. It relies on this
output:

- The baseline of the formula is at `y = 0` of the `viewBox`.
- 1,000 units of the `viewBox` are one `em`.
- The formula uses `currentColor`, and the root has a `color` for the theme. In a
  note, Denote replaces that color with the one of the text.

Denote starts the source of a formula inside a line with `\textstyle`.

`package.json` replaces MathJax's default font with the smaller TeX font through
`overrides`. Keep the version there equal to the one in `dependencies`.

### LaTeX commands

The commands run in the plugin worker, outside the renderer, which keeps its
sandbox without network or file access. They have no dependencies of their own.

- `src/latex/math.ts` finds formulas with the rules of Denote's own reader,
  `src/lib/mathMarkdown.ts` in Denote, so that both agree on what is math. Keep
  the two in step.
- `src/latex/inline.ts` and `src/latex/markdown.ts` read a note into a small
  tree: frontmatter, blocks, and the text inside them.
- `src/latex/document.ts` writes the tree as a LaTeX article and lists the
  formulas. `escapeText` is the one place that escapes text. Formulas and code
  blocks pass through as they are. Whatever LaTeX cannot show without files or
  packages it may not have stays readable text, so a note never stops the
  compiler because of an image or HTML.
- `src/currentNote.ts` follows note events to know the open note that was
  opened or edited last, because commands take no arguments.
- `src/latexEditor.ts` checks the address and uses the project API of LaTeX
  Editor: `GET /health`, `GET` and `POST /api/v1/projects`, `GET` and
  `PUT /api/v1/projects/<id>`. The API needs no sign-in, cookies, or redirects.
  LaTeX Editor replaces all files of a project on update and keeps no history,
  so an update sends the stored files back with a new `main.tex`. The first
  line of that file names the note and fingerprints the rest. The plugin
  replaces only a file that still matches its fingerprint.
- `src/plugin.ts` registers the commands and shows their results in the status
  bar.

The manifest allows the network hosts `*.ts.net` only. A LaTeX Editor behind
Tailscale Serve has such a name and a certificate that Denote accepts.

## Not yet possible

These parts of the LaTeX Editor integration need host capabilities that plugin
API 1 does not have:

- **Reach LaTeX Editor at `http://localhost:8080` or under another domain.**
  `network` allows HTTPS only, to hosts fixed in the manifest. It needs plain
  HTTP to loopback, or hosts that the user approves from a setting.
- **Open the project or its PDF from Denote.** Plugins cannot open a URL or a
  window. It needs a capability to open an external address after a user action.
- **Save the `.tex` file or the compiled PDF in the vault.** `workspace-write`
  only overwrites an existing file, and a network answer must be UTF-8 text. It
  needs a capability to create a file, and binary network answers.
- **Send the images of a note.** `workspace-read` returns text. It needs binary
  file reads. Until then the document names each image instead of including it.
- **Ask before replacing a project that was edited in LaTeX Editor.** Plugins
  cannot show a question. It needs a prompt surface. Until then the command
  refuses and explains.
- **Act on the focused note or on a selection.** Commands take no arguments,
  note events have no focus kind, and a plugin that starts is not told which
  notes are open. The commands use the note that was opened or edited last
  since the plugin started.

## Release

Published versions are immutable. To release a change:

1. Bump `version` in both `plugin.json` and `package.json`.
2. Merge to `main` with CI passing.
3. Run the **Release** workflow. It builds, verifies, and publishes
   `denote.math-<version>.tgz` as the `v<version>` release asset.
4. Update the plugin's entry in Denote's catalog to the new release so the
   application offers it.

## License

[MIT](LICENSE). The bundled MathJax packages use the Apache License 2.0, see
[legal](legal/THIRD_PARTY_NOTICES.md).
