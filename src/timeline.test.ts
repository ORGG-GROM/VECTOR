import { expect, it } from "vitest";
import {
  lastVisibleTime,
  cursorX,
  nearestShot,
  stepPath,
  distortionAt,
  distortionPath,
} from "./timeline";
import { isCoreComponent } from "./components";
it("maps cursor through letterboxing, scroll offset and display scaling", () => {
  expect(
    cursorX(415, 200, { a: 0.5, b: 0, c: 0, d: 0.5, e: 400, f: 150 }),
  ).toBe(30);
  expect(
    cursorX(740, 200, { a: 0.5, b: 0, c: 0, d: 0.5, e: 400, f: 150 }),
  ).toBe(680);
});
it("draws discrete losses and preserves simultaneous projectiles on shot axis", () => {
  const shots = [
    { shot: 1, time: 0, hp: 80 },
    { shot: 2, time: 0, hp: 60 },
    { shot: 3, time: 1, hp: null },
  ];
  expect(stepPath(shots, "hp", 100, "projectile", 2)).toContain("H680 V50");
  expect(stepPath(shots, "hp", 100, "projectile", 2)).not.toContain("L");
  expect(nearestShot(shots, "projectile", 1.1)).toBe(0);
  expect(nearestShot(shots, "projectile", 1.9)).toBe(1);
});
it("only shows requested core equipment and actual guns", () => {
  for (const type of [
    "Door",
    "PowerPlant",
    "Shield",
    "Cooler",
    "QuantumDrive",
    "JumpDrive",
    "WeaponGun",
    "Turret",
    "MissileLauncher",
    "Radar",
    "Relay",
  ])
    expect(isCoreComponent({ type })).toBe(true);
  for (const type of [
    "Seat",
    "Missile",
    "DoorController",
    "Misc",
    "LifeSupportGenerator",
    "WeaponDefensive",
  ])
    expect(isCoreComponent({ type })).toBe(false);
});

it("distortion inspection preserves instant hits, decay and shutdown recovery", () => {
  const events = [
    { time: 0, charge: 0, shutdown: false },
    { time: 2, charge: 1000, shutdown: true },
    { time: 5, charge: 1000, shutdown: true },
    { time: 15, charge: 0, shutdown: true },
    { time: 20, charge: 0, shutdown: false },
  ];
  expect(distortionAt(events, 1)).toEqual({ charge: 0, shutdown: false });
  expect(distortionAt(events, 10)).toEqual({ charge: 500, shutdown: true });
  expect(distortionAt(events, 20).shutdown).toBe(false);
  expect(distortionPath(events, 20, 1000)).toContain("H95 V10");
});

it("shrinks the visible time axis when a later-running curve is hidden", () => {
  const shots = [
    { time: 0, component_after: 100, hull_after: 90 },
    { time: 2, component_after: 0, hull_after: 80 },
    { time: 9, component_after: 0, hull_after: 0 },
    { time: 60, component_after: 0, hull_after: 0 },
  ];
  expect(
    lastVisibleTime(
      shots,
      [],
      [
        { key: "component_after", initial: 100 },
        { key: "hull_after", initial: 100 },
      ],
      false,
    ),
  ).toBe(9);
  expect(
    lastVisibleTime(
      shots,
      [],
      [{ key: "component_after", initial: 100 }],
      false,
    ),
  ).toBe(2);
  expect(stepPath(shots, "component_after", 100, "time", 2)).not.toContain(
    "H2955",
  );
});
it("keeps distortion recovery but excludes unchanged horizon events", () => {
  const events = [
    { time: 0, charge: 0, shutdown: false },
    { time: 5, charge: 100, shutdown: true },
    { time: 10, charge: 0, shutdown: true },
    { time: 12, charge: 0, shutdown: false },
    { time: 60, charge: 0, shutdown: false },
  ];
  expect(lastVisibleTime([{ time: 5 }], events, [], true)).toBe(12);
  expect(lastVisibleTime([{ time: 5 }], events, [], false)).toBe(5);
  expect(distortionPath(events, 12, 100)).not.toContain("3280");
});
it("bounds empty or static visible data without inventing horizon activity", () => {
  expect(lastVisibleTime([], [], [], false)).toBe(0.001);
  expect(
    lastVisibleTime(
      [
        { time: 26, hp: 100 },
        { time: 60, hp: 100 },
      ],
      [],
      [{ key: "hp", initial: 100 }],
      false,
    ),
  ).toBe(26);
});
