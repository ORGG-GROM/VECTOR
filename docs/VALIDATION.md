# VECTOR validation — updated 2026-10-02

## 0.3.13 vertical graph legend

The angle-button color refinement uses #ff8400 for idle candidates and #b85f00 for the selected candidate, with white text on the darker selection.

The five clickable legend labels occupy separate lines in a column beside the graph. The shared plot block is 180 logical pixels high and the SVG retains its 145-pixel height, so stacking the labels does not add vertical space. The axis selector sits below the labels. Strict TypeScript compilation and the frontend production build passed; simulator and timeline logic are unchanged.

Native release QA confirmed the 180/145-pixel dimensions, five non-overlapping label rows without text overflow, separation from the plotted SVG, and component-curve hide/restore behavior. The screenshot was reviewed and no WebView runtime exceptions occurred.

## 0.3.12 compact angle controls

The three candidate-angle buttons now sit immediately below Calculate in the target column, with lighter orange styling and a distinct selected state. The central details retain their numeric path information but no longer show the preceding title and explanation. The estimated/verified caution block and the former calculation subtext are removed. The area-radius legend sits at the upper right of the viewer, clear of the stacked controls on the left. Strict TypeScript compilation and the production build passed; no combat code changed.

The final native executable passed UI checks for direct Calculate/angle-button adjacency, all three candidates, switching to ALT 1, removed text and caution elements, and the Scourge radius toggle. Bounding rectangles confirmed no overlap between the radius legend and viewer controls. A screenshot was reviewed; no WebView runtime exceptions occurred.

## 0.3.11 graph and solution layout

41 TypeScript tests pass; three optional local-import cases remain skipped. Strict TypeScript compilation, Vite production build and the native Windows release build passed. Combat and importer code are unchanged; the previous 93 application and five importer Rust regressions remain applicable.

Three new timeline regressions cover trimming to the last changing visible health curve, ignoring flat horizon tails, clipping paths at the new extent, distortion recovery and empty/static results. Native WebView QA verified all five legend labels, removal and restoration of the component curve, pink hull stroke, and time-axis contraction from 1.2 s to the zero-time firing event when curves were hidden. No runtime exceptions were recorded.

