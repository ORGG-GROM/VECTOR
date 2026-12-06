/** Deliberately excludes turret/gimbal parents, furniture and utility attachments. */
export const coreComponentTypes = new Set([
  "PowerPlant",
  "Cooler",
  "Shield",
  "QuantumDrive",
  "JumpDrive",
  "WeaponGun",
  "Turret",
  "MissileLauncher",
  "Radar",
  "Relay",
  "MainThruster",
  "ManneuverThruster",
  "ManeuverThruster",
  "Door",
]);
export const isCoreComponent = (c: { type: string }) =>
  coreComponentTypes.has(c.type);

export type TargetClass = "INTERNAL_COMPONENT" | "EXTERIOR_COMPONENT" | "HULL";
const exteriorTypes = new Set([
  "WeaponGun",
  "Turret",
  "Missile",
  "MissileLauncher",
  "MainThruster",
  "ManneuverThruster",
  "ManeuverThruster",
  "Door",
]);
export const targetClass = (c: {
  type?: string;
  target_class?: TargetClass;
}): TargetClass =>
  ["MainThruster", "ManneuverThruster", "ManeuverThruster", "Door"].includes(
    c.type ?? "",
  )
    ? "EXTERIOR_COMPONENT"
    : (c.target_class ??
      (exteriorTypes.has(c.type ?? "")
        ? "EXTERIOR_COMPONENT"
        : "INTERNAL_COMPONENT"));
