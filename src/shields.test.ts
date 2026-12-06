import { it, expect } from "vitest";
import {
  allocations,
  reallocate,
  quadrantLayout,
  shieldFace,
  SHIELD_FACES,
} from "./shields";
it("rebalance preserves exactly one total pool and reset returns equal quarters", () => {
  const initial = allocations({});
  const next = reallocate(initial, "AFT", 0.7);
  expect(next.AFT).toBe(0.7);
  expect(SHIELD_FACES.reduce((v, n) => v + next[n], 0)).toBeCloseTo(1);
  expect(next.FRONT).toBeCloseTo(0.1);
  expect(allocations({})).toEqual({
    FRONT: 0.25,
    AFT: 0.25,
    PORT: 0.25,
    STARBOARD: 0.25,
  });
});
it("sourced bubble uses one pool and explicit quadrants are available", () => {
  expect(quadrantLayout({ shield: { face_type: "Bubble" } }, {})).toBe(false);
  expect(quadrantLayout({ shield: { face_type: "Quadrant" } }, {})).toBe(true);
  expect(
    quadrantLayout(
      { shield: { face_type: "Bubble" } },
      { shield_layout: "QUADRANT" },
    ),
  ).toBe(true);
});
it("local front aft port starboard and vertical hit classification", () => {
  expect(shieldFace([0, 0, -1])).toBe("FRONT");
  expect(shieldFace([0, 0, 1])).toBe("AFT");
  expect(shieldFace([-1, 0, 0])).toBe("PORT");
  expect(shieldFace([1, 0, 0])).toBe("STARBOARD");
  expect(shieldFace([0, 1, 0], [0, 0, 5])).toBe("AFT");
});
