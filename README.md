# VECTOR 5.0 — portable Star Citizen combat analysis

5.0 separates **IMPORT** (dataset updates and searchable ship-import queue) from **DATA** (stat changes, cosmetics and inspection). Attacker and Target panels collapse independently to expand the central viewport. DISPLAY offers a darker configurable background, optional grid and grid color. Ordnance has its own size filter.

**Impact numbers & wakes** automatically plays the first projectile after calculation when enabled (on by default for new profiles). A bright projectile tip draws its trajectory toward the shield, then armor/hull, then its recorded surviving penetration depth. The compact impact-value window can be dragged by its header, collapsed, or reset; its position and collapsed state persist. The trajectory renders in the foreground over hull geometry and impact panels. Ordnance stops at the hull, applies radius falloff to every mapped exposed hull part it reaches, and finishes with a growing blast-radius display; its radius cannot damage hull-protected internal components. Distortion retains its separate shield-gated hull/armor bypass. Only damaged parts show values; a component hit is shown only when the recorded event damages it. Default slow motion gives each damaging stage its own 1.6-second pause, with extra travel time for short depth changes. Select a playback speed for faster/slower local flight, or pause/step through a selected timeline shot. Hull/component positions are measured; shield stand-off is an illustrated offset because shield surface geometry is unavailable. Armor and hull share the sourced entry surface. Effects never change combat calculations or HP. Weapon Lab uses labelled schematic placement without measured geometry. Animation stops at completion or when the view is hidden.

Distortion playback grows its sourced radius at hull impact only when shield-resolved damage reaches the hull. EMP playback grows from the attacker at the scenario's engagement distance, without a projectile trail. The electrical-damage calculation is unchanged. Hull damage coloring uses a separate tactical-surface depth pass, so an independently simplified visual LOD cannot punch holes in the indicator; components remain visible above it.

Importer 0.3.7 simplifies tactical source regions in bounded parallel batches (up to 16 regions per batch and four workers, reduced on small CPUs), sharing one source mesh and preserving source/triangle order. Geometry assembly uses the same worker budget. Ships in the import queue remain sequential to avoid duplicating whole game databases and capital-ship meshes in memory. All four 890 Jump reprocessed GLBs matched the previous outputs byte for byte.

Blast hull impacts have a per-part log with distance, falloff, damage and remaining HP. Damaged hull colors follow remaining HP: yellow above 75%, orange above 50%, red at or below 50%. The shot summary totals hull damage across affected parts; the graph identifies the entry part's HP.

The initial setup guide follows installation → local statistics → model imports → calculation. Dataset controls remain at the top of IMPORT.

VECTOR ships no static ship, weapon or component catalogue. A fresh install starts with **Read local data & start**; select your Data.p4k to extract the real installed build. Existing user caches stay available.

VECTOR stores preferences, imported models, statistics and change history in **%LOCALAPPDATA%\VECTOR**, independently of the executable folder. Existing app-local `data` is migrated on the first launch when no external profile exists; the original folder is retained. For this first upgrade, close the previous app and replace both executables in the existing folder so its `data` folder can be migrated. Subsequent updates can live in a new folder. Keep both executables together.

The calculator can queue an import for its missing target model. In IMPORT, select multiple ships with Ctrl/Shift and queue them for sequential import. The queue continues across tabs; interrupted jobs can be resumed after restarting.

**DATA → Stat changes** compares each local-data activation with the previous active snapshot. Filter by vehicle, weapon, component/equipment type or search. Component/equipment mass and source metadata are excluded; vehicle mass remains a vehicle stat. Every comparison also creates persistent plain-text and JSON files under `%LOCALAPPDATA%\VECTOR\changes`. No-change updates still produce a report. Switching from the older online source may expose newly available fields; these are labelled as source differences rather than verified balance changes.

