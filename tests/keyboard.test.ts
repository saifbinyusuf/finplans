import { describe, expect, it } from "vitest";
import {
  computeKeyboardMetrics,
  computeScrollTargetTop,
  shouldResetBaseline
} from "../src/logic/keyboard";

describe("computeKeyboardMetrics", () => {
  it("reports resting state when unfocused and unshrunk", () => {
    const m = computeKeyboardMetrics({
      baselineHeight: 800,
      innerHeight: 800,
      vvHeight: 800,
      vvOffsetTop: 0,
      containerBottom: 800,
      hasTextFocus: false,
      keyboardSeenOpen: false
    });
    expect(m).toEqual({
      baselineHeight: 800,
      visibleHeight: 800,
      keyboardHeight: 0,
      overlayInset: 0,
      measured: false,
      isOpen: false,
      keyboardSeenOpen: false
    });
  });

  it("handles adjustResize where layout viewport and container both shrink", () => {
    const m = computeKeyboardMetrics({
      baselineHeight: 800,
      innerHeight: 480,
      vvHeight: 480,
      vvOffsetTop: 0,
      containerBottom: 480,
      hasTextFocus: true,
      keyboardSeenOpen: false
    });
    expect(m.measured).toBe(true);
    expect(m.isOpen).toBe(true);
    expect(m.keyboardHeight).toBe(320);
    expect(m.overlayInset).toBe(0);
    expect(m.visibleHeight).toBe(480);
    expect(m.keyboardSeenOpen).toBe(true);
  });

  it("handles adjustResize with an unshrunk container bottom", () => {
    const m = computeKeyboardMetrics({
      baselineHeight: 800,
      innerHeight: 480,
      vvHeight: 480,
      vvOffsetTop: 0,
      containerBottom: 800,
      hasTextFocus: true,
      keyboardSeenOpen: false
    });
    expect(m.measured).toBe(true);
    expect(m.keyboardHeight).toBe(320);
    expect(m.overlayInset).toBe(320);
  });

  it("handles resizes-visual overlay where innerHeight stays unchanged", () => {
    const m = computeKeyboardMetrics({
      baselineHeight: 800,
      innerHeight: 800,
      vvHeight: 480,
      vvOffsetTop: 0,
      containerBottom: 800,
      hasTextFocus: true,
      keyboardSeenOpen: false
    });
    expect(m.measured).toBe(true);
    expect(m.isOpen).toBe(true);
    expect(m.keyboardHeight).toBe(320);
    expect(m.overlayInset).toBe(320);
  });

  it("accounts for a panned visual viewport offsetTop", () => {
    const m = computeKeyboardMetrics({
      baselineHeight: 800,
      innerHeight: 800,
      vvHeight: 480,
      vvOffsetTop: 90,
      containerBottom: 800,
      hasTextFocus: true,
      keyboardSeenOpen: false
    });
    expect(m.measured).toBe(true);
    expect(m.keyboardHeight).toBe(320);
    expect(m.overlayInset).toBe(230);
  });

  it("uses containerBottom correctly when view sits below a top header", () => {
    const m = computeKeyboardMetrics({
      baselineHeight: 800,
      innerHeight: 800,
      vvHeight: 480,
      vvOffsetTop: 0,
      containerBottom: 800,
      hasTextFocus: true,
      keyboardSeenOpen: false
    });
    expect(m.overlayInset).toBe(320);
  });

  it("enters unmeasured open state on adjustPan when input is focused", () => {
    const m = computeKeyboardMetrics({
      baselineHeight: 800,
      innerHeight: 800,
      vvHeight: 800,
      vvOffsetTop: 0,
      containerBottom: 800,
      hasTextFocus: true,
      keyboardSeenOpen: false
    });
    expect(m.measured).toBe(false);
    expect(m.isOpen).toBe(true);
    expect(m.keyboardHeight).toBe(0);
    expect(m.overlayInset).toBe(0);
    expect(m.keyboardSeenOpen).toBe(false);
  });

  it("ignores small viewport shrink below threshold when unfocused", () => {
    const m = computeKeyboardMetrics({
      baselineHeight: 800,
      innerHeight: 740,
      vvHeight: 740,
      vvOffsetTop: 0,
      containerBottom: 740,
      hasTextFocus: false,
      keyboardSeenOpen: false
    });
    expect(m.measured).toBe(false);
    expect(m.isOpen).toBe(false);
    expect(m.keyboardHeight).toBe(0);
  });

  it("closes when keyboard returns to full height after being seen open, even if focused", () => {
    const m = computeKeyboardMetrics({
      baselineHeight: 800,
      innerHeight: 800,
      vvHeight: 800,
      vvOffsetTop: 0,
      containerBottom: 800,
      hasTextFocus: true,
      keyboardSeenOpen: true
    });
    expect(m.measured).toBe(false);
    expect(m.isOpen).toBe(false);
    expect(m.keyboardSeenOpen).toBe(false);
  });

  it("reports closed when focus is lost and viewport is unshrunk", () => {
    const m = computeKeyboardMetrics({
      baselineHeight: 800,
      innerHeight: 800,
      vvHeight: 800,
      vvOffsetTop: 0,
      containerBottom: 800,
      hasTextFocus: false,
      keyboardSeenOpen: false
    });
    expect(m.isOpen).toBe(false);
  });

  it("keeps isOpen false when unfocused even if viewport shrunk past threshold", () => {
    const m = computeKeyboardMetrics({
      baselineHeight: 800,
      innerHeight: 480,
      vvHeight: 480,
      vvOffsetTop: 0,
      containerBottom: 480,
      hasTextFocus: false,
      keyboardSeenOpen: false
    });
    expect(m.measured).toBe(true);
    expect(m.isOpen).toBe(false);
    expect(m.keyboardSeenOpen).toBe(false);
  });
});

