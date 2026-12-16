import type { ProjectView, TitleStyle } from "@framewright/engine-wasm";
import { wordsOf } from "../player/title-anim";
import { useProject } from "./project";

/**
 * Emoji captions: one emoji after the word that best fits it, the way
 * short-video captions look. The emoji joins its word (no space), so word
 * timings for karaoke captions still line up. One undo step for the track.
 */

/** Words (lower case, no punctuation) and their emoji. Plurals and -ing/-ed forms are matched too. */
export const EMOJI_WORDS: Readonly<Record<string, string>> = {
  fire: "🔥", hot: "🔥", lit: "🔥", love: "❤️", heart: "❤️", money: "💰", cash: "💰", rich: "💰", dollar: "💵", rupee: "💵",
  laugh: "😂", funny: "😂", lol: "😂", joke: "😂", cry: "😭", sad: "😢", happy: "😊", smile: "😊", cool: "😎", wow: "😮",
  crazy: "🤯", mind: "🤯", shock: "😱", scary: "😱", think: "🤔", idea: "💡", tip: "💡", secret: "🤫", eye: "👀", look: "👀",
  watch: "👀", see: "👀", win: "🏆", winner: "🏆", best: "🏆", goal: "🎯", target: "🎯", strong: "💪", gym: "💪", workout: "💪",
  rocket: "🚀", fast: "🚀", launch: "🚀", grow: "📈", growth: "📈", sale: "🏷️", free: "🆓", new: "✨", magic: "✨", amazing: "🤩",
  party: "🥳", birthday: "🎂", music: "🎵", song: "🎶", dance: "💃", food: "🍔", eat: "🍔", pizza: "🍕", coffee: "☕", tea: "🍵",
  sleep: "😴", tired: "😴", time: "⏰", clock: "⏰", phone: "📱", call: "📞", video: "🎬", camera: "📸", photo: "📸", book: "📚",
  learn: "📚", study: "📚", school: "🏫", work: "💼", job: "💼", home: "🏠", world: "🌍", travel: "✈️", car: "🚗", sun: "☀️",
  rain: "🌧️", star: "⭐", hundred: "💯", perfect: "💯", yes: "✅", done: "✅", no: "❌", wrong: "❌", stop: "🛑", warning: "⚠️",
  question: "❓", why: "❓", angry: "😡", kiss: "😘", baby: "👶", dog: "🐶", cat: "🐱", subscribe: "🔔", like: "👍", thanks: "🙏",
  thank: "🙏", please: "🙏", hello: "👋", hi: "👋", bye: "👋", chai: "☕", paisa: "💰", pyaar: "❤️", dil: "❤️", khana: "🍛",
};

function keyOf(token: string): string {
  return token.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** The emoji for one word, trying its plain form for plurals and -ing / -ed endings. */
export function emojiFor(token: string): string | undefined {
  const k = keyOf(token);
  if (!k) return undefined;
  const tries = [k];
  if (k.endsWith("ies")) tries.push(`${k.slice(0, -3)}y`);
  if (k.endsWith("es")) tries.push(k.slice(0, -2));
  if (k.endsWith("s")) tries.push(k.slice(0, -1));
  if (k.endsWith("ing")) tries.push(k.slice(0, -3), `${k.slice(0, -3)}e`);
  if (k.endsWith("ed")) tries.push(k.slice(0, -2), k.slice(0, -1));
  for (const t of tries) if (t.length > 1 && EMOJI_WORDS[t]) return EMOJI_WORDS[t];
  return undefined;
}

const HAS_EMOJI = /\p{Extended_Pictographic}/u;

/**
 * `text` with one emoji after its last word that has one, or unchanged when
 * none fits or the caption already has an emoji. Spacing is kept as typed.
 */
export function emojify(text: string): string {
  if (HAS_EMOJI.test(text)) return text;
  const parts = text.split(/(\s+)/);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]!;
    if (!p.trim()) continue;
    const e = emojiFor(p);
    if (e) {
      parts[i] = p + e;
      return parts.join("");
    }
  }
  return text;
}

/** The caption changes for one track, ready for setTitles. Word counts never change. */
export function emojiEdits(view: ProjectView, trackId: string): [string, TitleStyle][] {
  const track = view.tracks.find((t) => t.id === trackId);
  const out: [string, TitleStyle][] = [];
  for (const c of track?.clips ?? []) {
    if (!c.title) continue;
    const text = emojify(c.title.text);
    if (text !== c.title.text && wordsOf(text).length === wordsOf(c.title.text).length) out.push([c.id, { ...c.title, text }]);
  }
  return out;
}

/** Add emojis to a caption track's captions; says how many changed. */
export function addCaptionEmoji(trackId: string): number {
  const { session } = useProject.getState();
  const view = session?.view();
  if (!session || !view) return 0;
  const edits = emojiEdits(view, trackId);
  if (!edits.length) {
    useProject.setState({ notice: "No caption has a word with a fitting emoji (or they already have emojis)" });
    return 0;
  }
  try {
    session.setTitles(edits, "Add emojis");
    useProject.setState({ notice: `Added emojis to ${edits.length} caption${edits.length === 1 ? "" : "s"}` });
  } catch (e) {
    useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
    return 0;
  }
  return edits.length;
}