Armor Gate, exact-build local statistics, per-projectile scattergun alpha and an empty viewer until geometry is imported remain available. See [persistent data and changes](docs/PERSISTENCE-AND-CHANGES.md) and [local data](docs/LOCAL-DATA.md).

Windows x64 · Rust/Tauri 2 · React/TypeScript · Three.js · SQLite

## Run

Keep `VECTOR.exe` and `vector-importer.exe` together. Launch `VECTOR.exe`. Windows 10/11 and WebView2 are required. No installer is used. The external VECTOR cache automatically preserves imports, preferences, scenarios and history when the executable folder is replaced. Back up that cache to transfer the profile to another computer.

Distribution ZIPs deliberately exclude the local `data` folder and all extracted CIG models. After extracting the ZIP, open **IMPORT**, detect or enter `Data.p4k`, check the installed build and read/activate local data. Then select a ship and import its geometry. The installation's changelist must match the active local catalogue. After import, the game installation and network are unnecessary for calculation.

**0.4.5 importer hotfix (importer 0.3.4):** Windows Copy as Path quotes and surrounding whitespace are accepted; an installation folder resolves to its `Data.p4k`. Startup errors now identify the exact archive or `build_manifest.id` path. A missing manifest must be restored through the game installation; build verification is required and is never bypassed. Replace only `vector-importer.exe` while VECTOR is closed to apply this hotfix to an existing 0.4.5 folder; keep your `data` folder.

## Use

**0.4.3:** Weapon source now includes **Ordnance** for ship missiles, torpedoes and bombs. Animus and Boomtube are **Personal / Anti-Vehicle**; ship rocket pods remain **Ship Weapons**. Beam lasers use sourced DPS and a continuous time-based timeline. Click **Set custom shot angle** above Calculate, then click one hull point. The prompt disappears and normal component picking resumes immediately. The picked ray is used for one calculation; subsequent calculations use automatic angles. Geometric intersection is shown separately from penetration reach. Full armor reduces passing hull damage using the sourced multiplier; it does not guarantee first-hit survival. Main thrusters have mint-green hitboxes and maneuvering thrusters yellow hitboxes, with sourced installed-component HP. Identical catalogue choices are merged; mechanically different variants remain labeled separately. See docs/COMBAT.md for the estimated beam/armor and explosion routing and model limits.

The graph legend labels are stacked beside the plot and toggle individual curves without increasing the graph block height. On the time axis, the range ends at the last change in the enabled curves, including distortion shutdown/recovery; flat tails do not extend it. Hull HP is pink. Fire-solution details are below the viewer in the center column; BEST / ALT angle buttons sit directly below Calculate on the right. The area-radius legend appears in the viewer’s upper right. The selected-shot bar and damage flow use blue for shields, brown for armor, orange for components and pink for hull damage, with green surviving-part and red structural-kill states.

1. Choose weapon groups and quantity, target ship and component.
2. In Fire Solution, use **VIEW** for perspective, cardinal and quarter views. Drag to orbit, right-drag to pan and scroll to zoom. **Frame selected component** zooms to its volume. Camera up stays +Y; model, component and collision coordinates are never rotated to compensate for a camera preset.
3. **DISPLAY** controls hull transparency, half-ship clipping, penetration-geometry debug and screenshot/report export. **COMPONENTS** filters core categories only: power plants, coolers, shield generators, quantum/jump drives, guns, turret assemblies, missile racks, radar, relays, main and maneuvering thrusters. Gimbals and utility/furniture attachments are excluded. Selected volumes are orange; a simulated disabled/destroyed target is red.
4. Set shield and armor fractions, then **Calculate Solution**. Geometry searches run in a worker over a cached targeting-hull BVH. Internal targets require hull entry and component-surface intersection; exterior targets must be the first hit. The analytical line remains visible through an opaque hull. Alternatives turn the camera to the selected bearing.
5. Inspect the **Projectile timeline**, stepped health graph and full shot log. The projectile axis separates simultaneous shots; the cursor follows the pointer and previous/next controls inspect one shot at a time. Each selected shot exposes raw → shield → armor → hull/component damage, applied HP loss and overkill. Ordinary guns fire independently at source RPM. Charged weapons wait for charge, then repeat after charge and cooldown. Quantity does not combine projectiles for the armor gate or round destruction up to the full volley.

