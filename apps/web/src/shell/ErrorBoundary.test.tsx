import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { ErrorBoundary, errorDetails } from "./ErrorBoundary";

afterEach(cleanup);

let broken = true;
function Fragile() {
  if (broken) throw new Error("bad frame");
  return <p>drawn</p>;
}

function Loops() {
  const [n, setN] = useState(0);
  setN(n + 1);
  return <p>{n}</p>;
}

describe("error boundary", () => {
  it("shows what stopped and keeps the rest of the app", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <div>
        <ErrorBoundary name="The Edit page">
          <Fragile />
        </ErrorBoundary>
        <p>top bar</p>
      </div>,
    );
    expect(screen.getByRole("alert").textContent).toContain("The Edit page stopped");
    expect(screen.getByText("bad frame")).toBeTruthy();
    expect(screen.getByText("top bar")).toBeTruthy();
    broken = false;
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("drawn")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("catches a render loop too", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <ErrorBoundary name="Auto captions" compact>
        <Loops />
      </ErrorBoundary>,
    );
    expect(screen.getByRole("alert").className).toContain("crash--compact");
  });

  it("writes details for a bug report", () => {
    const text = errorDetails("Projects", new Error("nope"), "\n    at ProjectsDialog", new Date("2026-12-17T00:00:00Z"));
    expect(text).toContain("Framewright: Projects stopped");
    expect(text).toContain("Error: nope");
    expect(text).toContain("2026-12-17T00:00:00.000Z");
    expect(text).toContain("at ProjectsDialog");
  });
});
