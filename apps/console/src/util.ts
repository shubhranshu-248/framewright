import { ConsoleError } from "./releases";

export const nowIso = (now = new Date()) => now.toISOString();

export function str(v: unknown, field: string, opts: { max?: number; min?: number; optional?: boolean } = {}): string {
  if (v === undefined || v === null || v === "") {
    if (opts.optional) return "";
    throw new ConsoleError(`${field} is missing`);
  }
  if (typeof v !== "string") throw new ConsoleError(`${field} must be text`);
  const s = v.trim();
  if (opts.min && s.length < opts.min) throw new ConsoleError(`${field} is too short`);
  if (s.length > (opts.max ?? 500)) throw new ConsoleError(`${field} is too long (at most ${opts.max ?? 500} characters)`);
  return s;
}

export function int(v: unknown, field: string, min: number, max: number): number {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new ConsoleError(`${field} must be a whole number from ${min} to ${max}`);
  return v;
}

export function bool(v: unknown, field: string): boolean {
  if (typeof v !== "boolean") throw new ConsoleError(`${field} must be true or false`);
  return v;
}

export function oneOf<T extends string>(v: unknown, field: string, options: readonly T[]): T {
  if (typeof v !== "string" || !(options as readonly string[]).includes(v)) throw new ConsoleError(`${field} must be one of ${options.join(", ")}`);
  return v as T;
}

export function httpsUrl(v: unknown, field: string, optional = false): string {
  const s = str(v, field, { max: 1000, optional });
  if (!s) return s;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new ConsoleError(`${field} is not a web address`);
  }
  if (u.protocol !== "https:") throw new ConsoleError(`${field} must start with https://`);
  return u.toString();
}

export function strList(v: unknown, field: string, max = 20): string[] {
  if (!Array.isArray(v) || v.length > max || v.some((x) => typeof x !== "string" || x.length > 60)) throw new ConsoleError(`${field} must be a list of short words`);
  return [...new Set(v.map((x: string) => x.trim()).filter(Boolean))];
}

export const parseJson = <T>(s: string, fallback: T): T => {
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
};

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const ID = /^[a-z0-9][a-z0-9._-]{1,63}$/;
export function id(v: unknown, field: string): string {
  const s = str(v, field, { max: 64 });
  if (!ID.test(s)) throw new ConsoleError(`${field} must be lowercase letters, digits, dots, dashes or underscores`);
  return s;
}
