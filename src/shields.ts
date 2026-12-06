export const SHIELD_FACES = ["FRONT", "AFT", "PORT", "STARBOARD"] as const;
export type ShieldFace = (typeof SHIELD_FACES)[number];
export function shieldFace(direction: number[], impact?: number[]) {
  let [x, , z] = direction;
  if (Math.abs(x) + Math.abs(z) < 1e-8 && impact) {
    x = impact[0];
    z = impact[2];
  }
  return Math.abs(z) >= Math.abs(x)
    ? z > 0
      ? "AFT"
      : "FRONT"
    : x > 0
      ? "STARBOARD"
      : "PORT";
}
export function allocations(config: any): Record<ShieldFace, number> {
  const values = SHIELD_FACES.map((n) =>
    Math.max(0, Number(config?.shield_allocations?.[n] ?? 0.25)),
  );
  const sum = values.reduce((a, b) => a + b, 0);
  return Object.fromEntries(
    SHIELD_FACES.map((n, i) => [n, sum > 0 ? values[i] / sum : 0.25]),
  ) as Record<ShieldFace, number>;
}
export function reallocate(
  current: Record<ShieldFace, number>,
  face: ShieldFace,
  value: number,
) {
  const share = Math.max(0, Math.min(1, value));
  const rest = 1 - current[face];
  return Object.fromEntries(
    SHIELD_FACES.map((n) => [
      n,
      n === face
        ? share
        : rest > 1e-8
          ? (current[n] * (1 - share)) / rest
          : (1 - share) / 3,
    ]),
  ) as Record<ShieldFace, number>;
}
export function quadrantLayout(ship: any, config: any) {
  return (
    config?.shield_layout === "QUADRANT" ||
    (config?.shield_layout !== "BUBBLE" &&
      ship?.shield?.face_type === "Quadrant")
  );
}
