/**
 * Paste media straight into the project: a screenshot copied with
 * Win+Shift+S, or files copied in Explorer / Finder, land in the media pool
 * on Ctrl/Cmd+V. A paste with no files still pastes copied clips.
 */

/** File kinds a paste may bring in (text and documents are left alone). */
export function isPasteMedia(file: File): boolean {
  return /^(image|video|audio)\//.test(file.type) || /\.(srt|vtt|fcpxml|xml|edl|otio)$/i.test(file.name);
}

/** Browsers name every pasted screenshot "image.png"; give each its own name. */
export function namePasted(file: File, when: Date = new Date()): File {
  if (!/^image\.(png|jpe?g|gif|webp|bmp)$/i.test(file.name)) return file;
  const ext = file.name.slice(file.name.lastIndexOf("."));
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())} ${pad(when.getHours())}.${pad(when.getMinutes())}.${pad(when.getSeconds())}`;
  return new File([file], `Pasted image ${stamp}${ext}`, { type: file.type, lastModified: when.getTime() });
}

/** The media files a paste carries, ready to import. */
export function pastedFiles(data: DataTransfer | null, when: Date = new Date()): File[] {
  if (!data) return [];
  const files = [...data.files];
  if (files.length === 0) {
    for (const item of data.items ?? []) {
      if (item.kind !== "file") continue;
      const f = item.getAsFile();
      if (f) files.push(f);
    }
  }
  return files.filter(isPasteMedia).map((f) => namePasted(f, when));
}

/** Ctrl/Cmd+I asks the media pool to open the file window. */
export const IMPORT_EVENT = "fw:import";
