import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PreferencesDialog, usePreferences } from "./Preferences";
import { usePolicy } from "../platform/policy";
import { usePrefs } from "../platform/prefs";

afterEach(cleanup);
beforeEach(() => {
  // jsdom has no modal dialogs: open it in place.
  HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
    this.open = true;
  };
  localStorage.clear();
  usePolicy.setState({ policy: {}, loaded: true });
  usePrefs.getState().set({ crashReports: false, usageCounts: false });
});

describe("preferences", () => {
  it("open on Privacy with both reports off, and switch one on", () => {
    render(<PreferencesDialog />);
    act(() => usePreferences.getState().set(true, "privacy"));
    const crash = screen.getByRole("switch", { name: /Send crash reports/ });
    expect((crash as HTMLInputElement).checked).toBe(false);
    fireEvent.click(crash);
    expect(usePrefs.getState().crashReports).toBe(true);
    expect(JSON.parse(localStorage.getItem("fw.platform") ?? "{}").crashReports).toBe(true);
  });

  it("show the exact sample that would be sent", () => {
    render(<PreferencesDialog />);
    act(() => usePreferences.getState().set(true, "privacy"));
    fireEvent.click(screen.getAllByRole("button", { name: "Show what is sent" })[0]!);
    expect(screen.getByLabelText("Sample crash report").textContent).toContain('"version"');
  });

  it("lock a setting the organisation's policy sets", () => {
    usePolicy.setState({ policy: { usageCounts: "off" } });
    render(<PreferencesDialog />);
    act(() => usePreferences.getState().set(true, "privacy"));
    expect((screen.getByRole("switch", { name: /usage counts/ }) as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText("Managed")).toBeTruthy();
  });

  it("open on General and switch to the light theme", () => {
    render(<PreferencesDialog />);
    act(() => usePreferences.getState().set(true, "general"));
    fireEvent.click(screen.getByRole("radio", { name: /Light/ }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(screen.getByRole("radio", { name: /Light/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("move between sections", () => {
    render(<PreferencesDialog />);
    act(() => usePreferences.getState().set(true, "privacy"));
    fireEvent.click(screen.getByRole("button", { name: "Updates" }));
    expect(screen.getByRole("heading", { name: "Updates" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "About" }));
    expect(screen.getByText("None. Every setting is yours.")).toBeTruthy();
  });
});
