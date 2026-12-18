/**
 * Removes anything that could point at a person or a file before a crash
 * report leaves the computer: paths, file and blob URLs, query strings,
 * media file names, emails and long numbers. The Console scrubs again on
 * arrival.
 */
export function scrub(s: string): string {
  return s
    .replace(/[a-z]:\\[^\s"'`)]*/gi, "<path>")
    .replace(/\\\\[^\s"'`)]+/g, "<path>")
    .replace(/(?:file|blob|filesystem):[^\s"'`)]*/gi, "<url>")
    .replace(/https?:\/\/[^\s"'`)]*/gi, (u) => {
      try {
        const x = new URL(u);
        return `${x.protocol}//${x.host}${x.pathname.replace(/\/[^/]*\.(mp4|mov|mkv|webm|wav|mp3|m4a|flac|png|jpe?g|webp|fwproj|srt|vtt)$/i, "/<file>")}`;
      } catch {
        return "<url>";
      }
    })
    .replace(/(?:\/(?:home|Users|mnt|tmp|var|private)\/)[^\s"'`)]*/g, "<path>")
    .replace(/[^\s@"'`]+@[^\s@"'`]+\.[a-z]{2,}/gi, "<email>")
    .replace(/\b\d{6,}\b/g, "<n>")
    .replace(/[^\s"'`/\\]+\.(mp4|mov|mkv|webm|wav|mp3|m4a|flac|fwproj)\b/gi, "<file>");
}
