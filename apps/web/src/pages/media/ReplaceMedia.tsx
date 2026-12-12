import type { MediaView } from "@framewright/engine-wasm";

/** Media that can stand in for a clip on a `need` track: picture for video, sound for audio. */
export function replaceChoices(media: readonly MediaView[], need: "video" | "audio", exclude: string): MediaView[] {
  return media.filter((m) => m.id !== exclude && (need === "video" ? m.hasVideo : m.hasAudio)).sort((a, b) => a.name.localeCompare(b.name));
}

/** A "Replace with…" picker; choosing an item calls `onPick` and resets. */
export function ReplaceMedia({ choices, label, title, onPick }: { choices: MediaView[]; label: string; title: string; onPick: (id: string) => void }) {
  return (
    <select
      value=""
      aria-label={label}
      title={title}
      disabled={!choices.length}
      onChange={(e) => {
        if (e.target.value) onPick(e.target.value);
      }}
    >
      <option value="">{choices.length ? "Replace with…" : "Nothing to replace it with"}</option>
      {choices.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
        </option>
      ))}
    </select>
  );
}
