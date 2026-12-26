import { parsePluginManifest, type DenotePlugin } from "@denote/plugin-sdk";
import manifestJson from "../plugin.json";
import { registerLatexCommands, registerRenderer } from "./plugin";

const plugin: DenotePlugin = {
  manifest: parsePluginManifest(manifestJson),
  activate(context) {
    registerRenderer(context);
    return registerLatexCommands(context);
  },
};

export default plugin;
