import { describe, expect, it } from "vitest";
import plugin from "../src/index";
import { noteToLatex } from "../src/latex/document";
import { MAIN_FILE, withMarker } from "../src/latexEditor";
import { createFakeHost, type FakeHostOptions } from "./fakeHost";
import { FakeLatexEditor } from "./fakeLatexEditor";

const COPY_DOCUMENT = "denote.math.copy-latex-document";
const COPY_FORMULAS = "denote.math.copy-latex-formulas";
const SEND = "denote.math.send-to-latex-editor";
const STATUS = "denote.math.status";

const NOTE = "# Synthetic\n\nMass and energy: $E = mc^2$.\n\n$$\na^2 + b^2 = c^2\n$$\n";
const FILES = {
  "notes/Synthetic.md": NOTE,
  "notes/Plain.md": "No math, costs $5.\n",
  "data/table.csv": "a,b\n",
};

async function activate(options: FakeHostOptions = {}) {
  const host = createFakeHost({ files: FILES, ...options });
  await plugin.activate(host.context);
  return host;
}

describe("commands", () => {
  it("adds the LaTeX commands to the command palette", async () => {
    const host = await activate();
    expect([...host.commands.values()].map(({ id, title }) => [id, title])).toEqual([
      [COPY_DOCUMENT, "Math: copy the current note as a LaTeX document"],
      [COPY_FORMULAS, "Math: copy the formulas of the current note as LaTeX"],
      [SEND, "Math: send the current note to LaTeX Editor"],
    ]);
    expect(host.status.size).toBe(0);
  });

  it("removes everything it added when Denote disables it", async () => {
    const host = await activate();
    await host.emit({ path: "notes/Synthetic.md", kind: "opened" });
    await host.run(COPY_DOCUMENT);
    await host.dispose();
    expect(host.commands.size).toBe(0);
    expect(host.renderers).toEqual([]);
    expect(host.status.size).toBe(0);
  });

  it("copies the current note as a LaTeX document", async () => {
    const host = await activate();
    await host.emit({ path: "notes/Synthetic.md", kind: "opened" });
    await host.run(COPY_DOCUMENT);
    expect(host.clipboard).toEqual([noteToLatex(NOTE)]);
    expect(host.clipboard[0]).toContain("\\title{Synthetic}");
    expect(host.status.get(STATUS)).toBe("Math: copied Synthetic.md as a LaTeX document");
  });

  it("copies only the formulas", async () => {
    const host = await activate();
    await host.emit({ path: "notes/Synthetic.md", kind: "opened" });
    await host.run(COPY_FORMULAS);
    expect(host.clipboard).toEqual(["\\(E = mc^2\\)\n\n\\[\na^2 + b^2 = c^2\n\\]\n"]);
    expect(host.status.get(STATUS)).toBe("Math: copied 2 formulas of Synthetic.md");
  });

  it("says so when the note has no formulas", async () => {
    const host = await activate();
    await host.emit({ path: "notes/Plain.md", kind: "opened" });
    await expect(host.run(COPY_FORMULAS)).rejects.toThrow(/Plain\.md has no formulas/);
    expect(host.clipboard).toEqual([]);
  });

  it("works on the open Markdown note that was opened or edited last", async () => {
    const host = await activate();
    await host.emit({ path: "notes/Synthetic.md", kind: "opened" });
    await host.emit({ path: "notes/Plain.md", kind: "opened" });
    await host.emit({ path: "data/table.csv", kind: "opened" });
    await host.run(COPY_DOCUMENT);
    expect(host.clipboard.at(-1)).toBe(noteToLatex(FILES["notes/Plain.md"]));

    await host.emit({ path: "notes/Synthetic.md", kind: "changed" });
    await host.run(COPY_DOCUMENT);
    expect(host.clipboard.at(-1)).toBe(noteToLatex(NOTE));

    await host.emit({ path: "notes/Synthetic.md", kind: "closed" });
    await host.run(COPY_DOCUMENT);
    expect(host.clipboard.at(-1)).toBe(noteToLatex(FILES["notes/Plain.md"]));
  });

  it("asks for a note when none is open", async () => {
    const host = await activate();
    await expect(host.run(COPY_DOCUMENT)).rejects.toThrow(/Open or edit a Markdown note/);
    await host.emit({ path: "data/table.csv", kind: "opened" });
    await expect(host.run(COPY_FORMULAS)).rejects.toThrow(/Open or edit a Markdown note/);
    await host.emit({ path: "notes/Synthetic.md", kind: "opened" });
    await host.emit({ path: "notes/Synthetic.md", kind: "closed" });
    await expect(host.run(COPY_DOCUMENT)).rejects.toThrow(/Open or edit a Markdown note/);
  });

  it("explains a note that cannot be read", async () => {
    const host = await activate();
    await host.emit({ path: "notes/Gone.md", kind: "opened" });
    await expect(host.run(COPY_DOCUMENT)).rejects.toThrow(/notes\/Gone\.md could not be read.*does not exist/);
  });

  it("refuses to copy more than Denote lets a plugin copy", async () => {
    const host = await activate({ files: { "Big.md": "x".repeat(1024 * 1024) } });
    await host.emit({ path: "Big.md", kind: "opened" });
    await expect(host.run(COPY_DOCUMENT)).rejects.toThrow(/more than the 1 MiB/);
    expect(host.clipboard).toEqual([]);
  });

  it("takes the result away when the note changes", async () => {
    const host = await activate();
    await host.emit({ path: "notes/Synthetic.md", kind: "opened" });
    await host.run(COPY_DOCUMENT);
    await host.emit({ path: "notes/Synthetic.md", kind: "saved" });
    expect(host.status.has(STATUS)).toBe(true);
    await host.emit({ path: "notes/Synthetic.md", kind: "changed" });
    expect(host.status.has(STATUS)).toBe(false);
  });

  it("names the permission that a command misses", async () => {
    const host = await activate();
    await host.emit({ path: "notes/Synthetic.md", kind: "opened" });
    const command = host.commands.get(COPY_DOCUMENT);
    await expect(command?.run({ capabilities: {} })).rejects.toThrow(/Read vault content/);
  });
});