The final executable was visually checked with a calculated Gladius solution. The fire-solution card is in the center and absent from the right column. The attacker note and viewer coordinate label are absent. The shot bar says Shot 1 and uses the requested color families and bold labels. The centered calculation button has square corners and larger bold text. Its revised edge treatment follows the supplied mockup: full-height narrow diagonal stripes in pure black and bright orange (#ff8a00), with a black inner divider on each side. This release makes presentation changes only; damage calculations remain unchanged.

## Automated checks

- Strict TypeScript compilation and Vite production build passed.
- 59 application Rust tests passed, covering catalogue/build isolation, arithmetic and sequential projectile simulation: independent guns, stable same-time ordering, shield spillover, per-projectile deflection, changing armor, measured-path penetration, component HP, exact/overkill destruction, unknown fields, range and termination.
- 4 importer Rust tests passed for defensive-launcher exclusion, composed hierarchy transforms and safe handling of nodes outside the active GLB scene.
- 30 TypeScript picking, loadout, geometry, asset, timeline and camera tests passed. Geometry coverage includes exact hull-entry/component-surface distance, component misses, hull exit, exterior direct/occluded routes, insufficient reach and bad scale detection.
- The three optional local-import proof tests were not rerun for 0.3.1 because their extracted Data.p4k assets were not present in this workspace. They remain excluded from the distribution.
- Native Windows x64 release built; the delivered executable's isolated --self-test returned exit code 0.

## Local import results

Read-only extraction from the installed LIVE Data.p4k matched changelist 12660092. Local game assets are excluded from distribution archives.

| Ship | Resolved volumes | Unresolved attachments | Visual LOD 0 / 1 / 2 triangles | Collision triangles |
|---|---:|---:|---|---:|
| Gladius | 30 | 48 | 139571 / 69570 / 42698 | 46664 |
| F7A Hornet Mk II | 42 | 34 | 139984 / 69662 / 34973 | 46494 |
| Vanguard Warden | 66 | 49 | 249020 / 124402 / 83534 | 83260 |

Six Hornet volumes and one Vanguard volume use source inventory dimensions at uniquely resolved invisible source ports; the rest use component mesh bounds. Neither kind is a verified damage volume. Unresolved attachments are retained in diagnostics, not assigned invented positions.

The integration tests found example unobstructed power-plant routes of 0.0183 m, 1.1281 m and 0.3619 m respectively. These are geometric test results, not verified gameplay weak points or armor thickness measurements.

## Native UI checks

- Installation detection and the Gladius import completed through the Data panel.
- Imported Gladius hull and source-derived component volumes render in the packaged WebView2 application.
- Perspective, top and bottom presets were visually checked after correcting the camera-up bug. Camera direction is normalized without mutation; all presets and OrbitControls retain +Y up. Model coordinates are not rotated to compensate for camera errors.
- The hull-entry solver now retains the measured metre path when an imported collision mesh contains nested hull surfaces. The sequential simulator reports the first projectile whose armor-adjusted penetration equals or exceeds that path and begins component damage on that projectile.
- Health-graph and shot-log controls are present in the native result. Their underlying event data and unknown handling are covered by automated tests; a full manual inspection of every log row was not performed.

## Limits

No controlled in-game damage experiments, Windows 10 cross-machine certification, or GPU frame-rate benchmark were performed. Source transforms and bounds do not establish game damage volumes. Shield, armor and penetration rules remain estimates; disable thresholds remain unknown unless explicitly supplied. Read COMBAT.md and GEOMETRY.md before interpreting results.

## Packaging

Both distribution ZIPs are rebuilt for 0.3.1 and checked for CRC integrity. Portable release.json records executable and importer SHA-256 checksums. The archives exclude local extracted game assets, runtime data, dependency caches and build targets.

## 0.2.6 branding and component audit

The supplied transparent VECTOR artwork renders at its native processed aspect ratio in the packaged header, with the existing `COMBAT ANALYSIS` label retained. The generated multi-resolution Windows icon is embedded in the executable. The obsolete `Measured. Derived. Estimated.` Data-tab heading is absent while the surrounding trust explanation remains. `WeaponDefensive` is rejected during new local imports and excluded from the shared UI component allowlist, so flare and noise launchers cannot appear in the selector, viewport overlay or picker. The packaged native window loaded at `http://tauri.localhost/` without a development server. Application SHA-256: `8C7B977E21EF5DA45593856B55BA8D6088E82E7F1CA3E07438C9C00B699A7E48`. Importer 0.2.2 SHA-256: `7DAEFDF6F9A2BDEBA26918DC1883BCD306CE5C779800787BFF761E78C6857600`.

## 0.2.5 targeting geometry audit

The compact selector groups internal and exterior component instances and clears the previous component HP/classification on every change. The same instance ID drives dropdown and viewport selection. Internal rays explicitly record origin, hull entry, normal, component impact, path, exit and failure reason. Exterior rays require the component OBB to precede the targeting hull. Analytical Line2 overlays use disabled depth testing/writing and a high render order. Imported bounds are checked against authoritative ship dimensions without axis distortion.

The VECTOR 0.2.5 release executable completed its isolated `--self-test` with exit code 0. SHA-256: `50EE642E4CFD7847514FE0F0049B9DCC21308D63F707D2C7B5C179A9C612171D`. The 0.2.1 importer SHA-256 is `CB67834BFCA206A78BC5ABE1A92A666E61F6CA2DFEDD4E47646B8DE276C72EDB`.

## 0.2.5 packaged-window startup audit

The release now enables Tauri's `custom-protocol` feature by default and is built through `tauri build --no-bundle`. The exact release executable was launched after the production build. Its native window title was `VECTOR · Star Citizen fire solution`; WebView2 reported the application document at `http://tauri.localhost/` and its embedded geometry worker below the same origin. No local development server was running or required. This check closes the gap in the earlier backend-only self-test that allowed a localhost-refused window to escape packaging validation.

## 0.2.3 hull-to-component penetration audit

A synthetic nested-shell BVH regression verifies that two hull surfaces remain a 1.5 m penetration path with zero bulkhead obstructions. A sequential combat regression uses a 7 m route: shots 1 and 2 provide 0 m and 4 m and cannot reach; shot 3 provides 8 m, is recorded as the first reach event and applies component damage immediately. This verifies the geometry handoff and projectile-state transition together.

The VECTOR 0.2.3 release executable completed its isolated `--self-test` with exit code 0. SHA-256: `68ADEF9C1C001DE8A9965DAAE1F47AD56B3C8357662CB7576DBE2916F3BB6089`.

## 0.2.2 one-shot destruction audit

Seven dedicated regressions cover exact-HP destruction, overkill, a second-shot kill, synchronized two-gun first-shot destruction, raw-alpha false positives after defenses, an internal penetrating one-shot, and a directly hit exterior-component one-shot. Effective damage, applied HP loss and overkill are recorded separately; remaining HP is clamped at zero. The first destructive projectile alone determines shots and volleys required.

The VECTOR 0.2.2 release executable completed its isolated `--self-test` with exit code 0. SHA-256: `1EBDE91D92BAC0B8A9AC120476DBE7B8E02A3B7D2F4BF281071FB27613529F94`.

## 0.2.1 regression audit

The requested core-component allowlist excludes mounts and utility/furniture volumes in both the overlay and picker. New tests cover SVG inverse-transform cursor mapping, discrete staircase paths, simultaneous shot selection, shield-health leakage, the full shield-to-armor-to-hull/component chain and the first full-armor shot at zero lab path. Source equations remain explicitly estimated; see the revised COMBAT.md for the exact field mapping and evidence limits.

Native 0.2.1 check: Weapon Lab with one Tarantula GT-870 Mark 3 Cannon against Gladius, shields/armor 100%, lab path 0. Shot 1: raw 136.62; shield resisted 34.16; absorbed 46.11; armor input 56.36; armor loss 45.65; hull/component damage 0. Shot 2: resisted 33.91; absorbed 45.88; armor input 56.83; armor loss 46.03; hull damage 0.59; component damage 0.24. Values rounded for display. Next-shot selection, staircase rendering and pointer-position crosshair were checked in the packaged app. The core-only overlay was visually checked on Gladius. Release self-test exited 0; executable SHA-256: 54ED507284705F82D552AA7F6B31A5B6819FF0E1094F26444BFF61F080C4686C.

## Idris-M importer fix — 2026-10-01

Component-volume extraction previously iterated every GLB node but indexed a transform map containing only active-scene nodes. Unreferenced nodes caused a missing-key panic at processing.rs:113. Extraction now restricts geometry to scene-reachable nodes and checks ancestry lookups. A regression fixture with an unreferenced node verifies that source component bounds remain correct without a panic. Both importer tests pass.

The real Idris-M import from the installed LIVE archive completed with exit 0: 97 resolved component volumes, 268 unresolved attachments, and all four GLBs validated. The completed import is installed in the local portable data folder. Its border-preserving LODs remain about 1.27 million triangles each, above the requested simplification targets; this fix addresses the panic, not capital-ship mesh optimization.


## 0.3.0 component interaction and active loadouts

Component UI boxes now have explicit visible/pickable state and a dedicated Three.js picking layer. Hidden categories are excluded from the raycast input collection. Selection remains a scenario choice; hidden boxes cannot intercept new input. Hiding clears hover card, highlight and cursor. Collision-worker inputs are unchanged by visibility preferences.

The Installed chooser uses real source port type/subtype rules, minimum/maximum size, required item/port tags, editability and active-build metadata. Unknown or malformed restrictions fail closed. Backend validation repeats these checks and rejects missing replacement dimensions. The active loadout is a map of port IDs to item UUIDs in the saved scenario; source ship records remain immutable. Reset Loadout clears this map. Missing/incompatible saved items fall back to stock with a visible notice.

The bundled component catalogue is pinned to 4.10.1-LIVE.12660092 and cached in SQLite by build. A different active build fetches its own catalogue; records from the bundled build are never substituted. Metadata is loaded at ship/dataset changes, not on pointer movement. Replacements preserve the slot anchor, orientation and scale. Their OBBs use source physical dimensions and are labeled DIMENSION-DERIVED; exact replacement meshes and their local offsets are not available.

Native check: replacing Gladius's right AllStop with Palisade changed total shield capacity from 6,336 to 5,328 HP. The installed panel and hover card showed Palisade, Industrial, Grade A, 230 component HP, 2,160 shield HP and 475 HP/s regeneration. A wrong-type backend replacement was rejected. Source ship JSON was unchanged. Hiding Shields cleared the hover and cursor while preserving target selection. Reset Loadout restored AllStop/STOCK. A separate synthetic Three.js regression proves that a hidden large turret cannot intercept the power plant behind it.

Added combat regressions cover independent generator regeneration, sourced damage-taken multipliers, and distortion shutdown without HP destruction. Runtime defense and shielding-face behavior remain estimated. Optional real-import integration tests were not run because the extracted fixtures are unavailable.

Final 0.3.0 executable SHA-256: B6810AFB5EE1AD02DBB2726A60FFEF23BCE615BF47908354A5D6B1C5C62100B3. Release build and all 48 application Rust tests plus 25 TypeScript tests passed.

The executable extracted from the final portable ZIP passed the native swap/hover/hide/reset checks above and its isolated --self-test exited 0. The archive executable checksum matches release.json; both ZIP CRC checks passed.



## 0.3.1 charged weapons, structure and cosmetic isolation

59 application Rust tests, four importer tests and 30 TypeScript tests pass. New coverage includes sourced Scourge identity/full alpha, magazine limits, charge timing, minimum/overcharge states, defense-reduced false positives, independent left/right structural pools, detachable/ordinary/critical destruction, critical one-shot volley counts, simultaneous structure plus component damage, continued structural comparison after the component minimum is fixed, SQLite migration, preserved mesh-triangle identity, local eye orientation/scaling/parenting, cosmetic picking exclusion and bounded pupils behind the ship. Three optional fixture-suite tests remain skipped; a real Hornet source GLB was separately reprocessed and inspected.

The real F7A Hornet Mk II targeting import retained 596 source mesh regions and 68,361 targeting triangles. Exact unique ancestor-name matching associated 62,860 triangles with sourced damageable structural parts. Unmatched triangles stay unmapped. The source dataset has positive structural hierarchies for 290 of 299 records; no fake pools are assigned to the nine missing records.

Native backend verification: Scourge displays PERSONAL / ANTI-VEHICLE, 24,000 full alpha and 1.2 m base penetration. With Gladius shield/armor removed and distance 100 m, the first projectile fires at two seconds, delivers 18,000 modeled structural damage after the ship's sourced hull multiplier, reduces Body to zero and records structural soft kill in one projectile despite a two-gun group. A two-gun five-round magazine simulation yields ten independent projectiles when no target kill stops it.

Native UI verification checks the Personal / Anti-Vehicle source filter, Scourge quantity-one/full-charge defaults, Data cosmetic toggle, nose-mounted eye rendering, source-derived Hornet structural hover, click selection and path solving. The release is packaged with the upgraded 0.3.0 importer. Existing anonymous imports need reimporting to acquire structural identity, with previous files preserved.

Final 0.3.1 archive verification: the extracted executable passed native startup, charged-weapon defaults, structural hover/click/path checks with no frontend exceptions, and --self-test exited 0. Application SHA-256: 228A0425069143F984043C772B987C69C2EA307E35AC3F7F31FF0EEE31E4F9E5. Importer SHA-256: 38F8C5B8413949939F254A20DCB28E85B9CFF88191F56DDCDA5A64653D896875. Both checksums match release.json. SQLite contains the Scourge record and 6,865 normalized structural pools for this build.



## 0.3.2 importer performance and progress

The interrupted 890 Jump staging directory contained all three visual LODs but no targeting hull. The targeting pass previously initialized meshoptimizer with the full ship vertex buffer for every source primitive. It now compacts each primitive before simplifying, then remaps indices back into the original ship buffer. Borders, source ownership, and the 0.003 relative error limit remain preserved; achieved per-region error is now reported instead of an unconditional zero.

A real 890 Jump import from the installed LIVE Data.p4k completed successfully: 3,544,479 source triangles, 117 component volumes, 142 unresolved attachments, 10,168 structural regions, and 2,140,605 targeting triangles. Source assembly debug files were written at 23:40:41 and completed metadata at 23:40:56, approximately 15 seconds for geometry processing. The targeting mesh exceeds its nominal budget because source borders remain locked. Every triangle belongs to a contiguous source-region range, GLB lengths and index counts validate, collision and targeting files match, and maximum achieved region error is 0.0029999656.

60 application Rust tests, five importer Rust tests and 30 TypeScript tests pass. Added regressions verify sparse global-index simplification preserves geometry and error limits, and incomplete or empty assets never qualify as a complete cache entry. Three optional fixture-suite tests remain skipped; the 890 Jump was separately imported from the real archive.


The native integration check also exposed Windows refusing directory publication while the new live log handle remained open. Publication now closes the log first. Tauri grants only local main-window event listen/unlisten permissions for the progress UI. A direct native import confirmed the completed 890 Jump directory can be published after releasing the handle.


Final native UI verification: the actual Import button completed an uncached 890 Jump import at approximately 22 seconds; the complete check including asset retrieval and failure handling took 23.725 seconds. Stage and section progress reached the UI. A second overlapping request returned IMPORT_BUSY. Reusing the completed cache took 30.6 ms. The 42,420,192-byte targeting GLB was successfully retrieved through the application API. An invalid archive path returned IMPORT_FAILED with the sidecar exit code and retained log location. No frontend runtime exceptions occurred.


## 0.3.3 independent scrolling and personal weapon arrival

63 application Rust tests and 30 TypeScript tests pass; the five importer tests are unchanged from 0.3.2. New regressions cover Scourge beyond-range misses, Scourge damage to a mapped hull despite an unreachable component, and Vendetta's automatic timing, individual projectiles, exterior damage and zero-depth internal rejection.

Native verification confirmed independent wheel scrolling: attacker moved 350.4 px and target 300 px while center scroll, center screen position and window scroll stayed unchanged. Scourge displayed 1.2 m base penetration / 1.61 m core radius, full charge and 200 m starting range. Vendetta displayed 18.5 alpha / 1,000 RPM / 0 m penetration / 0.5 m core radius, without a charge control. A full-charge Scourge shot against a mapped Gladius Body with shields and armor depleted delivered 18,000 hull damage after its sourced hull multiplier. A 201 m scenario delivered zero impact alpha. No native frontend exceptions occurred. Three optional multi-ship import fixture tests remain skipped; import code is unchanged in this release.


Final 0.3.3 native check repeated successfully against the final executable. Switching to Fire Solution and wheel-scrolling both sidebars left the actual 3D canvas at y=247.35 px with height 440 px and center scroll 0. No frontend exceptions occurred. Native SQLite upgrade exposes 176 weapons including both personal weapons. The final structural timeline includes correct selected-target applied damage and overkill values.


Ship modifier audit: 65 application Rust tests pass. Two added regressions verify hull/component modifiers remain active at zero armor, stay constant with partially depleted armor, vary with the selected ship, are applied once, and respect an explicitly zero component multiplier. The shipped native executable independently passed real Gladius, Arrow and Idris-M scenarios with matching timeline and reference damage. Production executable, simulation equations, UI and game data are unchanged by this audit.

## 0.3.4 distortion / EMP validation

75 application Rust tests and 33 TypeScript tests pass. Ten new Rust cases cover exact electrical threshold, recovery delay/rate/ratio, missing recovery inputs, shield-blocked and shield-break residual hits, full-armor bypass without HP damage, out-of-area and missing-area behavior, component resistance, EMP charge/cooldown and range. Three new TypeScript cases cover oriented-volume area distance, distortion/EMP geometry and timeline interpolation. Catalogue migration checks five sourced EMP devices persist in SQLite.

Native Windows checks verify 181 weapons, five separately categorized EMPs, sourced EMP charge timing and shield blocking after regeneration during charge, a Gladius Bracer cooler receiving DR Model-XJ3 electrical load through full armor, shutdown at its sourced threshold without HP loss, the blue chart and 3D component, and the area-specific solution description. No in-game validation of the estimated field mapping or linear falloff was performed. Optional large-ship importer integration tests were not rerun for this combat-only change.

## 0.3.5 EMP zero-shield / area falloff validation

77 application Rust tests and 33 TypeScript tests pass. Regressions verify zero shields stay off through EMP charge and repeated pulses, explicit regeneration opt-in restores shields and blocks the pulse, and positive-start shield regeneration remains unchanged. Area falloff is exercised at 0, 20, 25, 29, 30 and 31 m, independent of in-range gun distance; out-of-range delivery stays zero. EMP attenuation follows the actual component surface, including surfaces slightly nearer than the hull sample.

Final native Windows executable passed the Vanguard REP-VS case: at t=26 s, zero initial shields remained exactly zero and a component 299.7 m from the EMP received 3047.6769 distortion from 3300 nominal alpha under the estimated linear radius model. Its 4100 shutdown threshold was not reached; durability HP remained 270. Explicit regeneration opt-in restored 6336 shields before the pulse and blocked component distortion. Native XJ3 area checks returned 57.9 at 20 m, 28.95 at 25 m, 5.79 at 29 m, and zero at 30/31 m. The native UI also passed a Vanguard EMP against the sourced Gladius Bracer cooler, displayed zero shields and a nonzero electrical hit, area multiplier, radius endpoints, and regeneration control with no frontend exceptions.

## 0.3.6 area radius visualization

35 TypeScript tests pass. New tests verify distinct projectile-impact and EMP-attacker centers and that area overlays never intercept component picking, even with every raycaster layer enabled. Combat code is unchanged; the prior 77 Rust regressions remain applicable.

Final native Windows QA verified the radius starts off, can be switched on/off, shows sourced 20 m solid and 30 m dashed boundaries for XJ3, removes its legend when hidden, and leaves the complete simulation result unchanged while toggling. Native screenshots were inspected for visible rings, subtle sphere fill, readable labels and toolbar placement. Existing Vanguard zero-shield and XJ3 falloff native checks also passed. No frontend exceptions occurred.

## 0.3.7 sourced shield faces

84 application Rust tests and 38 TypeScript tests pass; three optional importer integration cases remain skipped. New regressions cover ship-local face selection, quadrant-only depletion, an empty rear face with three intact neighbors, zero-allocation delivery, proportional per-generator regeneration, sourced bubble layouts with overrides, face-specific absorption/resistance, and conservation during allocation edits.

The final native Windows executable passed all four Idris-M faces: 2,112,000 total HP becomes 528,000 HP per equal face; other faces stay unchanged after a hit. A depleted rear face passed damage through while the remaining three retained 1,584,000 HP. Native controls conserved total capacity when rear allocation changed to 70% (10/70/10/10), and reset restored 25% each. Gladius followed its sourced Bubble layout until explicitly overridden. The native Fire Solution selected PORT for its recommended lower rear-port bearing and displayed the selected 1,584 HP face independently of the 6,336 HP total. No frontend runtime exceptions occurred; the final screenshot was visually inspected.

Auto follows the pinned 4.10.1 ship shield face_type, as requested. Bearing sectors are explicitly estimated from the ship-local horizontal direction (with impact fallback for vertical shots); the exact game shield collision boundaries are unavailable. This validation does not claim in-game verification of those boundaries.

## 0.3.8 compact shield UI

TypeScript compilation, frontend build and native release build passed. Native Windows QA verified Calculate Solution precedes armor, followed by the complete shield settings block. All four Idris faces started folded with readable 528,000 / 528,000 HP summaries and hidden allocation/health inputs. Opening AFT revealed only its controls; clicking it again folded it. No frontend exceptions occurred, and the screenshot was visually inspected. Combat logic is unchanged; the 0.3.7 combat regressions remain applicable.

## 0.3.9 shield generator / power lifecycle

93 Rust application tests and 38 TypeScript tests pass (three optional importer cases skipped). Nine added behavioral regressions cover all-face contribution loss on generator destruction, permanent removal despite enabled regeneration, zero stored energy after last-plant loss, preservation with another active plant, already-offline plants, offline generators neither swallowing nor resisting damage, temporary distortion shutdown/recovery for generators and the last plant, physical disable thresholds, and subsequent synchronized projectiles using only surviving capacity. Initial-state static reference calculations respect explicitly offline systems. A focused final regression also confirms zero capacity serializes with a positive zero sign.

Final native Windows verification used pinned source ships, installed ports and component catalogue: a destroyed Gladius shield generator reduced the untouched-face pool from 4,752 to 2,376 HP; its only power plant going down reduced every face to zero. On the 400i, another active plant preserved 54,000 HP, while marking other plants shut down made destruction of the last active plant remove all shields. XJ3 distorted a sourced Gladius shield generator at 0.75 s and disabled its shield contribution without durability destruction. Native UI accepted the initial power-plant shutdown control, showed SHIELDS OFF / ALL POWER PLANTS OFFLINE and exactly 0 HP operational capacity, with no runtime exceptions. Screenshot was visually inspected. Destruction counts still stop on the first lethal projectile; system-collapse HP is reported separately from projectile absorption.

## 0.3.10 persistent workspace and cosmetic controls

38 TypeScript tests pass; three optional importer tests remain skipped. TypeScript compilation, frontend production build and native release build pass. Combat and importer Rust are unchanged; the 93 application / five importer regressions remain applicable.

Final native Windows QA verified all main navigation buttons are centered together and equally sized (135 x 42 logical pixels at 1500-pixel window width), with Attacker / Target headers, VECTOR 0.3.10 beside the sourced game build, and no decorative footer while idle. VIEW / DISPLAY / COMPONENTS have equal x positions, increasing y positions, and native exclusive-open behavior. Simulation Settings has the requested name and a distinct regeneration block.

Fire Solution retained its selected Bracer component, Both display mode, 0.35 hull opacity, calculated result and selected second projectile after Weapon Lab was calculated and Data was visited. Weapon Lab retained its own result. The canvas node remained identical; the two modes keep separate mounted timelines. Hidden rendering and cosmetic animation pause without disposing the scene or collision worker. Stable empty structural-state defaults avoid repeated large-model display traversal on unrelated parent updates.

A real uncached 890 Jump import remained visible in the shared bottom strip while navigating Fire Solution, Weapon Lab and Data. The import form kept its archive path, selected ship and disabled start button, and completion remained visible globally. The imported large model became ready and survived all three tab switches with the same canvas and zero new geometry workers. Before/after canvas inspections showed equivalent camera/model rendering with minor low-valued GPU pixel differences (mean channel difference 0.00075 on a 0-255 scale for the large model); no exact pixel-identity claim is made. Final native screenshot was visually inspected, with no frontend exceptions.

Progress uses an indeterminate bar plus actual live stage/elapsed text, because the sidecar does not expose a reliable overall completion percentage. Import completion refreshes geometry only for the currently selected ship, and reads the current completion callback even if the target changes mid-import. Scenario edits invalidate both calculation result caches.


## 0.4.0 ordnance, beams, freeform shots and thrusters

100 application Rust tests, five importer tests and 48 TypeScript tests pass. Three optional multi-ship import integration cases remain skipped. TypeScript compilation and production/native builds pass. Added combat regressions cover sourced beam DPS over complete and partial integration intervals, shield blocking, full-armor initial attenuation and subsequent wear, penetration/range limits, elapsed-time destruction without projectile counts, Animus's three individually timed missiles and first-required-missile destruction, area falloff, and custom hull misses of internal/exterior selected components. Geometry tests preserve fixed-ray direction, entry triangle identity and area distances. Selection tests cover ordinary/cosmetic duplicates, mechanical variants, null child ports and development payload filtering.

Native Windows verification uses an isolated persistent data directory and imported F7A Hornet Mk II geometry. It confirms four beam records, 70 raw ordnance records, Ordnance selection, continuous DPS/time labels, Animus alpha/radius and individual first-missile destruction, exterior main-thruster health of 7,000 HP, the custom-angle checkbox and camera-to-hull picking, a single fixed-angle result, and a hull soft kill with the missed selected thruster still at 7,000 HP. No frontend runtime exceptions occurred. Catalogue audit is recorded in CATALOGUE-AUDIT.json; backend identities remain intact for saved loadouts. This verifies the application model, not in-game accuracy of estimated continuous beam armor erosion or linear explosive falloff.


## 0.4.1 ray picking, catalogue labels, categories and hull bleed-through

102 Rust application tests and 50 TypeScript tests pass; five importer tests remain applicable and three optional multi-ship import cases are skipped. Added regressions separate fixed-ray intersection from hull exit/insufficient penetration, preserve genuine-miss ray alignment, verify readable PDC/capital labels and platform categories, confirm Boomtube's single loaded explosive projectile, and confirm a sourced S9 Argos torpedo can destroy a fully armored critical hull part on projectile one. Existing shield-first, armor-wear, zero-armor, component-multiplier and first-required-shot assertions were updated to the corrected hull transmission formula.

Native Windows checks use the imported 890 Jump power plant and Hornet Mark II. The one-click angle prompt appears, disappears immediately after the hull pick, and normal clicking reselects the power plant after another component is selected. A fixed ray shows an intersection and measured path rather than a target miss. PDC/capital labels no longer append development classes; the ordinary Tarantula label is clean. Ship Weapons includes Jericho; Ordnance excludes rocket pods and personal launchers; Personal / Anti-Vehicle includes Animus and Boomtube with sourced damage/radii. Final verification includes an actual hull entry with armor explicitly set to 100%, zero shields and an S9 torpedo, rather than testing a directly visible exterior component. No frontend runtime exceptions occurred. Partial-health armor interpolation and explosive area falloff remain estimated.


### 0.4.2 correction
The fired ammunition reference for Boomtube (AmmoParams.None_special_ballistic_01_AMMO_FPS) supplies 20,000 physical + 21,000 energy blast damage, radius 1.5 m, speed 135 m/s and lifetime 16 s. Container missile metadata was mistakenly used in 0.4.1. The regression verifies 41,000 alpha, one loaded round, 2,160 m nominal range and a first-projectile destruction of an undefended 10,000-HP component. Automated angle requests now default to automatic; a custom pick is consumed by one successful calculation.

103 application Rust tests and 50 TypeScript tests pass. A cache migration regression starts with the known 1,500-alpha Boomtube record and verifies that load replaces it with the corrected ammunition record without duplicate UUIDs.


### 0.4.3 names, size filter and sparks
The pinned English localization preserves Sledge I/II/III, Strife and Destroyer mass driver names. item_NameFSKI_S3_RPOD_9x_S3 identifies Yebira III. Platform qualifiers preserve the source name rather than replacing it with a generic weapon type. Size options derive from ship weapons and sort numerically; personal/EMP/payload sizes do not create options. 56 TypeScript tests pass, including name/size coverage and four swept-collision regressions (horizontal tunnelling, vertical bounce, clear miss and multiple contacts in a frame). The cosmetic renderer caps particles at 144, reads control bounds once per 120 ms, clips to scrolling panels, removes its canvas after a burst, stops on disable/hidden document and has no input handlers or combat writes.

Native checks verify all sourced ship sizes (S1 through S10 and S12), clean Sledge II/Destroyer/Yebira III labels and S1 list filtering. The disabled cosmetics mode emits no canvas. An enabled burst registered 74 collisions, has pointer-events:none, persists its toggle, leaves no canvas after expiry and produced no frontend exceptions. Native screenshot reviewed for the compact controls and emitted particles.


### 0.4.4 spark density
Calculation Sparks emits 216 particles per press (previously 72) and caps overlapping bursts at 432 (previously 144). Gravity, collision handling, duration, toggle and cleanup remain unchanged.


### 0.4.5 spark density
Calculation Sparks emits 1,000 particles per press (previously 216) and caps overlapping bursts at 2,000. Collision handling, toggle persistence, duration and automatic cleanup remain unchanged.

### 0.4.5 importer hotfix / importer 0.3.4
Nine release-mode importer tests pass, including quoted Windows paths, installation-folder resolution, missing archive/manifest diagnostics, invalid JSON and strict changelist matching. Executable-level checks confirm the exact failing path is printed and a valid manifest advances to archive parsing. A fresh AEGS_Idris_M import from local 4.10.1-LIVE.12660092 completed with all eight required assets, 93 component volumes and 30,378 structural regions. GLB headers/lengths and ship/build identity pass validation. The 268 unresolved source ports remain reported; they are not fabricated component volumes. The application executable and combat calculations are unchanged.

### 0.4.6 viewer and exterior doors
104 application Rust tests and 56 frontend tests pass; nine importer tests pass. Native QA confirms the ship header no longer consumes canvas height (canvas begins at the viewport top), 20 px ship title overlay, expansion from 440 to 848 px at a 907 px column width, matching renderer aspect ratio, preserved canvas across expansion/tab changes, compact restoration and non-overlapping controls at 1100 px window width. Existing cached 890 Jump geometry exposes six exterior door/lift targets with source HP and an Exterior Doors checkbox. A selected 30,000 HP airlock door takes 4,000 effective damage from Conqueror-7 with shields off and armor at full health, ending at 26,000 HP. No frontend exceptions occurred. Screenshot review confirms the expanded layout. Door geometry uses source mesh bounds; runtime opening/breaching animations are not modeled.
