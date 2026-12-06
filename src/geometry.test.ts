import { describe, it, expect } from "vitest";
import { BoxGeometry, Ray, Vector3 } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import {
  distanceToVolume,
  buildBVH,
  samplePaths,
  traceRay,
  customPath,
  boxHit,
  frustumIntersects,
  validateScale,
  validateGeometry,
} from "./geometry";
const c = {
  id: "test",
  type: "PowerPlant",
  center: [0, 0, 0] as [number, number, number],
  rotation: [0, 0, 0] as [number, number, number],
  halfSize: [0.5, 0.5, 0.5] as [number, number, number],
  confidence: "synthetic",
  source: "test",
  game_version: "test",
};
it("a custom off-axis hull hit damages the entry without inventing a component intersection", () => {
  const g = new BoxGeometry(4, 4, 4);
  g.userData.triangleParts = Array(12).fill("structure:Body");
  const s = customPath(
    buildBVH(g),
    c,
    [],
    new Vector3(1.5, 0, -5),
    new Vector3(0, 0, 1),
    10,
  );
  expect(s.geometric_result).toBe("COMPONENT_NOT_INTERSECTED");
  expect(s.reach).toBe(false);
  expect(s.structural_part_id).toBe("structure:Body");
  const exteriorMiss = customPath(
    buildBVH(g),
    { ...c, target_class: "EXTERIOR_COMPONENT" },
    [],
    new Vector3(1.5, 0, -5),
    new Vector3(0, 0, 1),
    10,
  );
  expect(exteriorMiss.structural_part_id).toBe("structure:Body");
  expect(exteriorMiss.reach).toBe(false);
  expect(s.entry[2]).toBeCloseTo(-2);
  s.direction.forEach((v, i) => expect(v).toBeCloseTo([0, 0, -1][i]));
});
it("a fixed custom ray preserves the measured route and explosion surface distance", () => {
  const s = customPath(
    buildBVH(new BoxGeometry(4, 4, 4)),
    c,
    [],
    new Vector3(0, 0, -5),
    new Vector3(0, 0, 1),
    2,
    0,
    0,
    { inner: 1, outer: 2, emp: false, engagement: 10 },
  );
  expect(s.path).toBeCloseTo(1.5);
  expect(s.distortion_surface_distance).toBeCloseTo(1.5);
  expect(s.reach).toBe(true);
});
describe("artificial 4 m cube", () => {
  const bvh = buildBVH(new BoxGeometry(4, 4, 4));
  it("2 m reaches the component", () => {
    const s = samplePaths(bvh, c, [], 2);
    expect(s[0].reach).toBe(true);
    expect(s[0].path).toBeCloseTo(1.5, 1);
  });
  it("1 m cannot reach", () =>
    expect(samplePaths(bvh, c, [], 1).every((s) => s.reach === false)).toBe(
      true,
    ));
  it("unknown depth remains unknown", () =>
    expect(samplePaths(bvh, c, [], null)[0].reach).toBeNull());
  it("rotated OBB intersection", () =>
    expect(
      boxHit(new Ray(new Vector3(0, 0, -4), new Vector3(0, 0, 1)), {
        ...c,
        rotation: [0, Math.PI / 4, 0],
      }),
    ).not.toBeNull());
  it("off-axis frustum excludes distant components", () =>
    expect(
      frustumIntersects(new Vector3(), new Vector3(0, 0, 1), 2, 0.1, 0.2, {
        ...c,
        center: [8, 0, 1],
      }),
    ).toBe(false));
  it("intermediate enclosure obstructs all paths", () =>
    expect(
      samplePaths(bvh, c, [{ ...c, halfSize: [1, 1, 1] }], 2).every(
        (s) => s.obstructions > 0 && s.reach === false,
      ),
    ).toBe(true));
  it("counts nested hull surfaces as penetration layers, not blockers", () => {
    const layered = buildBVH(
      mergeGeometries([new BoxGeometry(4, 4, 4), new BoxGeometry(2, 2, 2)])!,
    );
    const solution = samplePaths(layered, c, [], 2)[0];
    expect(solution.path).toBeCloseTo(1.5, 1);
    expect(solution.hull_layers).toBeGreaterThanOrEqual(2);
    expect(solution.obstructions).toBe(0);
    expect(solution.geometric_result).toBe("COMPONENT_INTERSECTED");
    expect(solution.reach).toBe(true);
  });
  it("reports a ray that enters and exits before the internal component", () => {
    const solution = traceRay(
      bvh,
      { ...c, center: [-3, 0, 0] },
      [],
      new Vector3(5, 0, 0),
      new Vector3(-1, 0, 0),
      10,
    );
    expect(solution.geometric_result).toBe("EXITED_HULL_BEFORE_COMPONENT");
    expect(solution.hull_exit).not.toBeNull();
  });
  it("reports a component miss explicitly", () => {
    const solution = traceRay(
      bvh,
      c,
      [],
      new Vector3(5, 1.5, 0),
      new Vector3(-1, 0, 0),
      10,
    );
    expect(solution.geometric_result).toBe("COMPONENT_NOT_INTERSECTED");
  });
  it("distinguishes direct and occluded exterior components", () => {
    const direct = traceRay(
      bvh,
      { ...c, center: [3, 0, 0], target_class: "EXTERIOR_COMPONENT" },
      [],
      new Vector3(5, 0, 0),
      new Vector3(-1, 0, 0),
      1,
    );
    const occluded = traceRay(
      bvh,
      { ...c, center: [-3, 0, 0], target_class: "EXTERIOR_COMPONENT" },
      [],
      new Vector3(5, 0, 0),
      new Vector3(-1, 0, 0),
      1,
    );
    expect(direct.geometric_result).toBe("EXTERIOR_DIRECT");
    expect(direct.path).toBe(0);
    expect(occluded.geometric_result).toBe("COMPONENT_OCCLUDED");
  });
  it("detects a hundredfold scale mismatch", () => {
    expect(
      validateScale(
        { min: [-0.1, -0.025, -0.085], max: [0.1, 0.025, 0.085] },
        { length: 17, width: 20, height: 5 },
      ).status,
    ).toBe("SCALE_WARNING");
  });
  it("rejects another build", () =>
    expect(() =>
      validateGeometry(
        { schema: 1, ship_id: "s", game_version: "old", components: [] },
        "s",
        "new",
      ),
    ).toThrow());
});