describe("shouldResetBaseline", () => {
  it("returns false for initial width assignment", () => {
    expect(shouldResetBaseline(0, 390)).toBe(false);
  });

  it("returns false for small width jitter", () => {
    expect(shouldResetBaseline(390, 395)).toBe(false);
  });

  it("returns true for orientation changes in either direction", () => {
    expect(shouldResetBaseline(390, 844)).toBe(true);
    expect(shouldResetBaseline(844, 390)).toBe(true);
  });
});

describe("computeScrollTargetTop", () => {
  it("returns null when target is already fully visible", () => {
    expect(
      computeScrollTargetTop({
        scrollTop: 100,
        containerTop: 50,
        containerBottom: 700,
        visibleTop: 0,
        visibleBottom: 480,
        targetTop: 120,
        targetBottom: 200,
        margin: 16
      })
    ).toBeNull();
  });

  it("scrolls down by exact delta plus margin when below visibleBottom", () => {
    expect(
      computeScrollTargetTop({
        scrollTop: 100,
        containerTop: 50,
        containerBottom: 700,
        visibleTop: 0,
        visibleBottom: 480,
        targetTop: 430,
        targetBottom: 510,
        margin: 16
      })
    ).toBe(146);
  });

  it("scrolls up clamped to >= 0 when above visibleTop", () => {
    expect(
      computeScrollTargetTop({
        scrollTop: 10,
        containerTop: 50,
        containerBottom: 700,
        visibleTop: 0,
        visibleBottom: 480,
        targetTop: 30,
        targetBottom: 90,
        margin: 16
      })
    ).toBe(0);
  });

  it("aligns target top to viewTop when target is taller than visible window", () => {
    expect(
      computeScrollTargetTop({
        scrollTop: 50,
        containerTop: 50,
        containerBottom: 700,
        visibleTop: 0,
        visibleBottom: 200,
        targetTop: 100,
        targetBottom: 320,
        margin: 16
      })
    ).toBe(84);
  });

  it("scrolls Note field clear of the bottom of a shrunk fallback modal body", () => {
    expect(
      computeScrollTargetTop({
        scrollTop: 0,
        containerTop: 104,
        containerBottom: 320,
        visibleTop: 0,
        visibleBottom: 320,
        targetTop: 310,
        targetBottom: 374,
        margin: 16
      })
    ).toBe(70);
  });

  it("scrolls incrementally further when decimal-to-QWERTY jump lowers visibleBottom", () => {
    expect(
      computeScrollTargetTop({
        scrollTop: 70,
        containerTop: 104,
        containerBottom: 390,
        visibleTop: 0,
        visibleBottom: 340,
        targetTop: 300,
        targetBottom: 364,
        margin: 16
      })
    ).toBe(110);
  });
});
