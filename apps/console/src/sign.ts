/**
 * Signs the public JSON the Editor reads (remote config, model registry) with
 * Ed25519. The private key is a Worker secret (CONFIG_SIGNING_KEY, PKCS#8 in
 * base64); the Editor holds the public key. Without the secret the feeds are
 * served unsigned and the Editor ignores them, falling back to its defaults.
 */
const b64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s: string) => Uint8Array.from(atob(s.trim()), (c) => c.charCodeAt(0));

let cached: { secret: string; key: CryptoKey } | null = null;

async function privateKey(secret: string): Promise<CryptoKey> {
  if (cached?.secret === secret) return cached.key;
  const key = await crypto.subtle.importKey("pkcs8", unb64(secret), { name: "Ed25519" }, false, ["sign"]);
  cached = { secret, key };
  return key;
}

/** Base64 signature of the exact body bytes, or null when no key is set. */
export async function signBody(body: string, secret: string | undefined): Promise<string | null> {
  if (!secret) return null;
  const sig = await crypto.subtle.sign({ name: "Ed25519" }, await privateKey(secret), new TextEncoder().encode(body));
  return b64(sig);
}

export async function verifyBody(body: string, signature: string, publicKeyB64: string): Promise<boolean> {
  const key = await crypto.subtle.importKey("raw", unb64(publicKeyB64), { name: "Ed25519" }, false, ["verify"]);
  return crypto.subtle.verify({ name: "Ed25519" }, key, unb64(signature), new TextEncoder().encode(body));
}
