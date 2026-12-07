export type RecordData = Record<string, any>;
export interface Dataset {
  build: string;
  channel: string;
  refreshed: string;
  weapons: RecordData[];
  ships: RecordData[];
}
export interface Group {
  weapon_id: string;
  quantity: number;
  mode: string;
  ammo_limit: number | null;
}
export interface Scenario {
  simulation?: Record<string, any>;
  build: string;
  groups: Group[];
  ship_id: string;
  component_id: string | null;
  shield: number;
  armor: number;
  distance: number;
  path: number | null;
}
export interface Metric {
  value: number | null;
  status: string;
  note: string;
}
export interface GroupResult {
  weapon_id: string;
  quantity: number;
  alpha: Metric;
  dps: Metric;
  shield_dps: Metric;
  leakage: Metric;
  armor_dps: Metric;
  threshold: Metric;
  deflection: string;
  penetration: Metric;
  component_dps: Metric;
  component_hit: Metric;
  ammunition_seconds: Metric;
}
export interface Calculation {
  simulation: Record<string, any>;
  groups: GroupResult[];
  dps: Metric;
  shield_dps: Metric;
  leakage: Metric;
  shield_seconds: Metric;
  armor_dps: Metric;
  armor_seconds: Metric;
  component_dps: Metric;
  disable_seconds: Metric;
  warnings: string[];
}
export interface ComponentVolume {
  installed?: RecordData;
  slot_id?: string;
  quaternion?: [number, number, number, number];
  anchor?: [number, number, number];
  scale?: [number, number, number];
  health?: number;
  hierarchy_path?: string[];
  volume_source?: string;
  geometry_source?: string;
  transform_source?: string;
  class?: string;
  display_name?: string;
  port_name?: string;
  target_class?: "INTERNAL_COMPONENT" | "EXTERIOR_COMPONENT" | "HULL";
  id: string;
  type: string;
  center: [number, number, number];
  rotation: [number, number, number];
  halfSize: [number, number, number];
  confidence: string;
  source: string;
  game_version: string;
  convex?: number[][];
}
export interface GeometryData {
  source_game_build?: string;
  catalogue_build?: string;
  compatibility_mode?: "EXACT" | "SAME_PATCH_HOTFIX";
  statistics_exact?: boolean;
  lods?: string[];
  collision?: string;
  meshes?: any[];
  unresolved?: any[];
  orientation?: {
    forward_axis: [number, number, number];
    up_axis: [number, number, number];
    right_axis: [number, number, number];
  };
  structural_regions?: {
    start: number;
    count: number;
    node_path: string[];
    mesh_id: string;
  }[];
  schema: number;
  ship_id: string;
  game_version: string;
  model: string;
  confidence: string;
  source: string;
  components: ComponentVolume[];
  bulkheads: ComponentVolume[];
  bounds?: { min: [number, number, number]; max: [number, number, number] };
}
export interface Solution {
  distortion_surface_distance?: number;
  emp_component_distance?: number;
  distortion_reach?: boolean;
  blast_hull_parts?: import("./blastGeometry").BlastSurface[];
  structural_part_id?: string | null;
  mesh_id?: string | null;
  triangle_id?: number | null;
  origin: [number, number, number];
  entry: [number, number, number];
  end: [number, number, number];
  normal: [number, number, number];
  hull_exit: [number, number, number] | null;
  direction: [number, number, number];
  path: number;
  angle: number;
  obstructions: number;
  hull_layers: number;
  ray_intersects_target?: boolean;
  geometric_result:
    | "COMPONENT_INTERSECTED"
    | "EXTERIOR_DIRECT"
    | "BULKHEAD_OBSTRUCTED"
    | "NO_HULL_INTERSECTION"
    | "COMPONENT_NOT_INTERSECTED"
    | "COMPONENT_OCCLUDED"
    | "EXITED_HULL_BEFORE_COMPONENT";
  target_class: "INTERNAL_COMPONENT" | "EXTERIOR_COMPONENT" | "HULL";
  reach: boolean | null;
  bearing: string;
  score: number;
  near: number;
  far: number;
  depth: number | null;
}
export interface CustomRay {
  part?: string | null;
  origin: [number, number, number];
  direction: [number, number, number];
  entry: [number, number, number];
}
