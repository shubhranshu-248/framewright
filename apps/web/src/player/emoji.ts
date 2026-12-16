/**
 * Emoji for titles. Canvas text falls back font by font, so the colour
 * emoji fonts of Windows, macOS and Linux go after the text fonts: digits
 * and letters stay in the title font, emoji come out in colour.
 */
export const EMOJI_FONTS = `"Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji"`;

/** The picker's emoji, grouped the way creators reach for them. */
export const EMOJI_GROUPS: readonly { name: string; emoji: readonly string[] }[] = [
  { name: "Faces", emoji: ["😀", "😂", "🤣", "😍", "🥰", "😎", "🤩", "🥳", "😮", "😱", "🤯", "😭", "😡", "🤔", "🙄", "😴", "🤫", "🫣"] },
  { name: "Hands", emoji: ["👍", "👎", "👏", "🙌", "🙏", "💪", "👉", "👇", "👀", "✌️", "🤝", "🫶"] },
  { name: "Hearts", emoji: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "💔", "💯"] },
  { name: "Things", emoji: ["🔥", "✨", "⭐", "⚡", "💥", "🎉", "🎁", "🏆", "🎬", "🎥", "📸", "🎵", "🎧", "💡", "📌", "💰", "🚀", "⏰"] },
  { name: "Signs", emoji: ["✅", "❌", "⚠️", "❓", "❗", "➡️", "⬆️", "⬇️", "🔴", "🟢", "🆕", "🔔"] },
  { name: "Places", emoji: ["🌍", "🏖️", "🏔️", "🌅", "🌙", "☀️", "🌧️", "❄️", "🍕", "☕", "🍰", "✈️"] },
];

/** Put `emoji` into `text` in place of the selection `from`..`to`; returns the new text and caret. */
export function insertEmoji(text: string, emoji: string, from = text.length, to = from): { text: string; caret: number } {
  const a = Math.max(0, Math.min(from, text.length));
  const b = Math.max(a, Math.min(to, text.length));
  return { text: text.slice(0, a) + emoji + text.slice(b), caret: a + emoji.length };
}
