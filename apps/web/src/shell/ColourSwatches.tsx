import { useEffect } from "react";
import { useBrandKit } from "../state/brand-kit";
import { COLOUR_LIST_ID, installColourMemory, swatches, useRecentColours } from "../state/recent-colours";

/** The shared swatch list every colour input points at (list="fw-colours"). */
export function ColourSwatches() {
  const brand = useBrandKit((s) => s.colours);
  const recent = useRecentColours((s) => s.colours);
  useEffect(() => installColourMemory(), []);
  return (
    <datalist id={COLOUR_LIST_ID}>
      {swatches(brand, recent).map((c) => (
        <option key={c} value={c} />
      ))}
    </datalist>
  );
}