describe("sending to LaTeX Editor", () => {
  it("is off until the address is set", async () => {
    const host = await activate();
    await host.emit({ path: "notes/Synthetic.md", kind: "opened" });
    await expect(host.run(SEND)).rejects.toThrow(/LaTeX Editor address.*settings/);
  });

  it("explains an address that Denote cannot reach, before reading the note", async () => {
    const host = await activate({ settings: { latexEditorUrl: "http://localhost:8080" } });
    await expect(host.run(SEND)).rejects.toThrow(/only connect over HTTPS/);
  });

  it("creates the project, then updates it", async () => {
    const server = new FakeLatexEditor();
    const host = await activate({ settings: { latexEditorUrl: `${server.base}/` }, request: server.request });
    await host.emit({ path: "notes/Synthetic.md", kind: "opened" });
    await host.run(SEND);
    expect(server.projects[0].files).toEqual({
      [MAIN_FILE]: withMarker("notes/Synthetic.md", noteToLatex(NOTE)),
    });
    expect(host.status.get(STATUS)).toBe("Math: sent Synthetic.md to LaTeX Editor as the new project Synthetic");

    await host.run(SEND);
    expect(host.status.get(STATUS)).toBe("Math: the LaTeX Editor project Synthetic is already up to date");

    host.files.set("notes/Synthetic.md", `${NOTE}\nMore.\n`);
    await host.run(SEND);
    expect(server.projects[0].files[MAIN_FILE]).toBe(
      withMarker("notes/Synthetic.md", noteToLatex(`${NOTE}\nMore.\n`)),
    );
    expect(host.status.get(STATUS)).toBe("Math: updated the LaTeX Editor project Synthetic");
    expect(host.clipboard).toEqual([]);
  });

  it("keeps the other commands working when the settings cannot be read", async () => {
    const host = await activate({ settings: new Error("storage is locked") });
    await host.emit({ path: "notes/Synthetic.md", kind: "opened" });
    await host.run(COPY_DOCUMENT);
    expect(host.clipboard).toHaveLength(1);
    await expect(host.run(SEND)).rejects.toThrow(/could not read its settings.*storage is locked/);
  });
});
