import type { RecordData } from "./types";
export function weaponName(w: RecordData): string {
  const cls = w.class_name ?? "";
  if (/PDC/.test(cls)) return `${w.name} · PDC`;
  if (/Bengal/.test(cls)) return `${w.name} · Bengal · S${w.size}`;
  if (/Javelin/.test(cls)) return `${w.name} · Javelin · S${w.size}`;
  if (cls === "BEHR_MassDriver_S12") return `${w.name} · Mass Driver · S12`;
  if (/Idris/.test(cls)) return `${w.name} · Idris`;
  if (cls === "RPOD_S3_FSKI_9x_S3") return "Yebira III";
  if (/AAgun/.test(cls)) return `${w.name} · Anti-aircraft · S${w.size}`;
  if (/ANVL_BallisticGatling_Bespoke/.test(cls))
    return `${w.name} · S${w.size}`;
  if (/Gen2/.test(cls)) return `${w.name} · Mk II`;
  return w.name;
}
/** Merge identical firing models only; retain mechanical and size variants. */
export function weaponOptions(weapons: RecordData[]): RecordData[] {
  const selected = new Map<string, RecordData>();
  const priority = (w: RecordData) =>
    (w.is_base_variant === true ? 10 : 0) +
    (/_(S\d+)$/.test(w.class_name ?? "") ? 20 : 0) -
    (/Collector|Mounted|PDC|Gen2|Bengal|Idris/.test(w.class_name ?? "")
      ? 30
      : 0);
  for (const w of weapons) {
    if (w.source_kind === "LOCAL_DATACORE" && /^(RN_|test_)|_(LowPoly|Dummy)$|Tractor_?Beam/i.test(w.class_name ?? "")) continue;
    // DataCore includes development templates and unlabeled payload prototypes.
    // Retain their UUIDs in the backend, but do not offer them as player weapons.
    if (
      w.ordnance &&
      (/_Template|_CitCon/i.test(w.class_name ?? "") || w.name === w.class_name)
    )
      continue;
    const v = w.vehicle_weapon ?? {};
    const key = JSON.stringify([
      w.name,
      w.size,
      w.type,
      v.type,
      v.rpm,
      v.range,
      v.capacity,
      v.damage?.alpha,
      v.damage?.dps,
      w.ammunition?.penetration ?? v.ammunition?.penetration,
      w.ammunition?.explosion_radius,
      v.damage?.sustained_60s,
      v.modes,
      v.capacitor,
      v.heat,
      v.spread,
      v.barrel_spin_time,
      w.ammunition?.speed,
      w.ammunition?.lifetime,
      w.ammunition?.damage_falloff_level_1,
      w.ammunition?.damage_falloff_level_2,
      w.ammunition?.damage_falloff_level_3,
      w.ammunition?.max_penetration_thickness,
      w.personal_weapon?.charge,
      w.ordnance,
      w.emp,
    ]);
    const old = selected.get(key);
    if (!old || priority(w) > priority(old)) selected.set(key, w);
  }
  const rows = [...selected.values()];
  const counts = new Map<string, number>();
  rows.forEach((w) =>
    counts.set(weaponName(w), (counts.get(weaponName(w)) ?? 0) + 1),
  );
  return rows.map((w) => ({
    ...w,
    selection_name:
      counts.get(weaponName(w))! > 1
        ? `${weaponName(w)} · S${w.size} · ${w.vehicle_weapon?.damage?.alpha_total ?? Object.values(w.vehicle_weapon?.damage?.alpha ?? {}).reduce((a: number, b: any) => a + (typeof b === "number" ? b : 0), 0)} alpha`
        : weaponName(w),
  }));
}
export function weaponCategory(w: RecordData) {
  if (w.type === "WeaponPersonal") return "Personal / Anti-Vehicle";
  if (w.vehicle_weapon?.type === "Rocket Pod") return "Ship Weapons";
  if (w.ordnance) return "Ordnance";
  if (w.type === "EMP") return "EMP Devices";
  return "Ship Weapons";
}
/** Source AI classes are separate entities, even when their localized name is shared. */
export function isAiOnlyShip(ship: RecordData): boolean {
  return ship.is_ai_only === true || ship.is_npc_variant === true ||
    /(?:^|_)(?:Unmanned|Wreck|Crewless|Hijacked|Mission|Template|Test|PU)(?:_|$)|^SalvageableDebris(?:_|$)/i.test(ship.class_name ?? "") ||
    /(?:^|[_\s-])(?:AI|NPC)(?:$|[_\s-])/i.test(ship.class_name ?? "") ||
    /\bAI[\s_-]*only\b|\bNPC[\s_-]*only\b/i.test(
      `${ship.name ?? ""} ${ship.full_name ?? ""}`,
    );
}
export function shipOptions(ships: RecordData[]): RecordData[] {
  const ports = (rows: RecordData[] | null = []): unknown[] =>
    (rows ?? []).map((p) => [
      p.name,
      p.type,
      p.sizes,
      p.equipped_item_uuid,
      ports(p.ports),
    ]);
  const selected = new Map<string, RecordData>();
  for (const s of ships) {
    if (isAiOnlyShip(s)) continue;
    const key = JSON.stringify([
      s.name,
      s.dimension,
      s.armor,
      s.shield,
      s.penetration_multiplier,
      s.hull,
      s.parts,
      ports(s.ports),
      /BALLISTIC/i.test(s.class_name ?? ""),
    ]);
    const old = selected.get(key);
    if (!old || (s.class_name ?? "").length < (old.class_name ?? "").length)
      selected.set(key, s);
  }
  const rows = [...selected.values()],
    counts = new Map<string, number>();
  rows.forEach((s) => counts.set(s.name, (counts.get(s.name) ?? 0) + 1));
  return rows.map((s) => ({
    ...s,
    selection_name:
      counts.get(s.name)! > 1 ? `${s.name} · ${s.class_name}` : s.name,
  }));
}

export function shipWeaponSizes(weapons: RecordData[], category = "Ship Weapons"): number[] {
  return [
    ...new Set(
      weapons
        .filter((w) => weaponCategory(w) === category)
        .map((w) => w.size)
        .filter(
          (n): n is number =>
            typeof n === "number" && Number.isFinite(n) && n > 0,
        ),
    ),
  ].sort((a, b) => a - b);
}