describe("explicit penetration rays", () => {
  const hull = buildBVH(new BoxGeometry(10, 10, 10));
  it("measures +X hull entry to the nearest component surface", () => {
    const solution = traceRay(
      hull,
      c,
      [],
      new Vector3(10, 0, 0),
      new Vector3(-1, 0, 0),
      5,
    );
    expect(solution.entry[0]).toBeCloseTo(5, 5);
    expect(solution.end[0]).toBeCloseTo(0.5, 5);
    expect(solution.path).toBeCloseTo(4.5, 5);
    expect(solution.geometric_result).toBe("COMPONENT_INTERSECTED");
  });
  it("marks insufficient penetration without changing geometry", () => {
    const insufficient = traceRay(
      hull,
      c,
      [],
      new Vector3(10, 0, 0),
      new Vector3(-1, 0, 0),
      3,
    );
    const sufficient = traceRay(
      hull,
      c,
      [],
      new Vector3(10, 0, 0),
      new Vector3(-1, 0, 0),
      5,
    );
    expect(insufficient.reach).toBe(false);
    expect(sufficient.reach).toBe(true);
    expect(insufficient.entry).toEqual(sufficient.entry);
    expect(insufficient.end).toEqual(sufficient.end);
    expect(insufficient.path).toBe(sufficient.path);
  });
});

it("distortion area reaches through hull with zero ballistic depth", () => {
  const bvh = buildBVH(new BoxGeometry(4, 4, 4));
  const solutions = samplePaths(bvh, c, [], 0, 0, 0, 256, {
    inner: 2,
    outer: 3,
    emp: false,
    engagement: 100,
  });
  expect(solutions[0].distortion_reach).toBe(true);
  expect(solutions[0].reach).toBe(true);
  expect(solutions[0].distortion_surface_distance).toBeGreaterThan(1);
  const emps = samplePaths(bvh, c, [], 0, 0, 0, 256, {
    inner: 20,
    outer: 25,
    emp: true,
    engagement: 100,
  });
  expect(emps.every((s) => s.distortion_reach === false)).toBe(true);
});
it("area distance uses nearest surface of rotated component volume", () => {
  expect(distanceToVolume(new Vector3(0, 0, 0), c)).toBe(0);
  expect(
    distanceToVolume(new Vector3(0, 0, 3), {
      ...c,
      rotation: [0, Math.PI / 4, 0],
    }),
  ).toBeCloseTo(3 - Math.SQRT1_2, 1);
});

it("custom rays intersect components beyond a hull exit independently of penetration", () => {
  const g = new BoxGeometry(4, 4, 4);
  g.userData.triangleParts = Array(12).fill("structure:Body");
  const target = { ...c, center: [0, 0, 4] as [number, number, number] };
  const short = customPath(
    buildBVH(g),
    target,
    [],
    new Vector3(0, 0, -5),
    new Vector3(0, 0, 1),
    1,
  );
  const long = customPath(
    buildBVH(g),
    target,
    [],
    new Vector3(0, 0, -5),
    new Vector3(0, 0, 1),
    10,
  );
  expect(short.geometric_result).toBe("EXITED_HULL_BEFORE_COMPONENT");
  expect(short.ray_intersects_target).toBe(true);
  expect(short.reach).toBe(false);
  expect(short.path).toBeCloseTo(5.5);
  expect(long.reach).toBe(true);
  const missed = customPath(
    buildBVH(g),
    target,
    [],
    new Vector3(1.5, 0, -5),
    new Vector3(0, 0, 1),
    10,
  );
  expect(missed.ray_intersects_target).toBe(false);
  expect(missed.end[0]).toBeCloseTo(1.5);
});
