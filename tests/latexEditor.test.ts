import { describe, expect, it } from "vitest";
import {
  MAIN_FILE,
  latexEditorAddress,
  projectName,
  sendToLatexEditor,
  withMarker,
} from "../src/latexEditor";
import { FakeLatexEditor } from "./fakeLatexEditor";

const NOTE = { path: "notes/Synthetic.md", latex: "\\documentclass{article}\n" };

describe("LaTeX Editor address", () => {
  it.each([
    ["https://latex.synthetic.ts.net", "https://latex.synthetic.ts.net"],
    ["  https://Latex.Synthetic.ts.net/  ", "https://latex.synthetic.ts.net"],
    ["https://latex.synthetic.ts.net:8443", "https://latex.synthetic.ts.net:8443"],
    ["https://latex.synthetic.ts.net/tex/", "https://latex.synthetic.ts.net/tex"],
  ])("accepts %s", (value, base) => {
    expect(latexEditorAddress(value)).toBe(base);
  });

  it.each([
    ["", /LaTeX Editor address.*settings/],
    [undefined, /LaTeX Editor address.*settings/],
    ["latex.synthetic.ts.net", /not a web address/],
    ["http://localhost:8080", /only connect over HTTPS.*Tailscale Serve/],
    ["http://latex.synthetic.ts.net", /only connect over HTTPS/],
    ["https://latex.example.com", /end in \.ts\.net.*latex\.example\.com/],
    ["https://ts.net", /end in \.ts\.net/],
    ["https://evil-ts.net", /end in \.ts\.net/],
    ["https://latex.synthetic.ts.net.example.com", /end in \.ts\.net/],
    ["https://user:secret@latex.synthetic.ts.net", /user name/],
    ["https://latex.synthetic.ts.net/?token=1", /query/],
  ])("explains what is wrong with %s", (value, reason) => {
    expect(() => latexEditorAddress(value)).toThrow(reason);
  });

  it("does not repeat a password in the explanation", () => {
    expect(() => latexEditorAddress("https://user:secret@latex.synthetic.ts.net")).not.toThrow(/secret/);
  });
});

describe("project name", () => {
  it("is the file name of the note without its extension", () => {
    expect(projectName("notes/deep/Synthetic topic.md")).toBe("Synthetic topic");
    expect(projectName("Top.MARKDOWN")).toBe("Top");
    expect(projectName(".md")).toBe("Untitled note");
  });

  it("fits the limit of LaTeX Editor", () => {
    expect([...projectName(`${"\u{1F600}".repeat(200)}.md`)]).toHaveLength(128);
  });
});

