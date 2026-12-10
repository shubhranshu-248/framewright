import type { ProjectCore, ProjectFactory, ProjectSettings } from "./types";

interface WasmModule {
  default: (input?: unknown) => Promise<unknown>;
  Project: {
    new (name: string, fpsNum: number, fpsDen: number, width: number, height: number, sampleRate: number): ProjectCore;
    fromBytes(bytes: Uint8Array): ProjectCore;
  };
}

let loading: Promise<ProjectFactory> | null = null;

/**
 * Load the threaded browser build once. Needs a cross-origin isolated page
 * (ADR-009) because the module's memory is shared.
 */
export function loadEngine(): Promise<ProjectFactory> {
  loading ??= (async () => {
    const mod = (await import("../pkg/fw_wasm.js")) as unknown as WasmModule;
    await mod.default();
    return factoryFrom(mod.Project);
  })();
  return loading;
}

export function factoryFrom(Project: WasmModule["Project"]): ProjectFactory {
  return {
    create: (s: ProjectSettings) => new Project(s.name, s.fpsNum, s.fpsDen, s.width, s.height, s.sampleRate),
    open: (bytes: Uint8Array) => Project.fromBytes(bytes),
  };
}
