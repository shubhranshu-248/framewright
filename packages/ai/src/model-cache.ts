/**
 * Model cache management in OPFS.
 *
 * Models are stored under navigator.storage.getDirectory() / models/.
 * Each model is a directory with the ONNX file(s) and a manifest.json
 * recording name, size, licence and download date.
 *
 * Users can list and delete models from Settings > Storage (P2+).
 * This module provides the API; the UI is built later.
 */

export interface ModelCacheEntry {
  /** Directory name in OPFS (e.g. "whisper-base"). */
  id: string;
  /** Display name. */
  name: string;
  /** Total size in bytes. */
  bytes: number;
  /** Licence identifier. */
  licence: string;
  /** When the model was downloaded (ISO string). */
  downloadedAt: string;
}

/**
 * List all cached models in OPFS.
 */
export async function listCachedModels(): Promise<ModelCacheEntry[]> {
  try {
    const root = await navigator.storage.getDirectory();
    let modelsDir: FileSystemDirectoryHandle;
    try {
      modelsDir = await root.getDirectoryHandle("models");
    } catch {
      return []; // No models directory yet
    }

    const entries: ModelCacheEntry[] = [];
    for await (const [name, handle] of modelsDir.entries()) {
      if (handle.kind !== "directory") continue;

      try {
        const dirHandle = handle as FileSystemDirectoryHandle;
        const manifestHandle = await dirHandle.getFileHandle("manifest.json");
        const manifestFile = await manifestHandle.getFile();
        const manifest = JSON.parse(await manifestFile.text()) as {
          name?: string;
          bytes?: number;
          licence?: string;
          downloadedAt?: string;
        };

        entries.push({
          id: name,
          name: manifest.name ?? name,
          bytes: manifest.bytes ?? 0,
          licence: manifest.licence ?? "unknown",
          downloadedAt: manifest.downloadedAt ?? "unknown",
        });
      } catch {
        // No manifest — list it with defaults
        entries.push({
          id: name,
          name,
          bytes: 0,
          licence: "unknown",
          downloadedAt: "unknown",
        });
      }
    }

    return entries;
  } catch {
    return [];
  }
}

/**
 * Delete a cached model from OPFS.
 *
 * @param id — the directory name under models/ (e.g. "coep-test").
 */
export async function deleteModel(id: string): Promise<boolean> {
  try {
    const root = await navigator.storage.getDirectory();
    const modelsDir = await root.getDirectoryHandle("models");
    await modelsDir.removeEntry(id, { recursive: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * Get total OPFS usage by cached models, in bytes.
 */
export async function getCacheUsage(): Promise<number> {
  const models = await listCachedModels();
  return models.reduce((sum, m) => sum + m.bytes, 0);
}
