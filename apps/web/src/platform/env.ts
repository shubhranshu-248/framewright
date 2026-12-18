/**
 * Addresses and keys for the optional platform services. All of them come
 * from build-time variables and are empty until the Console is deployed;
 * with them empty, Framewright sends nothing and uses built-in defaults.
 */
const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

export const APP_VERSION: string = env.VITE_APP_VERSION || "0.0.0";
/** Console base address, like https://console.example.com. Empty: no platform calls at all. */
export const CONSOLE_URL: string = (env.VITE_CONSOLE_URL || "").replace(/\/$/, "");
/** Ed25519 public key (raw, base64) that signs remote config and the model registry. */
export const CONFIG_PUBLIC_KEY: string = env.VITE_CONFIG_PUBLIC_KEY || "";

export const CHANNELS = ["stable", "beta", "nightly"] as const;
export type Channel = (typeof CHANNELS)[number];

/** The channel this build was made for; the user can move to a less stable one. */
export const BUILD_CHANNEL: Channel = (CHANNELS as readonly string[]).includes(env.VITE_CHANNEL ?? "") ? (env.VITE_CHANNEL as Channel) : "stable";

export const isDesktop = (): boolean => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
