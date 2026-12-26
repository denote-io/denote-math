import type {
  PluginActivationContext,
  PluginDisposable,
  PluginUserActionContext,
} from "@denote/plugin-sdk";
import { CurrentNote, isMarkdownPath } from "./currentNote";
import { noteFormulas, noteToLatex } from "./latex/document";
import { latexEditorAddress, sendToLatexEditor } from "./latexEditor";

/** Denote refuses to copy more for a plugin. */
const MAX_CLIPBOARD_BYTES = 1024 * 1024;

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function registerRenderer(context: PluginActivationContext): void {
  const { diagramRenderer } = context.capabilities;
  if (!diagramRenderer) {
    throw new Error("Math requires the Diagram renderer permission.");
  }
  context.subscriptions.add(
    diagramRenderer.register({
      id: `${context.pluginId}.renderer`,
      title: "Math",
      languages: ["math"],
    }),
  );
}

/**
 * Adds the commands that take the current note to LaTeX. They run outside the
 * renderer, which keeps working without network or file access.
 */
export async function registerLatexCommands(context: PluginActivationContext): Promise<void> {
  const { commands, noteEvents, status } = context.capabilities;
  if (!commands || !noteEvents) {
    throw new Error(
      "Math needs the permissions Register commands and Observe note lifecycle events for its LaTeX commands.",
    );
  }

  const current = new CurrentNote();
  let result: PluginDisposable | null = null;
  const clearResult = () => {
    const shown = result;
    result = null;
    try {
      void shown?.dispose();
    } catch (error) {
      context.logger.warn("Math could not remove its status bar text.", { error: describe(error) });
    }
  };
  const report = (text: string) => {
    if (!status) {
      context.logger.info(`Math: ${text}`);
      return;
    }
    // Denote replaces an item registered again under the same ID, so only the newest handle needs disposing.
    result = status.register({ id: `${context.pluginId}.status`, text: `Math: ${text}` });
  };

  context.subscriptions.add(
    noteEvents.subscribe((event) => {
      current.handle(event);
      // A result describes the note as it was. Saving does not change it.
      if (event.kind !== "saved") {
        clearResult();
      }
    }),
  );
  context.subscriptions.add({ dispose: clearResult });

  let address: unknown = "";
  let settingsFailure = "";
  try {
    address = (await context.settings.getAll()).latexEditorUrl;
  } catch (error) {
    settingsFailure = `Math could not read its settings, so it does not know the LaTeX Editor address. Disable and enable the plugin to try again. ${describe(error)}`;
    context.logger.error(settingsFailure);
  }

  const readNote = async (action: PluginUserActionContext) => {
    const files = action.capabilities.workspaceRead;
    if (!files) {
      throw new Error("Math needs the permission Read vault content to read the current note.");
    }
    const path = current.latest(isMarkdownPath);
    if (path === null) {
      throw new Error("Open or edit a Markdown note first, then run this command again.");
    }
    try {
      return { path, content: (await files.readText(path)).content };
    } catch (error) {
      throw new Error(`${path} could not be read. ${describe(error)}`);
    }
  };

  const copy = async (action: PluginUserActionContext, text: string) => {
    const clipboard = action.capabilities.clipboardWrite;
    if (!clipboard) {
      throw new Error("Math needs the permission Write to the clipboard after an explicit action.");
    }
    if (new TextEncoder().encode(text).length > MAX_CLIPBOARD_BYTES) {
      throw new Error(
        "The LaTeX of this note is more than the 1 MiB that Denote lets a plugin copy. Split the note and copy the parts.",
      );
    }
    await clipboard.writeText(text);
  };

  const add = (
    name: string,
    title: string,
    run: (action: PluginUserActionContext) => Promise<string>,
  ) => {
    context.subscriptions.add(
      commands.register({
        id: `${context.pluginId}.${name}`,
        title,
        run: async (action) => report(await run(action)),
      }),
    );
  };

  add("copy-latex-document", "Math: copy the current note as a LaTeX document", async (action) => {
    const note = await readNote(action);
    await copy(action, noteToLatex(note.content));
    return `copied ${fileName(note.path)} as a LaTeX document`;
  });

  add("copy-latex-formulas", "Math: copy the formulas of the current note as LaTeX", async (action) => {
    const note = await readNote(action);
    const formulas = noteFormulas(note.content);
    if (formulas.length === 0) {
      throw new Error(`${fileName(note.path)} has no formulas to copy.`);
    }
    await copy(action, `${formulas.join("\n\n")}\n`);
    const count = formulas.length === 1 ? "1 formula" : `${formulas.length} formulas`;
    return `copied ${count} of ${fileName(note.path)}`;
  });

  add("send-to-latex-editor", "Math: send the current note to LaTeX Editor", async (action) => {
    if (settingsFailure !== "") {
      throw new Error(settingsFailure);
    }
    const base = latexEditorAddress(address);
    const { network } = action.capabilities;
    if (!network) {
      throw new Error("Math needs the permission Connect to declared network hosts to reach LaTeX Editor.");
    }
    const note = await readNote(action);
    const sent = await sendToLatexEditor((request) => network.request(request), base, {
      path: note.path,
      latex: noteToLatex(note.content),
    });
    if (sent.outcome === "created") {
      return `sent ${fileName(note.path)} to LaTeX Editor as the new project ${sent.project}`;
    }
    return sent.outcome === "updated"
      ? `updated the LaTeX Editor project ${sent.project}`
      : `the LaTeX Editor project ${sent.project} is already up to date`;
  });
}
