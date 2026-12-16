import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { addCaptionEmoji } from "../../state/caption-emoji";
import { FAST_CPS, changeCaptionCase, fastCaptions, selectFastCaptions, shiftCaptions, type CaseMode } from "../../state/caption-tools";
import { bleepWords, sameWords } from "../../state/bleep";
import { useProject, useProjectView } from "../../state/project";
import { findRetakes } from "../../state/retakes";
import { transcriptFileName, transcriptText } from "../../state/transcript-export";
import { captionTracks, cutStretches, pauseRanges, seekTo, transcriptOf, useTranscript, wordRanges } from "../../state/transcript";
import { openAutoCaptions } from "../../shell/AutoCaptions";
import { TranslateCaptions } from "./TranslateCaptions";
import "../../styles/transcript.css";
import { useUiTime } from "../../player/live-time";

function clock(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${String(Math.floor(s - m * 60)).padStart(2, "0")}`;
}

/**
 * The spoken words as text: click a word to go there, Shift+click to pick
 * a run, Delete to cut it from the video. Fillers and long pauses can be
 * taken out in one go. Locked tracks (music, say) are left as they are.
 */
export function Transcript() {
  const view = useProjectView();
  const tracks = useMemo(() => captionTracks(view), [view]);
  const chosen = useTranscript((s) => s.track);
  const picked = useTranscript((s) => s.picked);
  const anchor = useTranscript((s) => s.anchor);
  const t = useUiTime();
  const [find, setFind] = useState("");
  const [translating, setTranslating] = useState(false);
  const [times, setTimes] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const track = tracks.find((x) => x.id === chosen) ?? tracks[0];
  const lines = useMemo(() => transcriptOf(track), [track]);
  const all = useMemo(() => lines.flatMap((l) => l.words), [lines]);
  const fillers = useMemo(() => new Set(all.flatMap((w, i) => (w.filler ? [i] : []))), [all]);
  const pauses = useMemo(() => pauseRanges(all), [all]);
  const fast = useMemo(() => (view && track ? fastCaptions(view, track.id).length : 0), [view, track]);
  const retakes = useMemo(() => findRetakes(all), [all]);
  const needle = find.trim().toLowerCase();

  if (!track) {
    return (
      <div className="transcript transcript--empty">
        <p className="pool__empty">No transcript yet. Auto captions turn the speech into text you can edit the video with: delete words and the video follows.</p>
        <button type="button" className="btn btn-accent" onClick={() => openAutoCaptions("timeline")}>
          Auto captions…
        </button>
      </div>
    );
  }

  const pick = (i: number, shift: boolean) => {
    if (shift && anchor !== null) {
      const [a, b] = anchor < i ? [anchor, i] : [i, anchor];
      useTranscript.setState({ picked: new Set(Array.from({ length: b - a + 1 }, (_, k) => a + k)) });
    } else useTranscript.setState({ picked: new Set([i]), anchor: i });
    seekTo(all[i]!.start);
    // Keep the keys here so Delete cuts words, not the selected clip.
    box.current?.focus({ preventScroll: true });
  };
  const cutPicked = () => cutStretches(wordRanges(all, picked), "Cut words", `Cut ${picked.size} word${picked.size === 1 ? "" : "s"}`);
  const onKey = (e: KeyboardEvent) => {
    if ((e.key === "Delete" || e.key === "Backspace") && picked.size && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      e.stopPropagation();
      cutPicked();
    } else if (e.key === "Escape") useTranscript.setState({ picked: new Set(), anchor: null });
  };
  let n = -1;
  const hits = needle ? all.filter((w) => w.text.toLowerCase().includes(needle)).length : 0;

  return (
    <div ref={box} className="transcript" tabIndex={0} onKeyDown={onKey} aria-label="Transcript">
      <div className="transcript__bar">
        {tracks.length > 1 && (
          <select aria-label="Caption track" value={track.id} onChange={(e) => useTranscript.setState({ track: e.target.value, picked: new Set(), anchor: null })}>
            {tracks.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </select>
        )}
        <input type="search" placeholder="Find a word" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find in transcript" />
        {needle && <span className="muted">{hits} found</span>}
      </div>
      <div className="transcript__actions">
        <button
          type="button"
          className="btn btn--small"
          disabled={!fillers.size}
          title="Cut every um, uh, er, ah and hmm from the video (one undo step). Lock a track to keep it untouched."
          onClick={() => cutStretches(wordRanges(all, fillers), "Remove filler words", `Removed ${fillers.size} filler word${fillers.size === 1 ? "" : "s"}`)}
        >
          Remove fillers ({fillers.size})
        </button>
        <button
          type="button"
          className="btn btn--small"
          disabled={!pauses.length}
          title="Shorten every pause between words longer than 1 s, keeping a breath either side (one undo step)"
          onClick={() => cutStretches(pauses, "Remove pauses", `Shortened ${pauses.length} pause${pauses.length === 1 ? "" : "s"}`)}
        >
          Tighten pauses ({pauses.length})
        </button>
        <button
          type="button"
          className="btn btn--small"
          disabled={!retakes.size}
          title="Pick the earlier takes of lines said twice or started again, keeping the last take of each. Check them, then press Delete to cut."
          onClick={() => {
            const first = Math.min(...retakes);
            useTranscript.setState({ picked: new Set(retakes), anchor: first });
            seekTo(all[first]!.start);
            useProject.setState({ notice: `Picked ${retakes.size} word${retakes.size === 1 ? "" : "s"} of earlier takes. Check them, then press Delete to cut (Esc keeps them).` });
          }}
        >
          Find retakes ({retakes.size})
        </button>
        <button type="button" className="btn btn--small" disabled={!picked.size} title="Cut the picked words from the video (Delete)" onClick={cutPicked}>
          Cut {picked.size ? `${picked.size} ` : ""}word{picked.size === 1 ? "" : "s"}
        </button>
        <button
          type="button"
          className="btn btn--small"
          disabled={!picked.size}
          title="Cover the picked words with a bleep and silence the speech under it (one undo step)"
          onClick={() => void bleepWords([...picked].map((i) => all[i]!).filter(Boolean)).then((n) => n && useTranscript.setState({ picked: new Set(), anchor: null }))}
        >
          Bleep
        </button>
        <button
          type="button"
          className="btn btn--small"
          disabled={!picked.size}
          title="Bleep the picked words everywhere they are said in this transcript"
          onClick={() => {
            const every = sameWords(all, picked);
            void bleepWords([...every].map((i) => all[i]!)).then((n) => n && useTranscript.setState({ picked: new Set(), anchor: null }));
          }}
        >
          Bleep everywhere
        </button>
        <button
          type="button"
          className="btn btn--small"
          title="Put one fitting emoji in each caption, after a word like fire, money or love (one undo step)"
          onClick={() => addCaptionEmoji(track.id)}
        >
          Add emojis
        </button>
        <button type="button" className="btn btn--small" aria-expanded={translating} title="Translate these captions onto a new track, on this device" onClick={() => setTranslating((v) => !v)}>
          Translate…
        </button>
      </div>
      <div className="transcript__actions" role="group" aria-label="Caption timing and case">
        <span className="muted">Captions</span>
        <button type="button" className="btn btn--small" title="Show every caption 0.1 s earlier (Shift: 1 s), when they run behind the speech" onClick={(e) => shiftCaptions(track.id, e.shiftKey ? -1 : -0.1)}>
          ◀ Earlier
        </button>
        <button type="button" className="btn btn--small" title="Show every caption 0.1 s later (Shift: 1 s), when they come before the speech" onClick={(e) => shiftCaptions(track.id, e.shiftKey ? 1 : 0.1)}>
          Later ▶
        </button>
        <select
          aria-label="Caption case"
          value=""
          title="Change the case of every caption (one undo step)"
          onChange={(e) => {
            const v = e.target.value as CaseMode | "";
            if (v) changeCaptionCase(track.id, v);
          }}
        >
          <option value="">Aa case…</option>
          <option value="upper">ALL CAPITALS</option>
          <option value="lower">all lower case</option>
          <option value="sentence">Sentence case</option>
        </select>
        <button
          type="button"
          className="btn btn--small"
          disabled={!fast}
          title={`Select the captions shown too briefly to read (over ${FAST_CPS} characters a second)`}
          onClick={() => selectFastCaptions(track.id)}
        >
          Too fast ({fast})
        </button>
      </div>
      <div className="transcript__actions" role="group" aria-label="Transcript text">
        <span className="muted">Text</span>
        <label className="transcript__check" title="Start each paragraph with its time, like [1:05]">
          <input type="checkbox" checked={times} onChange={(e) => setTimes(e.target.checked)} />
          Times
        </label>
        <button
          type="button"
          className="btn btn--small"
          title="Copy the whole transcript as text, in paragraphs, for show notes or a description"
          onClick={() => {
            const text = transcriptText(lines, times);
            void navigator.clipboard
              ?.writeText(text)
              .then(() => useProject.setState({ notice: "Copied the transcript" }))
              .catch(() => useProject.setState({ notice: "Could not copy: the browser blocked the clipboard. Use Save .txt instead." }));
          }}
        >
          Copy text
        </button>
        <button
          type="button"
          className="btn btn--small"
          title="Download the whole transcript as a .txt file"
          onClick={() => {
            const blob = new Blob([transcriptText(lines, times)], { type: "text/plain;charset=utf-8" });
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = transcriptFileName(useProject.getState().session?.view().name ?? "");
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
          }}
        >
          Save .txt
        </button>
      </div>
      {translating && <TranslateCaptions track={track} onClose={() => setTranslating(false)} />}
      <div className="transcript__text">
        {lines.map((l) => (
          <p key={l.clip} className="transcript__line">
            <span className="transcript__time" aria-hidden>
              {clock(l.start)}
            </span>
            {l.words.map((w) => {
              n++;
              const i = n;
              const cls = [
                "transcript__word",
                picked.has(i) && "is-picked",
                w.filler && "is-filler",
                t >= w.start && t < w.end && "is-now",
                needle && w.text.toLowerCase().includes(needle) && "is-found",
                w.estimated && "is-estimated",
              ]
                .filter(Boolean)
                .join(" ");
              return (
                <span key={i} className={cls} onMouseDown={(e) => e.preventDefault()} onClick={(e) => pick(i, e.shiftKey)} title={`${clock(w.start)}${w.filler ? " · filler" : ""}`}>
                  {w.text}{" "}
                </span>
              );
            })}
          </p>
        ))}
      </div>
      <p className="muted transcript__hint">Click a word to go there, Shift+click to pick a run, Delete to cut it. Retype a caption in the Inspector.</p>
    </div>
  );
}
