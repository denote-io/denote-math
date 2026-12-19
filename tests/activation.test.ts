import { describe, expect, it, vi } from "vitest";
import type { PluginActivationContext } from "@denote/plugin-sdk";
import plugin from "../src/index";

function contextWith(capabilities: PluginActivationContext["capabilities"], add = vi.fn()) {
  return {
    pluginId: plugin.manifest.id,
    logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    storage: { get: vi.fn(), set: vi.fn(), delete: vi.fn(), clear: vi.fn() },
    settings: { getAll: vi.fn() },
    capabilities,
    subscriptions: { add },
  } satisfies PluginActivationContext;
}

describe("activation", () => {
  it("registers one renderer and asks for nothing else", async () => {
    const dispose = vi.fn();
    const register = vi.fn(() => ({ dispose }));
    const add = vi.fn();
    await plugin.activate(contextWith({ diagramRenderer: { register } }, add));
    expect(plugin.manifest.permissions).toEqual([{ capability: "diagram-renderer" }]);
    expect(register).toHaveBeenCalledWith({ id: "denote.math.renderer", title: "Math", languages: ["math"] });
    expect(add).toHaveBeenCalledWith({ dispose });
  });

  it("explains a missing permission", () => {
    expect(() => plugin.activate(contextWith({}))).toThrow(/Diagram renderer permission/);
  });
});
