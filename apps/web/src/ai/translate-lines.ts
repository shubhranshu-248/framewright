/** One translation model call: texts in, one result per text. */
export type Translate = (texts: string[], opts: { max_new_tokens: number }) => Promise<{ translation_text: string }[]>;

/**
 * Translate each line on its own. Laptop bench 13 Dec: OPUS-MT run on 8
 * lines at once added garbage to the end of 85 of 100 Hindi lines (repeats,
 * "the the the", "??????"); one line at a time every line was clean and it
 * was no slower. Empty lines stay empty and are not sent.
 */
export async function translateLines(mt: Translate, texts: readonly string[], onLine: () => void): Promise<string[]> {
  const out: string[] = [];
  for (const t of texts) {
    if (!t.trim()) out.push("");
    else {
      const got = await mt([t], { max_new_tokens: 256 });
      out.push((got[0]?.translation_text ?? "").trim());
    }
    onLine();
  }
  return out;
}
