/**
 * Cloudflare Access sits in front of the Console and adds a signed JWT
 * (Cf-Access-Jwt-Assertion) to every request it lets through. The Worker
 * still checks it, so a request that reaches the Worker some other way gets
 * nothing: signature (RS256, keys from the team's certs endpoint), audience,
 * issuer and expiry, then the email against the role lists.
 */
export type Role = "owner" | "moderator";

export interface AccessEnv {
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  OWNER_EMAILS: string;
  MODERATOR_EMAILS: string;
}

export interface Identity {
  email: string;
  role: Role;
}

interface Jwk extends JsonWebKey {
  kid: string;
}

let keyCache: { team: string; at: number; keys: Jwk[] } | null = null;

async function keys(team: string, fetchFn: typeof fetch, now: number): Promise<Jwk[]> {
  if (keyCache && keyCache.team === team && now - keyCache.at < 3600_000) return keyCache.keys;
  const res = await fetchFn(`https://${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access certs: HTTP ${res.status}`);
  const body = (await res.json()) as { keys: Jwk[] };
  keyCache = { team, at: now, keys: body.keys };
  return body.keys;
}

function b64url(s: string): Uint8Array<ArrayBuffer> {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "="));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

function list(s: string): string[] {
  return s
    .split(",")
    .map((x) => x.trim().toLowerCase())
    .filter(Boolean);
}

export function roleOf(email: string, env: Pick<AccessEnv, "OWNER_EMAILS" | "MODERATOR_EMAILS">): Role | null {
  const e = email.toLowerCase();
  if (list(env.OWNER_EMAILS).includes(e)) return "owner";
  if (list(env.MODERATOR_EMAILS).includes(e)) return "moderator";
  return null;
}

/** The signed-in person, or null when the token is missing, wrong or not on a role list. */
export async function identify(req: Request, env: AccessEnv, fetchFn: typeof fetch = fetch, now = Date.now()): Promise<Identity | null> {
  const token = req.headers.get("Cf-Access-Jwt-Assertion");
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, s] = parts as [string, string, string];
  let header: { kid?: string; alg?: string };
  let payload: { aud?: string | string[]; iss?: string; exp?: number; nbf?: number; email?: string };
  try {
    header = JSON.parse(new TextDecoder().decode(b64url(h)));
    payload = JSON.parse(new TextDecoder().decode(b64url(p)));
  } catch {
    return null;
  }
  if (header.alg !== "RS256") return null;
  const jwk = (await keys(env.ACCESS_TEAM_DOMAIN, fetchFn, now)).find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64url(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) return null;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  const secs = now / 1000;
  if (!aud.includes(env.ACCESS_AUD)) return null;
  if (payload.iss !== `https://${env.ACCESS_TEAM_DOMAIN}`) return null;
  if (typeof payload.exp !== "number" || payload.exp < secs) return null;
  if (typeof payload.nbf === "number" && payload.nbf > secs + 60) return null;
  if (!payload.email) return null;
  const role = roleOf(payload.email, env);
  return role ? { email: payload.email, role } : null;
}

/** For tests: forget cached keys. */
export function resetKeyCache(): void {
  keyCache = null;
}
