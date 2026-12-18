// Makes an Ed25519 key pair for signing the Console's config and model feeds.
//   node apps/console/scripts/config-key.mjs
// Put the private key in the Worker secret CONFIG_SIGNING_KEY and the public
// key in the Editor (VITE_CONFIG_PUBLIC_KEY at build time). Keep the private
// key out of the repository.
const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
const b64 = (buf) => Buffer.from(buf).toString("base64");
console.log(`CONFIG_SIGNING_KEY (secret): ${b64(await crypto.subtle.exportKey("pkcs8", privateKey))}`);
console.log(`VITE_CONFIG_PUBLIC_KEY (public): ${b64(await crypto.subtle.exportKey("raw", publicKey))}`);
