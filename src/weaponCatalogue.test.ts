import { expect, it } from "vitest";
import {
  weaponOptions,
  weaponCategory,
  weaponName,
  shipWeaponSizes,
  shipOptions,
} from "./weaponCatalogue";
it("merges cosmetic duplicates in favor of the ordinary item", () => {
  const a = {
    uuid: "collector",
    name: "Cannon",
    size: 7,
    type: "WeaponGun",
    class_name: "Gun_S7_Collector",
    vehicle_weapon: {
      rpm: 60,
      range: 1000,
      damage: { alpha: { energy: 100 } },
    },
  };
  expect(
    weaponOptions([a, { ...a, uuid: "normal", class_name: "Gun_S7" }]).map(
      (w) => w.uuid,
    ),
  ).toEqual(["normal"]);
});
it("retains differing alpha and size variants with unambiguous labels", () => {
  const a = {
    uuid: "a",
    name: "Cannon",
    size: 7,
    type: "WeaponGun",
    class_name: "Gun_S7",
    vehicle_weapon: { damage: { alpha: { energy: 100 } } },
  };
  const r = weaponOptions([
    a,
    { ...a, uuid: "b", size: 9, class_name: "Gun_S9" },
    {
      ...a,
      uuid: "c",
      class_name: "Gun_Idris",
      vehicle_weapon: { damage: { alpha: { energy: 200 } } },
    },
  ]);
  expect(r).toHaveLength(3);
  expect(new Set(r.map((w) => w.selection_name)).size).toBe(3);
});
it("groups personal launchers and ship rocket pods by their firing platform", () => {
  expect(weaponCategory({ type: "WeaponPersonal", ordnance: {} })).toBe(
    "Personal / Anti-Vehicle",
  );
  expect(weaponCategory({ vehicle_weapon: { type: "Rocket Pod" } })).toBe(
    "Ship Weapons",
  );
});
it("omits development ordnance templates while retaining named payloads", () => {
  expect(
    weaponOptions([
      {
        uuid: "template",
        name: "Argos",
        class_name: "MISL_S12_Template",
        ordnance: {},
      },
      {
        uuid: "prototype",
        name: "MISL_Argos_2",
        class_name: "MISL_Argos_2",
        ordnance: {},
      },
      { uuid: "actual", name: "Argos", class_name: "MISL_Argos", ordnance: {} },
    ]).map((w) => w.uuid),
  ).toEqual(["actual"]);
});
it("merges identical ship skins but preserves loadout and shield differences", () => {
  const a = {
    uuid: "a",
    name: "Ship",
    class_name: "Ship",
    shield: { hp: 100 },
    ports: [{ name: "Shield", equipped_item_uuid: "stock", ports: null }],
  };
  const rows = shipOptions([
    { ...a, uuid: "skin", class_name: "Ship_BIS2950" },
    a,
    { ...a, uuid: "military", class_name: "Ship_GS", shield: { hp: 200 } },
  ]);
  expect(rows.map((s) => s.uuid)).toEqual(["a", "military"]);
  expect(rows[0].selection_name).not.toBe(rows[1].selection_name);
});

it("uses readable PDC and capital labels without development classes", () => {
  expect(
    weaponName({
      name: "CF-227 Badger Repeater",
      class_name: "KLWE_LaserRepeater_PDC_S2",
      size: 2,
    }),
  ).toBe("CF-227 Badger Repeater · PDC");
  expect(
    weaponName({
      name: "Tarantula GT-870 Mark 3 Cannon",
      class_name: "GATS_BallisticCannon_S3",
      size: 3,
    }),
  ).toBe("Tarantula GT-870 Mark 3 Cannon");
  expect(
    weaponName({
      name: "Tarantula GT-870 Mark 3 Cannon",
      class_name: "Bengal_BallisticCannon_S8",
      size: 8,
      vehicle_weapon: { type: "Ballistic Cannon" },
    }),
  ).toBe("Tarantula GT-870 Mark 3 Cannon · Bengal · S8");
});

it("preserves named mass drivers and corrects the localized Firestorm pod", () => {
  for (const [name, cls, size] of [
    ["Sledge I Mass Driver Cannon", "KLWE_MassDriver_S1", 1],
    ["Sledge II Mass Driver Cannon", "KLWE_MassDriver_S2", 2],
    ["Sledge III Mass Driver Cannon", "KLWE_MassDriver_S3", 3],
    ["Strife Mass Driver Cannon", "APAR_MassDriver_S2", 2],
    ["Destroyer Mass Driver Cannon", "KLWE_MassDriver_S10", 10],
  ] as const)
    expect(weaponName({ name, class_name: cls, size })).toBe(name);
  expect(
    weaponName({
      name: "Jericho XL",
      class_name: "RPOD_S3_FSKI_9x_S3",
      size: 3,
    }),
  ).toBe("Yebira III");
});
it("offers every sourced ship weapon size in numeric order without personal or payload sizes", () => {
  expect(
    shipWeaponSizes([
      { size: 10 },
      { size: 2 },
      { size: 2 },
      { size: 1 },
      { size: 12 },
      { size: 5, type: "WeaponPersonal" },
      { size: 9, ordnance: {} },
      { size: null },
      { size: NaN },
    ]),
  ).toEqual([1, 2, 10, 12]);
});

it("removes AI-only ships before deduplication without replacing player variants", () => {
  const base = { name: "Gladius", class_name: "AEGS_Gladius", shield: { hp: 100 } };
  const rows = shipOptions([
    { ...base, uuid: "ai", class_name: "AEGS_Gladius_AI_Pirate", shield: { hp: 900 } },
    { ...base, uuid: "npc", class_name: "AEGS_Gladius_NPC" },
    { ...base, uuid: "label", name: "Gladius (AI Only)" },
    { ...base, uuid: "full", full_name: "Gladius (AI-Only)" },
    { ...base, uuid: "flag", is_ai_only: true },
    { ...base, uuid: "unmanned", class_name: "AEGS_Gladius_Unmanned_Salvage" },
    { ...base, uuid: "mission", class_name: "AEGS_Gladius_PU_Boarding" },
    { ...base, uuid: "wreck", class_name: "AEGS_Gladius_Wreck" },
    { ...base, uuid: "player" },
    { ...base, uuid: "loadout", class_name: "AEGS_Gladius_Valiant", shield: { hp: 200 } },
    { uuid: "pirate", name: "Caterpillar Pirate", class_name: "DRAK_Caterpillar_Pirate" },
    { uuid: "xian", name: "San'tok.yāi", class_name: "XNAA_SanTokYai" },
  ]);
  expect(rows.map(s => s.uuid)).toEqual(["player", "loadout", "pirate", "xian"]);
});

it("offers independent ordnance sizes without including ship rocket pods", () => {
  const rows = [
    { uuid: "gun", name: "Gun", type: "WeaponGun", size: 3 },
    { uuid: "missile", name: "Missile", ordnance: {}, size: 2 },
    { uuid: "torpedo", name: "Torpedo", ordnance: {}, size: 9 },
    { uuid: "pod", name: "Rocket pod", vehicle_weapon: { type: "Rocket Pod" }, ordnance: {}, size: 3 },
  ];
  expect(shipWeaponSizes(rows, "Ordnance")).toEqual([2, 9]);
  expect(shipWeaponSizes(rows)).toEqual([3]);
});