describe("sending a note", () => {
  it("creates a project after checking who answers", async () => {
    const server = new FakeLatexEditor();
    const result = await sendToLatexEditor(server.request, server.base, NOTE);
    expect(result).toEqual({ project: "Synthetic", outcome: "created" });
    expect(server.calls).toEqual(["GET /health", "GET /api/v1/projects", "POST /api/v1/projects"]);
    expect(server.projects).toHaveLength(1);
    expect(server.projects[0].name).toBe("Synthetic");
    expect(server.projects[0].files).toEqual({ [MAIN_FILE]: withMarker(NOTE.path, NOTE.latex) });
    expect(String(server.projects[0].files[MAIN_FILE])).toMatch(
      /^% denote-math note=notes%2FSynthetic\.md body=[0-9a-f]{16}\n% .*\n\\documentclass\{article\}\n$/,
    );
  });

  it("does nothing when the project already has this document", async () => {
    const server = new FakeLatexEditor();
    await sendToLatexEditor(server.request, server.base, NOTE);
    const result = await sendToLatexEditor(server.request, server.base, NOTE);
    expect(result.outcome).toBe("unchanged");
    expect(server.calls.filter((call) => call.startsWith("PUT"))).toEqual([]);
  });

  it("updates its own file and keeps the other files of the project", async () => {
    const server = new FakeLatexEditor();
    await sendToLatexEditor(server.request, server.base, NOTE);
    const picture = { isBinary: true, type: "binary", content: "AAAA" };
    Object.assign(server.projects[0].files, { "refs.bib": "@book{synthetic}", "figure.png": picture });

    const changed = { ...NOTE, latex: "\\documentclass{article}\n% changed\n" };
    const result = await sendToLatexEditor(server.request, server.base, changed);
    expect(result).toEqual({ project: "Synthetic", outcome: "updated" });
    expect(server.calls.slice(-2)).toEqual(["GET /api/v1/projects/project-1", "PUT /api/v1/projects/project-1"]);
    expect(server.projects[0].files).toEqual({
      [MAIN_FILE]: withMarker(changed.path, changed.latex),
      "refs.bib": "@book{synthetic}",
      "figure.png": picture,
    });
  });

  it("accepts a file that the editor saved with other line endings", async () => {
    const server = new FakeLatexEditor();
    await sendToLatexEditor(server.request, server.base, NOTE);
    const files = server.projects[0].files;
    files[MAIN_FILE] = `${String(files[MAIN_FILE]).replace(/\n/g, "\r\n")}\r\n`;
    const result = await sendToLatexEditor(server.request, server.base, { ...NOTE, latex: "changed\n" });
    expect(result.outcome).toBe("updated");
  });

  it("does not replace a file that was edited in LaTeX Editor", async () => {
    const server = new FakeLatexEditor();
    await sendToLatexEditor(server.request, server.base, NOTE);
    const edited = `${String(server.projects[0].files[MAIN_FILE])}\\usepackage{tikz}\n`;
    server.projects[0].files[MAIN_FILE] = edited;
    await expect(
      sendToLatexEditor(server.request, server.base, { ...NOTE, latex: "changed\n" }),
    ).rejects.toThrow(/main\.tex.*"Synthetic".*changed in LaTeX Editor.*rename or delete/s);
    expect(server.projects[0].files[MAIN_FILE]).toBe(edited);
    expect(server.calls.filter((call) => call.startsWith("PUT"))).toEqual([]);
  });

  it("does not take over a project that Denote did not create", async () => {
    const server = new FakeLatexEditor();
    server.add("Synthetic", { [MAIN_FILE]: "\\documentclass{book}\n" });
    await expect(sendToLatexEditor(server.request, server.base, NOTE)).rejects.toThrow(
      /already has a project named "Synthetic" that Denote did not send/,
    );
    server.add("Empty", {});
    await expect(
      sendToLatexEditor(server.request, server.base, { ...NOTE, path: "Empty.md" }),
    ).rejects.toThrow(/that Denote did not send/);
    expect(server.calls.filter((call) => /^(?:PUT|POST)/.test(call))).toEqual([]);
  });

  it("does not mix up two notes with the same file name", async () => {
    const server = new FakeLatexEditor();
    await sendToLatexEditor(server.request, server.base, NOTE);
    await expect(
      sendToLatexEditor(server.request, server.base, { ...NOTE, path: "archive/Synthetic.md" }),
    ).rejects.toThrow(/"Synthetic" holds the note notes\/Synthetic\.md/);
  });

  it("sends nothing to an address where another app answers", async () => {
    const server = new FakeLatexEditor();
    server.service = "another-app";
    await expect(sendToLatexEditor(server.request, server.base, NOTE)).rejects.toThrow(
      /does not answer as LaTeX Editor.*nothing was sent/,
    );
    server.override = { status: 200, headers: {}, body: "<html>Sign in</html>" };
    await expect(sendToLatexEditor(server.request, server.base, NOTE)).rejects.toThrow(
      /does not answer as LaTeX Editor/,
    );
    expect(server.calls).toEqual(["GET /health", "GET /health"]);
    expect(server.requests.every((request) => request.body === undefined)).toBe(true);
  });

  it("explains failures of the connection and of the server", async () => {
    const server = new FakeLatexEditor();
    server.override = new Error("Plugin network request failed: connection refused");
    await expect(sendToLatexEditor(server.request, server.base, NOTE)).rejects.toThrow(
      /could not be reached.*tailnet.*connection refused/s,
    );
    server.override = { status: 302, headers: { location: "https://login.synthetic.ts.net" }, body: "" };
    await expect(sendToLatexEditor(server.request, server.base, NOTE)).rejects.toThrow(/redirect \(HTTP 302\)/);
    server.override = { status: 502, headers: {}, body: "Bad Gateway" };
    await expect(sendToLatexEditor(server.request, server.base, NOTE)).rejects.toThrow(
      /not running behind .*HTTP 502/,
    );
    server.override = { status: 429, headers: {}, body: JSON.stringify({ error: "Rate limit exceeded" }) };
    await expect(sendToLatexEditor(server.request, server.base, NOTE)).rejects.toThrow(/Wait a minute/);
  });

  it("passes on why LaTeX Editor refused a project", async () => {
    const server = new FakeLatexEditor();
    const request: typeof server.request = async (call) =>
      call.method === "POST"
        ? { status: 409, headers: {}, body: JSON.stringify({ error: "Maximum project limit (50) reached" }) }
        : server.request(call);
    await expect(sendToLatexEditor(request, server.base, NOTE)).rejects.toThrow(
      /could not create the project "Synthetic" \(HTTP 409: Maximum project limit \(50\) reached\)/,
    );
  });

  it("stops before a request that Denote would refuse as too large", async () => {
    const server = new FakeLatexEditor();
    await sendToLatexEditor(server.request, server.base, NOTE);
    server.projects[0].files["figure.png"] = { isBinary: true, type: "binary", content: "A".repeat(1024 * 1024) };
    await expect(
      sendToLatexEditor(server.request, server.base, { ...NOTE, latex: "changed\n" }),
    ).rejects.toThrow(/more than the 1 MiB/);
    expect(server.calls.filter((call) => call.startsWith("PUT"))).toEqual([]);
  });
});
