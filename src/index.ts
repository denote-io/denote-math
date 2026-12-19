import { parsePluginManifest, type DenotePlugin } from "@denote/plugin-sdk";
import manifestJson from "../plugin.json";

const plugin: DenotePlugin = {
  manifest: parsePluginManifest(manifestJson),
  activate(context) {
    const { diagramRenderer } = context.capabilities;
    if (!diagramRenderer) {
      throw new Error("Math requires the Diagram renderer permission.");
    }
    context.subscriptions.add(diagramRenderer.register({
      id: "denote.math.renderer",
      title: "Math",
      languages: ["math"],
    }));
  },
};

export default plugin;
