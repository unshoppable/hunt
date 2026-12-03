/** The longest a Shift press of "double shift" is held; a longer one is Shift held for typing or a click. */
export const SHIFT_TAP_MS = 250;
/** The longest pause between the release of the first Shift tap and the second press. */
export const SHIFT_TAP_GAP_MS = 300;

/** How far a "double shift" has come: the Shift key that is down since `downAt`, or that ended a tap at `tappedAt`. */
export type DoubleShiftState = { code: string; downAt: number | null; tappedAt: number | null } | null;

export type DoubleShiftInput =
  /** A plain Shift press (no other modifier held, no key repeat) of the key `code` (`ShiftLeft` or `ShiftRight`). */
  | { type: "shiftDown"; code: string; at: number }
  | { type: "shiftUp"; code: string; at: number }
  /** Anything else the user did: another key, a mouse button, the window losing the focus. */
  | { type: "other" };

/**
 * The next state of a "double shift" after `input`, and whether it completed one: the same Shift key tapped twice,
 * each tap shorter than SHIFT_TAP_MS, the second press within SHIFT_TAP_GAP_MS of the first release, with nothing in
 * between. So Shift held for a capital letter or a ⇧click, and the two Shift keys pressed in turn, are none.
 */
export function nextDoubleShift(state: DoubleShiftState, input: DoubleShiftInput): { state: DoubleShiftState; isTriggered: boolean } {
  if (input.type === "other") return { state: null, isTriggered: false };
  if (input.type === "shiftDown") {
    const isSecondTap = state?.tappedAt != null && state.code === input.code && input.at - state.tappedAt < SHIFT_TAP_GAP_MS;
    return isSecondTap ? { state: null, isTriggered: true } : { state: { code: input.code, downAt: input.at, tappedAt: null }, isTriggered: false };
  }
  const isTap = state?.downAt != null && state.code === input.code && input.at - state.downAt < SHIFT_TAP_MS;
  return { state: isTap ? { code: input.code, downAt: null, tappedAt: input.at } : null, isTriggered: false };
}
