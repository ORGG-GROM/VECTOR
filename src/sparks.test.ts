import { expect, it } from "vitest";
import { moveSpark } from "./sparks";
const button = { left: 100, top: 50, right: 160, bottom: 90 };
it("bounces a fast spark off a button instead of tunnelling across it", () => {
  const p = { x: 0, y: 70, vx: 2000, vy: 0 };
  expect(moveSpark(p, 0.1, [button])).toBe(1);
  expect(p.vx).toBeLessThan(0);
  expect(p.x).toBeLessThan(100);
});
it("bounces vertically off the top of a control", () => {
  const p = { x: 130, y: 0, vx: 0, vy: 1000 };
  expect(moveSpark(p, 0.08, [button])).toBe(1);
  expect(p.vy).toBeLessThan(0);
  expect(p.y).toBeLessThan(50);
});
it("leaves a ray passing alongside a button unimpeded", () => {
  const p = { x: 0, y: 49, vx: 2000, vy: 0 };
  expect(moveSpark(p, 0.1, [button])).toBe(0);
  expect(p.x).toBe(200);
  expect(p.vx).toBe(2000);
});
it("handles a second collision in the same frame without sticking", () => {
  const p = { x: 80, y: 70, vx: 2000, vy: 0 };
  const wall = { left: 0, top: 50, right: 40, bottom: 90 };
  expect(moveSpark(p, 0.07, [button, wall])).toBe(2);
  expect(p.x).toBeGreaterThan(40);
  expect(p.x).toBeLessThan(100);
  expect(p.vx).toBeGreaterThan(0);
});
