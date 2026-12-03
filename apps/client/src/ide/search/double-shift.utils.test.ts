import { describe, expect, it } from "vitest";
import { nextDoubleShift, type DoubleShiftInput } from "./double-shift.utils";

const down = (at: number, code = "ShiftLeft"): DoubleShiftInput => ({ type: "shiftDown", code, at });
const up = (at: number, code = "ShiftLeft"): DoubleShiftInput => ({ type: "shiftUp", code, at });
const other: DoubleShiftInput = { type: "other" };

/** Whether any of `inputs`, fed in order, completes a double shift. */
function triggers(inputs: DoubleShiftInput[]): boolean {
  let state: ReturnType<typeof nextDoubleShift>["state"] = null;
  return inputs.some((input) => {
    const next = nextDoubleShift(state, input);
    state = next.state;
    return next.isTriggered;
  });
}

describe("nextDoubleShift", () => {
  it("triggers on the second press of two quick taps", () => {
    expect(triggers([down(0), up(80), down(200)])).toBe(true);
  });

  it("ignores a first press that was held", () => {
    expect(triggers([down(0), up(300), down(350)])).toBe(false);
  });

  it("ignores a second press that comes late", () => {
    expect(triggers([down(0), up(80), down(400)])).toBe(false);
  });

  it("ignores anything in between: a key, a click, a blur", () => {
    expect(triggers([down(0), other, up(80), down(200)])).toBe(false);
    expect(triggers([down(0), up(80), other, down(200)])).toBe(false);
  });

  it("ignores the two Shift keys pressed in turn or together", () => {
    expect(triggers([down(0), up(80), down(200, "ShiftRight")])).toBe(false);
    expect(triggers([down(0), down(50, "ShiftRight"), up(100), up(120, "ShiftRight"), down(200)])).toBe(false);
  });

  it("starts over after a trigger, so a third tap opens nothing", () => {
    let state: ReturnType<typeof nextDoubleShift>["state"] = null;
    for (const input of [down(0), up(80), down(200)]) state = nextDoubleShift(state, input).state;
    expect(nextDoubleShift(nextDoubleShift(state, up(260)).state, down(320)).isTriggered).toBe(false);
  });
});