A projectile that reduces the selected target's current HP to zero ends the minimum-destruction calculation immediately. The result reports the exact shot and firing-cycle count; a first-event kill is labeled **ONE-SHOT DESTRUCTION** with time 0.0 s for ordinary weapons or the first charged firing event for charged weapons. Remaining synchronized guns are not counted as required shots.
6. Weapon Lab calls the same Rust simulator. Its explicit path assumption defaults to 0 metres. Simulation settings expose a time horizon, optional HP override and optional disable threshold. Blank HP uses imported DataCore health if available. Unknown disable thresholds remain unknown.

Scourge appears under **Personal / Anti-Vehicle** with quantity 1 and Full charge by default. Its sourced alpha is 24,000, charge is 2 s, cooldown 0.5 s, magazine 5, range 200 m and base penetration 1.2 m. Minimum charge uses the sourced unmodified 80 alpha; partial interpolation is unavailable because the source disables that bonus. Overcharge waits 3 s and retains the sourced maximum alpha. Each magazine round is a separate projectile; reload and area splash propagation are not modeled.

Select structural parts in the existing Target selector. **DISPLAY → Regions → Structure / Both** enables hull-region hover and click selection where imported node names can be mapped. Critical, detachable and ordinary structure retain independent sourced HP. Component and structural results are reported separately. Reimport older anonymous geometry to obtain structural regions; the previous import is preserved in a backup folder.

**DATA → GOOGLY EYES** toggles persistent, cosmetic nose-mounted eyes with moving pupils. They do not enter picking, collision, BVHs or combat data.

The initial-state reference tiles are current-data snapshots, not the timeline's depletion result. Burst/sustained source DPS remains a reference; event timing uses nominal RPM because runtime heat/capacitor timing is unverified.

## Accuracy

- Statistics: 181 weapons / 299 vehicles, pinned `4.10.1-LIVE.12660092`.
- Local source-derived meshes, port transforms and component bounds are shown after import. Without a matching model, the viewer stays empty.
- Component mesh bounds are not verified damage volumes. Invisible source ports may use source inventory bounds, explicitly recorded separately. Unresolved attachments are reported without guessed positions.
- Shield, armor and penetration equations remain **estimates**. Active shield generators regenerate from their sourced rates/delays. No heat, capacitor consumption, shield facing, spread, travel delay or damage falloff is simulated. Source values alone do not prove game mechanics.
- Component destruction is HP reaching zero in this model; it is separate from structural destruction. Disable results require an explicit threshold. Distortion does not subtract physical HP.

See [combat rules](docs/COMBAT.md), [geometry and research](docs/GEOMETRY.md), and [validation](docs/VALIDATION.md).

## Build

Requires Node 22+, pnpm, Rust stable MSVC, Visual Studio C++ tools and WebView2.

```powershell
pnpm install
pnpm test
cargo test --manifest-path src-tauri/Cargo.toml
cargo test --manifest-path importer/Cargo.toml
pnpm build
pnpm tauri build --no-bundle
cargo build --release --manifest-path importer/Cargo.toml
```

Copy `src-tauri/target/release/vector-sc.exe` as `VECTOR.exe` and `importer/target/release/vector-importer.exe` beside it. Lockfiles and the pinned StarBreaker crate sources are included. Browser preview does not duplicate the Rust simulator.

Optional local extraction test:

```powershell
$env:VECTOR_IMPORT_PROOF = '<portable folder>\data\builds\4.10.1-LIVE.12660092\ships'
pnpm test -- scripts/local-import.test.ts
```

The importer can also run directly:

```powershell
.\vector-importer.exe 'C:\StarCitizen\LIVE\Data.p4k' AEGS_Gladius '.\data\builds\4.10.1-LIVE.12660092\ships\AEGS_Gladius' 4.10.1-LIVE.12660092
```

Unofficial community tool, unaffiliated with CIG/RSI. Game content belongs to its respective owners. No process memory access, injection or gameplay automation. The archive is opened read-only during optional import.



### Import reliability in 0.3.3

Large ships simplify each targeting-hull section with a compact local vertex buffer while retaining source-node triangle ownership. The Import panel streams actual importer stages, hull-section counts and elapsed time. Concurrent imports are rejected. Each attempt uses its own staging directory and writes `import.log` while running. Only complete imports are cached or published, and previous geometry is restored if publication fails. Failed attempts retain their logs for diagnosis.


### 0.3.3 controls and handheld weapons

Attacker, center results and target panels scroll independently. The weapon summary includes base penetration and core radius (the ammunition's sourced near radius). Selecting a personal weapon starts within its sourced range if the previous engagement distance was farther; manually increasing distance still produces an explicit out-of-range warning and zero impact damage. The timeline distinguishes rated alpha, arriving impact alpha, hull damage and selected-target damage. Weapon Lab can assign an explicit hull impact part when evaluating an internal component; no unknown geometry is assigned to a fabricated Body hit.

The Vendetta HMG joins Personal / Anti-Vehicle, with sourced 4.10.1 alpha 18.5, 1,000 RPM, capacity 1,000 and range 1,600 m. Its penetration base_distance is zero and near radius is 0.5 m. max_penetration_thickness is a separate source field; it is not substituted for the absent penetration depth. Continuous fire uses individual projectiles, with no charge selector. Nominal RPM is modeled; spin-up, reload and personal-weapon damage falloff remain unmodeled.

### 0.3.4 distortion and EMPs

Distortion is a recoverable electrical load, separate from component durability. Shields block it; hull and armor are bypassed. The selected component must fall inside the sourced area radius, measured to its nearest modeled surface. Shutdown uses the installed component's distortion maximum; cool-off uses its decay delay and rate, minimum shutdown time and recovery ratio. Blue timeline load and a dark blue selected component show the inspected electrical state. Switch the timeline to Time to inspect cooling and recovery after firing ends.

EMP Devices is a separate weapon category with five build-pinned generators: Avenger Warlock, Sabre Raven, Vanguard Sentinel, Hawk and Scorpius Antares. EMP range is measured from the attacker; projectile distortion area is measured from hull impact. Charge, unleash and cooldown timings are sourced. Linear area falloff and recovery field mapping are explicit estimates, not verified in-game equations. Only the selected component is simulated; multi-component EMP damage and downstream ship-system effects are not modeled.

### 0.3.5 zero-shield EMP and falloff diagnostics

A 0% starting shield setting now keeps shields off for the simulation. Regeneration from zero must be explicitly enabled in simulation settings. Positive starting shields still regenerate by default. This fixes shield regeneration during EMP charge silently defeating the zero-shield scenario.

Each electrical event shows its area multiplier and full/zero-damage radii. XJ3's sourced 20/30 m impact-area radii yield 100% through 20 m, 50% at 25 m, 10% at 29 m and 0% at 30 m and beyond under the existing estimated linear area model. Impact-to-component area distance is separate from attacker-to-impact projectile range. The exact in-game falloff curve is unverified.

### 0.3.6 weapon area radius display

Use AREA RADIUS in the 3D viewer toolbar after calculating a solution. It starts off. The selected path weapon's sourced inner radius appears as solid blue rings and a very faint sphere; the outer radius is shown with dashed rings. The legend marks the inner boundary where falloff begins and the outer boundary. Projectile explosions are centered on hull impact; EMP spheres are centered on the attacker. The visual overlay uses ship metres and can be hidden with one click. It does not enter picking, hitbox, collision or combat calculations, change camera framing or simulate additional splash damage on other components.

### 0.3.7 shield quadrants

Target settings now include sourced/override shield layout beneath shield health. Quadrant ships get independent Front/Aft/Port/Starboard capacity allocations and remaining-health controls, plus Reset 25% Each. Auto follows the pinned source layout: Idris is Quadrant, S2 Vanguard is Bubble. Fire Solution selects the face from the solved ship-local bearing; Weapon Lab provides a face selector. At default full health, the Idris's 2,112,000 HP becomes 528,000 per quadrant. Only the struck quadrant absorbs the shot, so full untouched faces do not protect an empty struck face. Regeneration and shield-response curves use the selected face; other faces regenerate independently. The timeline labels the struck face and reports all pools.

Four-sector bearing classification and regeneration sharing are explicitly estimated. Capacity allocations conserve total HP; reset restores equal capacity shares while preserving remaining-health percentages. Changing master shield health sets all faces together. Zero master health preserves the previous shields-off behavior.

### 0.3.8 compact shield controls

Calculate Solution now precedes both armor and shield settings, with armor directly above shields. Each quadrant starts folded, showing its face and current/capacity HP; expand a face to edit allocation or health, and fold it again independently.

### 0.3.9 shield and power lifecycle

Shield energy now belongs to its installed generator. Destruction, durability disable or distortion shutdown removes that generator’s contribution on every face. The last active power plant going offline shuts all generators down; another active plant keeps shields working. After distortion recovery, shields restart from zero using sourced regeneration and downed delay; destroyed components cannot recover. Timeline status records the cause and separates system-collapse HP loss from projectile absorption. The folded Initial system availability controls allow already-destroyed/shut-down generators or power plants to be included in a scenario.

### 0.3.10 navigation and persistent workspace

Centered main navigation uses equal-sized buttons. Attacker and Target are column headers. VIEW / DISPLAY / COMPONENTS are stacked exclusive menus. The application version sits beside the dataset build at the top right; the decorative offline footer is removed. A real import status strip stays visible across all tabs, with live stage text and an indeterminate progress bar during work. Import fields, busy state and diagnostics stay mounted across navigation, preventing a second UI import while the first is running.

The viewer, parsed meshes, collision data, camera and display filters remain mounted across tabs; hidden rendering and cosmetic animation pause. Fire Solution and Weapon Lab retain separate results and timeline controls, with shared scenario settings. Changing the scenario invalidates both result caches. New imports refresh the viewer only when they affect the currently selected ship. Simulation Settings uses a distinct shield-regeneration block.

0.4.2 corrects Boomtube using its fired ammunition (41,000 blast damage; 1.5 m damage radius; 2,160 m nominal range) and migrates the older cached record. Custom angles apply to one calculation; subsequent calculations automatically search for angles.

0.4.3 restores weapon names and the localized Yebira III pod, adds a ship-weapon size filter, and adds an optional Calculation Sparks toggle under Data > Cosmetics. Sparks bounce off visible controls, expire within each short burst and do not affect combat, picking or input.

0.4.4 triples Calculation Sparks to 216 particles per press, with a 432-particle overlap cap.

0.4.5 increases Calculation Sparks to 1,000 particles per press, with a 2,000-particle overlap cap.

### 0.4.6 ship view and doors
The ship name/manufacturer is now a compact overlay, freeing the space previously used by its header. Expand view (top right of the canvas) grows the view toward a square within the available middle-column width and window height; Compact view restores it. This preference persists, and resizing reuses the model/camera. Hull-mounted imported Door items and door-shaped docking animators are selectable exterior targets with sourced HP and lavender hitboxes, including airlocks, hangar doors and exterior lifts. Exterior Doors in COMPONENTS controls visibility. Existing cached imports gain these targets on load; door controllers and unresolved geometry are excluded. Opening/closing/breaching animations are not simulated. Importer 0.3.5 includes the 0.3.4 path hotfix.
