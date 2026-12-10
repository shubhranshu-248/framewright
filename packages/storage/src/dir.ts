/**
 * The few file operations autosave needs, so the logic can run on OPFS in
 * the browser, on the app data folder in the desktop app, and in memory in
 * tests.
 */
export interface Dir {
  read(name: string): Promise<Uint8Array | null>;
  /** Replace the file's whole content. Must not leave a half-written file. */
  write(name: string, data: Uint8Array): Promise<void>;
  remove(name: string): Promise<void>;
  list(): Promise<string[]>;
}

export class MemoryDir implements Dir {
  readonly files = new Map<string, Uint8Array>();
  async read(name: string) {
    return this.files.get(name)?.slice() ?? null;
  }
  async write(name: string, data: Uint8Array) {
    this.files.set(name, data.slice());
  }
  async remove(name: string) {
    this.files.delete(name);
  }
  async list() {
    return [...this.files.keys()];
  }
}

/**
 * OPFS directory. Writes go to a temporary file first and are renamed into
 * place, so a crash mid-write leaves the previous autosave intact.
 */
export class OpfsDir implements Dir {
  constructor(private readonly handle: FileSystemDirectoryHandle) {}

  static async open(path: string[]): Promise<OpfsDir> {
    let dir = await navigator.storage.getDirectory();
    for (const part of path) dir = await dir.getDirectoryHandle(part, { create: true });
    return new OpfsDir(dir);
  }

  async read(name: string) {
    try {
      const file = await (await this.handle.getFileHandle(name)).getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch (e) {
      if (e instanceof DOMException && e.name === "NotFoundError") return null;
      throw e;
    }
  }

  async write(name: string, data: Uint8Array) {
    const tmp = `${name}.tmp`;
    const fh = await this.handle.getFileHandle(tmp, { create: true });
    const w = await fh.createWritable();
    await w.write(data as Uint8Array<ArrayBuffer>);
    await w.close();
    const movable = fh as FileSystemFileHandle & { move?: (dir: FileSystemDirectoryHandle, name: string) => Promise<void> };
    if (movable.move) {
      await movable.move(this.handle, name);
    } else {
      // No atomic rename here: write the real file too, then drop the temp.
      const real = await (await this.handle.getFileHandle(name, { create: true })).createWritable();
      await real.write(data as Uint8Array<ArrayBuffer>);
      await real.close();
      await this.handle.removeEntry(tmp);
    }
  }

  async remove(name: string) {
    try {
      await this.handle.removeEntry(name);
    } catch (e) {
      if (!(e instanceof DOMException && e.name === "NotFoundError")) throw e;
    }
  }

  async list() {
    const names: string[] = [];
    for await (const key of (this.handle as unknown as { keys(): AsyncIterable<string> }).keys()) names.push(key);
    return names;
  }
}
