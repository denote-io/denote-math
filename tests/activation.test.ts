import { describe, expect, it } from "vitest";
import plugin from "../src/index";
import { createFakeHost } from "./fakeHost";

describe("activation", () => {
  it("asks only for what the renderer and the LaTeX commands need", () => {
    expect(plugin.manifest.version).toBe("0.2.0");
    expect(plugin.manifest.permissions).toEqual([
      { capability: "diagram-renderer" },
      { capability: "commands" },
      { capability: "note-events" },
      { capability: "workspace-read" },
      { capability: "clipboard-write" },
      { capability: "status" },
      { capability: "network", hosts: ["*.ts.net"] },
    ]);
  });

  it("registers one renderer for math", async () => {
    const host = createFakeHost();
    await plugin.activate(host.context);
    expect(host.renderers).toEqual([{ id: "denote.math.renderer", title: "Math", languages: ["math"] }]);
  });

  it("explains a missing renderer permission", () => {
    const host = createFakeHost({ without: ["diagramRenderer"] });
    expect(() => plugin.activate(host.context)).toThrow(/Diagram renderer permission/);
  });

  it("explains a missing command permission", async () => {
    const host = createFakeHost({ without: ["commands", "noteEvents"] });
    await expect(plugin.activate(host.context)).rejects.toThrow(/Register commands.*Observe note lifecycle events/);
  });

  it("reports results in the log when it may not use the status bar", async () => {
    const host = createFakeHost({ files: { "Synthetic.md": "$x$" }, without: ["status"] });
    await plugin.activate(host.context);
    await host.emit({ path: "Synthetic.md", kind: "opened" });
    await host.run("denote.math.copy-latex-document");
    expect(host.logs).toEqual(["info: Math: copied Synthetic.md as a LaTeX document"]);
  });
});
