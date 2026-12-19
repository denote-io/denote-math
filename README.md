# Math

Show TeX math in Markdown notes as formulas, in an isolated renderer without
network access.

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

`src/index.ts` registers a renderer for the language `math`. `src/renderer.ts`
runs in Denote's diagram sandbox. It turns TeX into SVG paths with MathJax, and
keeps only drawing elements and attributes. Denote sanitizes the result again.

Denote finds the math in a note and places the formulas. It relies on this
output:

- The baseline of the formula is at `y = 0` of the `viewBox`.
- 1,000 units of the `viewBox` are one `em`.
- The formula uses `currentColor`, and the root has a `color` for the theme. In a
  note, Denote replaces that color with the one of the text.

Denote starts the source of a formula inside a line with `\textstyle`.

`package.json` replaces MathJax's default font with the smaller TeX font through
`overrides`. Keep the version there equal to the one in `dependencies`.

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
