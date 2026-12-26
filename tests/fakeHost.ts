import type {
  PluginActivationContext,
  PluginCommand,
  PluginDiagramRenderer,
  PluginDisposable,
  PluginNetworkRequest,
  PluginNetworkResponse,
  PluginNoteEvent,
  PluginUserActionContext,
} from "@denote/plugin-sdk";

export interface FakeHostOptions {
  settings?: Record<string, unknown> | Error;
  files?: Record<string, string>;
  request?: (request: PluginNetworkRequest) => Promise<PluginNetworkResponse>;
  /** Capabilities to leave out, as when a permission was not granted. */
  without?: Array<keyof PluginActivationContext["capabilities"]>;
}

export interface FakeHost {
  context: PluginActivationContext;
  files: Map<string, string>;
  commands: Map<string, PluginCommand>;
  renderers: PluginDiagramRenderer[];
  /** Status bar texts by item ID. */
  status: Map<string, string>;
  clipboard: string[];
  logs: string[];
  emit: (event: PluginNoteEvent) => Promise<void>;
  run: (commandId: string) => Promise<void>;
  dispose: () => Promise<void>;
}

/** An in-memory stand-in for the Denote plugin host. */
export function createFakeHost(options: FakeHostOptions = {}): FakeHost {
  const files = new Map(Object.entries(options.files ?? {}));
  const commands = new Map<string, PluginCommand>();
  const renderers: PluginDiagramRenderer[] = [];
  const status = new Map<string, string>();
  const clipboard: string[] = [];
  const listeners = new Set<(event: PluginNoteEvent) => void | Promise<void>>();
  const disposables: PluginDisposable[] = [];
  const logs: string[] = [];
  const log = (level: string) => (text: string) => {
    logs.push(`${level}: ${text}`);
  };

  const action: PluginUserActionContext = {
    capabilities: {
      workspaceRead: {
        readText: async (path) => {
          const content = files.get(path);
          if (content === undefined) {
            throw new Error(`${path} does not exist`);
          }
          return { content, version: `v${content.length}` };
        },
      },
      clipboardWrite: {
        writeText: async (text) => {
          clipboard.push(text);
        },
      },
      network: {
        request:
          options.request ??
          (async () => {
            throw new Error("Plugin network request failed: no server in this test");
          }),
      },
    },
  };

  const capabilities: PluginActivationContext["capabilities"] = {
    diagramRenderer: {
      register: (renderer) => {
        renderers.push(renderer);
        return { dispose: () => void renderers.splice(renderers.indexOf(renderer), 1) };
      },
    },
    commands: {
      register: (command) => {
        if (commands.has(command.id)) {
          throw new Error(`Duplicate command ${command.id}`);
        }
        commands.set(command.id, command);
        return { dispose: () => void commands.delete(command.id) };
      },
    },
    status: {
      // As in Denote, registering an ID again replaces the item, and disposing removes whatever has the ID.
      register: (item) => {
        status.set(item.id, item.text);
        return { dispose: () => void status.delete(item.id) };
      },
    },
    noteEvents: {
      subscribe: (listener) => {
        listeners.add(listener);
        return { dispose: () => void listeners.delete(listener) };
      },
    },
  };
  for (const name of options.without ?? []) {
    delete capabilities[name];
  }

  const context: PluginActivationContext = {
    pluginId: "denote.math",
    logger: { debug: log("debug"), info: log("info"), warn: log("warn"), error: log("error") },
    storage: {
      get: async () => null,
      set: async () => undefined,
      delete: async () => undefined,
      clear: async () => undefined,
    },
    settings: {
      getAll: async () => {
        if (options.settings instanceof Error) {
          throw options.settings;
        }
        return options.settings ?? { latexEditorUrl: "" };
      },
    },
    capabilities,
    subscriptions: { add: (disposable) => void disposables.push(disposable) },
  };

  return {
    context,
    files,
    commands,
    renderers,
    status,
    clipboard,
    logs,
    emit: async (event) => {
      for (const listener of listeners) {
        await listener(event);
      }
    },
    run: async (commandId) => {
      const command = commands.get(commandId);
      if (!command) {
        throw new Error(`Unknown command ${commandId}`);
      }
      await command.run(action);
    },
    dispose: async () => {
      for (const disposable of disposables.reverse()) {
        await disposable.dispose();
      }
    },
  };
}
