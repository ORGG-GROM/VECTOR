# Local geometry pipeline — 0.2

## Research and choice

- [StarBreaker](https://github.com/diogotr7/StarBreaker): directly reused archive, DataCore, loadout, CryXML, IVO/NMC, SOC and GLB assembly crates. Inspected `loadout.rs`, `pipeline/loadout.rs`, `vehicle.rs`, `child_payload.rs`, `glb_assembly.rs`, and the [export contract](https://github.com/diogotr7/StarBreaker/blob/main/docs/decomposed-export-contract.md). Pinned commit `08302fbdd3a1cc704a0bc0977fb1841927a637bf`; vendored crate source is unchanged, with a reduced workspace manifest. Upstream identifies its license as MIT.
- [StarFab](https://gitlab.com/PeterZhenhh/starfab/-/tree/0.4.3): archived-accessible GUI built on scdatatools, with archive/CryXML and Blender integration. Useful pipeline precedent; not chosen as a desktop runtime dependency.
- [scdatatools](https://github.com/ExterraGroup/scdatatools): archive, blueprint and object-container processing reference acknowledged by StarBreaker.
- [SCOrg Blender Tools](https://github.com/scorg-tools/Blender-Tools): StarFab companion for complex assemblies, hierarchical loadouts and materials. Its Blender workflow informed hierarchy handling; not required to run VECTOR.
- [ScDataDumper](https://github.com/octfx/ScDataDumper) and [scunpacked](https://github.com/StarCitizenWiki/scunpacked): useful structured stat/loadout references. Label-based port positions are not numeric world transforms and are never converted into invented coordinates.
- [NovaSCDataExtractor source ledger](https://github.com/ohman74/NovaSCDataExtractor/blob/master/DATA_SOURCES.md): explicit XML/DataCore paths for stats, armor and components; evidence reference, not a replacement for assembled geometry helpers.

No new P4K, DataCore or CryEngine binary parser was written.

## Import and provenance

`vector-importer.exe` is optional and runs separately. DATA detects common paths or accepts an entered Data.p4k path. Exact catalogue entity class identifies the ship; the installation manifest changelist must match the catalogue suffix. The tested local manifest names branch `sc-alpha-4.10.0`, version `4.10.193.11644`, and changelist `12660092`; matching is by changelist, not an invented patch-label equivalence.

StarBreaker resolves EntityClassDefinition → default loadout → vehicle implementation / parts / item ports → NMC helpers / nested attachments / SOC hierarchy. VECTOR walks the assembled GLB hierarchy, composing parent world × local matrices, including the root CryEngine Z-up to glTF Y-up conversion. Components are matched by exact entity class and ordered port ancestry; ambiguous matches remain unresolved.

Each volume records item UUID/class/type, port, anchor position, quaternion, scale, parent, hierarchy path, complete world matrix, geometry/transform source, build and confidence. Bounding boxes are derived in component-local coordinates, excluding nested installed components, then transformed into ship-space OBBs. Scale is baked into half extents; quaternion controls orientation. Positions are metres, +Y up, −Z forward, +X starboard.

For source-defined invisible ports with an unambiguous helper, zero extra offset and ordinary rotation inheritance, a port-world transform can be retained even when no item mesh is assembled. Such records have `invisible_in_source: true` and `source_inventory_bounds_not_damage_volume`. These are source dimensions, not proof of a physical damageable bay. Other missing/ambiguous transforms or absent bounds remain unresolved; no ship-specific coordinates or guessed fallback volumes are supplied.

DataCore Health is retained; disable threshold remains null. Geometry and volume provenance are separate. All imported confidence is `source_derived`, not `source_exact` or in-game verified.

## Tactical meshes

Source LOD1 is assembled temporarily without textures/lights or runtime animations. Tiny primitives below 2.5 cm diagonal and shield helper materials are excluded. Positions are welded and indexed; Meshoptimizer performs bounded-error simplification with border preservation. The default tactical targets are 140k triangles below 40m length, 250k below 100m, 400k above. Visual levels target 100%, 50%, 25%. Error bounds may prevent reaching a target; metadata reports actual triangles and simplification error.

The targeting hull is a separate, lower-budget mesh and excludes internal equipment meshes. It preserves the imported silhouette and meaningful concavity without using the vehicle-dimension box as hull. It is a targeting proxy, not the game's collision asset. New imports write `targeting_hull.glb` and retain `collision.glb` as a compatibility copy. Original hierarchy is retained as provenance in metadata, while visual meshes are merged into one draw mesh per LOD.

Output: `data/builds/<build>/ships/<class>/visual_lod0.glb`, `visual_lod1.glb`, `visual_lod2.glb`, `targeting_hull.glb`, the compatibility `collision.glb`, `components.json`, `metadata.json`, and the small build manifest. App imports stage output before activation. Raw archive assets, textures and the DCB are not retained. An explicit developer-only `VECTOR_IMPORT_DEBUG` environment variable writes additional debug material; normal imports do not.

## Viewer and solver

VIEW provides cardinal, quarter and perspective views plus component framing. Camera up stays +Y, including near-pole top/bottom presets. Bounds-aware framing works for wide and narrow viewports. Camera changes never alter source geometry or component matrices.

DISPLAY exposes opacity, half-space clipping, anchors, local axes, OBBs and screenshot/JSON report export to `data/reports`. COMPONENTS filters source categories. Selected targets are orange; simulated disabled/destroyed targets are red.

Targeting-hull BVH construction and 256-direction searches run in a Web Worker. The worker caches the BVH and repeated path queries for the active geometry. Each ray starts outside the model at ship-scale metre coordinates. For an internal target, the first targeting-hull hit is the exterior entry and the path ends at the oriented component surface. Consistently wound nested surfaces update a solid winding count; leaving the hull before the target returns `EXITED_HULL_BEFORE_COMPONENT`. Separately modeled bulkheads return `BULKHEAD_OBSTRUCTED`. Exterior component OBBs are compared with the first targeting-hull hit and return either `EXTERIOR_DIRECT` or `COMPONENT_OCCLUDED`. Geometry failure reasons remain explicit. Ranking favors valid current reach, fewer bulkheads, shorter path and lower incidence angle. Three separated alternatives orient the camera.

Authoritative length, width and height validate imported metre scale and drive a visible warning for unreasonable discrepancies. They never stretch axes or replace an imported hull. The analytical line uses a screen-space width, disabled depth testing/writing and a high render order, so hull opacity cannot hide it or affect the cached BVH result.

Rest-pose doors/gear and incomplete source attachment support can affect apparent accessibility. These paths are geometric candidates, not verified in-game weak points. Original schematic Gladius/Arrow assets remain explicitly approximate fallbacks. No extracted CIG geometry is distributed in ZIPs.
