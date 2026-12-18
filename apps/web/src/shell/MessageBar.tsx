import { AlertTriangle, Info, X } from "lucide-react";
import { markSeen, unseenMessages, useRemoteConfig } from "../platform/remote-config";

/** Only links to the project's own web addresses are shown as links. */
export function safeLink(link: string | undefined): string | null {
  if (!link) return null;
  try {
    const u = new URL(link);
    return u.protocol === "https:" ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * A short note from the Framewright team, like "A fix for exports on
 * older Intel graphics is out." Comes in the signed remote config, shows
 * once, and goes for good when closed.
 */
export function MessageBar() {
  const config = useRemoteConfig((s) => s.config);
  const msg = unseenMessages(config)[0];
  if (!msg) return null;
  const link = safeLink(msg.link);
  const warn = msg.level === "warning";
  return (
    <div className={`msgbar${warn ? " msgbar--warning" : ""}`} role="status" aria-label="Message from the Framewright team">
      {warn ? <AlertTriangle size={16} aria-hidden /> : <Info size={16} aria-hidden />}
      <span className="msgbar__text">
        {msg.text}
        {link ? (
          <>
            {" "}
            <a href={link} target="_blank" rel="noreferrer noopener">
              Read more
            </a>
          </>
        ) : null}
      </span>
      <button type="button" className="icon-btn icon-btn--sm" onClick={() => markSeen(msg.id)} aria-label="Close message" title="Close">
        <X size={14} aria-hidden />
      </button>
    </div>
  );
}
