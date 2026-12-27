import { describe, expect, it } from "vitest";
import { loopDrift, loopLead } from "./seamlessLoop";

describe("theme video loop", () => {
  it("starts the next round up to a second before the picture ends", () => {
    expect(loopLead(180)).toBe(1);
    expect(loopLead(3)).toBe(0.75);
  });
  it("leaves very short clips and unknown lengths to the browser", () => {
    expect(loopLead(1)).toBe(0);
    expect(loopLead(0)).toBe(0);
    expect(loopLead(Infinity)).toBe(0);
    expect(loopLead(NaN)).toBe(0);
  });
  it("sees the end and the start of a round as close together", () => {
    // Browser loop: 0.2 s follows 119.9 s.
    expect(loopDrift(0.2, 119.9, 120)).toBeCloseTo(0.3);
    // Own loop: the next round starts one second before the picture ends.
    expect(loopDrift(0.1, 119.2, 122, 120)).toBeCloseTo(0.1);
    expect(loopDrift(119.2, 0.1, 122, 120)).toBeCloseTo(0.1);
  });
  it("still sees players that are really apart", () => {
    expect(loopDrift(10, 60, 120, 119)).toBe(50);
    expect(loopDrift(10, 14, Infinity)).toBe(4);
  });
});
