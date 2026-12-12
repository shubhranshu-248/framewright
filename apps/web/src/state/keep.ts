/**
 * Save a file the app made (a recording, a generated sound or sticker) in
 * the browser's private storage under `dir`, so it reopens after a reload.
 * Falls back to an in-memory file where that storage is not available.
 */
export async function keepFile(dir: string, name: string, blob: Blob, type: string): Promise<{ file: File; handle: FileSystemFileHandle | null }> {
  try {
    let d = await navigator.storage.getDirectory();
    d = await d.getDirectoryHandle(dir, { create: true });
    const handle = await d.getFileHandle(`${Date.now()}-${name}`, { create: true });
    const w = await handle.createWritable();
    await w.write(blob);
    await w.close();
    const f = await handle.getFile();
    return { file: new File([f], name, { type }), handle };
  } catch {
    return { file: new File([blob], name, { type }), handle: null };
  }
}
