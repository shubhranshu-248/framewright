/**
 * Text plumbing for voice-over: split typed text into sentences (each one
 * spoken in a run of its own, with a short pause after), and cut a
 * sentence's phonemes at spaces when they would go past the model's limit.
 */

/** Sentences and lines, trimmed, without empty ones. */
export function sentencesOf(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\n+/)) {
    const parts = line.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*|$)/g) ?? [];
    for (const p of parts) {
      const t = p.trim();
      if (t) out.push(t);
    }
  }
  return out;
}

/** Phoneme characters to token ids, skipping any the model does not know. */
export function tokensOf(phonemes: string, vocab: Readonly<Record<string, number>>): number[] {
  const out: number[] = [];
  for (const ch of phonemes) {
    const id = vocab[ch];
    if (id !== undefined) out.push(id);
  }
  return out;
}

/** Phonemes cut into pieces of at most `max` tokens, at spaces where possible. */
export function piecesOf(phonemes: string, vocab: Readonly<Record<string, number>>, max: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const word of phonemes.split(/(?<= )/)) {
    const next = cur + word;
    if (cur && tokensOf(next, vocab).length > max) {
      out.push(cur.trim());
      cur = word;
    } else cur = next;
    // A single word past the limit (never in practice): cut it hard.
    while (tokensOf(cur, vocab).length > max) {
      const chars = [...cur];
      out.push(chars.slice(0, max).join(""));
      cur = chars.slice(max).join("");
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
