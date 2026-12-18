import { Component, type ErrorInfo, type ReactNode } from "react";
import { saveNow } from "../state/project";
import { reportCrash } from "../platform/crash";
import "../styles/error-boundary.css";

interface Props {
  /** What stopped, in words: "Edit page", "Auto captions". */
  name: string;
  /** A small card over the app (dialogs) instead of filling the space. */
  compact?: boolean;
  children: ReactNode;
}

interface State {
  error: Error | null;
  stack: string;
  copied: boolean;
}

/** The text "Copy details" puts on the clipboard, for a bug report. */
export function errorDetails(name: string, error: Error, componentStack: string, at = new Date()): string {
  return [
    `Framewright: ${name} stopped`,
    `When: ${at.toISOString()}`,
    `Browser: ${typeof navigator === "undefined" ? "unknown" : navigator.userAgent}`,
    `Error: ${error.message || String(error)}`,
    "",
    (error.stack ?? "").split("\n").slice(0, 12).join("\n"),
    componentStack ? `\nComponents:${componentStack.split("\n").slice(0, 12).join("\n")}` : "",
  ]
    .join("\n")
    .trim();
}

/**
 * Keeps one part of the app from taking the rest down: when something in
 * it fails to draw, that part shows what happened with Try again, Reload and
 * Copy details, and every other page and panel keeps working. The project
 * is saved before a reload.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, stack: "", copied: false };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error: error instanceof Error ? error : new Error(String(error)), copied: false };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    this.setState({ stack: info.componentStack ?? "" });
    console.error(`[framewright] ${this.props.name} stopped`, error);
    // Only sent if "Send crash reports" is on in Preferences > Privacy.
    void reportCrash(error);
  }

  private retry = () => this.setState({ error: null, stack: "", copied: false });

  private reload = () => {
    void saveNow()
      .catch(() => {})
      .finally(() => location.reload());
  };

  private copy = () => {
    const { error, stack } = this.state;
    if (!error) return;
    void navigator.clipboard
      ?.writeText(errorDetails(this.props.name, error, stack))
      .then(() => this.setState({ copied: true }))
      .catch(() => {});
  };

  render(): ReactNode {
    const { error, copied } = this.state;
    if (!error) return this.props.children;
    const { name, compact } = this.props;
    return (
      <div className={`crash${compact ? " crash--compact" : ""}`} role="alert">
        <h2 className="crash__title">{name} stopped</h2>
        <p className="crash__text">
          Something went wrong while drawing it. Your project is safe: every change is saved as you work. Try again, or reload Framewright if it keeps
          happening.
        </p>
        <p className="crash__error">{error.message || String(error)}</p>
        <div className="crash__actions">
          <button type="button" className="btn btn-accent" onClick={this.retry}>
            Try again
          </button>
          <button type="button" className="btn" onClick={this.reload}>
            Reload Framewright
          </button>
          <button type="button" className="btn" onClick={this.copy}>
            {copied ? "Copied" : "Copy details"}
          </button>
        </div>
      </div>
    );
  }
}
