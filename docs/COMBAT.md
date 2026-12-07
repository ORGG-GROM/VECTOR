# Combat rules — 0.4.1

Weapon Lab and Fire Solution use the same sequential Rust simulator. Every shot reads and updates shared shield/armor state and the independent struck structural-part and component pools before the next shot. Two guns at one timestamp remain separate projectiles.

## Evidence and assumptions

The version-pinned Star Citizen Wiki API records provide damage channels, default-loadout shield response ranges, armor fields and penetration values. CIG's [4.7 armor notes](https://robertsspaceindustries.com/comm-link/Patch-Notes/21070-Star-Citizen-Alpha-47) establish a projectile threshold and reduced protection as armor deteriorates. They distinguish blocking certain small projectiles from blocking all armor damage. The [official shield description](https://robertsspaceindustries.com/galactapedia/article/V8WaX7BnDD-energy-shield) distinguishes energy absorption and reduced ballistic impact. Neither publishes complete 4.10 runtime equations.

This revision replaces the fixed midpoint shield assumption with an explicitly ESTIMATED health-dependent model. Source values do not verify the interpolation curve, field mapping, shield-face aggregation or exact damage routing. The model uses the active target loadout, including replacement generators. No in-game experiments were performed to validate these equations.

## Per-projectile pipeline

For each damage channel, using pre-shot shield fraction S and armor fraction A:

1. Range gate: outside source maximum range, delivered alpha is zero.
2. Shield resistance R = minimum + (maximum - minimum) × S. Absorption B uses the same interpolation on its own range. With shields up, resisted damage = alpha × R, shield absorption = min(remaining shield HP, alpha × (1-R) × B). Armor input is the remaining damage. With shields down, armor input is alpha. Shield HP is decremented immediately. Equal source endpoints remain constant; energy absorption can therefore remain 100% until shield depletion.
3. Compare armor input to source deflection × A. Strict greater-than passes. A failed channel damages neither armor nor hull/components.
4. Armor wear = passing input × armor.resistance_multiplier[channel]. This reduces the armor HP pool. It is separate from the hull damage multiplier; both stages originate from the shield-reduced projectile.
5. Transmitted hull damage = passing input * (1 - (1 - armor.damage_multiplier[channel]) * A), excluding distortion physical HP damage. The sourced multiplier applies at full armor, allowing hull bleed-through after the deflection gate passes. At zero armor this factor is 1: destroyed armor no longer reduces damage. Interpolation at partial armor remains an estimate. Armor wear is separate and the next projectile sees updated health.
6. Penetration depth = base distance × (1-A), recomputed from the pre-shot armor state for every projectile. Component reach requires positive depth and depth >= the measured exterior-hull-entry to component-surface path. Full armor cannot penetrate a zero-length Weapon Lab path. A separately modeled bulkhead can block a route; additional surfaces in the imported hull collision mesh remain part of the measured penetration distance.
7. Component damage = transmitted damage × source component penetration multiplier, conditional on reach. Component HP is clamped at zero. Missing required values are unknown, not invented damage.
8. Transmitted hull damage reduces only the sourced HP pool identified by the entry triangle. Unmapped impacts report structural geometry unavailable. The sum of all ship parts is never used as a homogeneous hull pool. Legacy saved hull-section HP remains a scenario-only fallback. Critical-zero observations are evaluated separately by VehicleKillRuleset.

All channels in one projectile use the same pre-shot armor and shield fractions. They share shield capacity in stable channel order. Ties between guns use group then gun order. First fire is at t=0, subsequent timestamps are cycle × 60 / RPM. Stop on component destruction, exhausted ammunition, time horizon or the 20,000-event limit.

## Destruction and overkill

After shields, target classification, armor, penetration and target resistance have resolved, the simulator compares that projectile's effective target damage with the target's current HP. Applied HP loss is `min(current HP, effective damage)`, remaining HP is clamped with `max(0, current HP − effective damage)`, and overkill is recorded separately as `max(0, effective damage − previous HP)`.

The first projectile that reaches zero defines shots required. Its zero-based firing cycle plus one defines volleys required. Simulation stops at that event for the minimum-destruction result, even if other guns share its timestamp. A first-projectile kill reports one shot, one volley and 0.0 seconds, with `ONE-SHOT DESTRUCTION`. Raw alpha is never compared directly with component HP.

Imported guns and other explicitly exterior target types take shield-reduced direct damage only when geometry supplies a direct route. They bypass hull armor and internal penetration. A missing or occluded geometry route leaves component damage unknown. Internal components still require the shield → armor → positive penetration → component route.

## Inspection

The graph draws horizontal holds and vertical losses, never interpolated slopes. Projectile is the default axis and separates simultaneous shots; Time remains available. Pointer mapping uses the actual inverse SVG screen transform, including letterboxing and display scaling. Previous/next and the projectile slider inspect every event. The shot log defaults to every projectile, with optional transition filtering and 100-row pagination.

The selected-shot summary exposes raw damage, shield resistance, shield absorption, armor input, armor loss, hull damage, component damage and reach. Per-channel event data also records the response coefficients and both armor multipliers. Initial-state reference tiles use the same response and attenuation formulas, but remain static-rate estimates rather than timeline depletion results.

## Limits

Active generators regenerate from sourced rate/delay fields. No spread, travel delay, projectile-flight damage falloff, heat or capacitor simulation. Distortion area falloff is applied separately. Ordinary events use nominal RPM; charged weapons include charge and cooldown. Source component HP is not a disable threshold; disable requires an explicit override. Armor wear, hull damage and component damage are modeled gameplay branches, not a physical energy-conservation model. Formulas and the correspondence of API fields to runtime behavior remain estimates.

## Regression checks

Tests verify independent gun thresholds; depletion and armor changes within a volley; shield response at changing health; exact shield-reduced input through different armor/hull/component multipliers; zero component/hull damage on the first full-armor shot even at path zero; positive damage on the following shot; mixed RPM; ammo limits; unknown geometry; and disable/destruction event counts.


## Active target loadouts (0.3.0)

Replacement items are resolved by UUID against the active-build component catalogue and validated against the actual source item port. Every calculation uses a temporary effective ship definition. Stock/imported records are never overwritten. Swaps invalidate displayed geometry solutions and projectile results in both Fire Solution and Weapon Lab.

Shield generators retain individual HP pools, response curves, sourced regeneration rates and damage/downed delays. The current model apportions projectile damage according to installed maximum capacity; this shared-face weighting is an estimate. Static rate summaries do not include regeneration. The sequential timeline regenerates each generator between firing events after its sourced delay.

Component durability.resistance values are damage-taken multipliers (1 means full damage), applied after shield, armor and reach. Distortion charge uses the installed item's shutdown threshold, decay rate and delay where present; it does not reduce durability HP. Power and coolant segment output are displayed as sourced context; network resource allocation is not simulated. Missing source stats remain unknown.

Source field interpretation: [Star Citizen Wiki component presentation module](https://starcitizen.tools/Module:Entity/Facet/Component). Candidate records and port restrictions: [versioned Star Citizen Wiki API](https://github.com/StarCitizenWiki/API).


## Charged personal weapons — 0.3.1

The pinned [Scourge source](https://api.star-citizen.wiki/api/v2/items/scourge-railgun?version=4.10.1-LIVE.12660092) supplies 24,000 full-charge physical alpha, one projectile per trigger, capacity five, two-second charge, half-second cooldown and three-second overcharge. The ammunition supplies 1.2 m base penetration, 1.61/2.01 m radii, 50 m/s source speed and four-second lifetime. These differ from approximate prompt values. Source alpha already includes its 300× charge bonus; it is never multiplied again. The record's impact/detonation base sum is 80. Minimum charge uses that value. Interpolated partial bonus is disabled in source; partial is unavailable rather than fabricated. Overcharge has no separate sourced damage bonus and retains full alpha.

For each independent gun, the first firing event is charge_duration. Subsequent events are charge_duration + cycle × max(charge_duration + cooldown, 60 / nominal_RPM). Full-charge times are 2, 4.5, 7, 9.5 and 12 seconds. Cooldown completes at fire time + 0.5 seconds. Ammo overrides cannot exceed the five-round magazine without a modeled reload. Damage follows the same stateful shield/armor/penetration/component resolver. Flight time, charge-speed modifiers and area splash onto adjacent parts are not modeled; the sourced effective alpha/range feed the existing point-impact estimate.

## Structural HP and vehicle state — 0.3.1

Source `parts` supplies hierarchy and damage_max. `damage_limits.before_destruction` explicitly identifies CRITICAL parts and their HP; `before_detach` identifies DETACHABLE parts. Remaining positive pools are STRUCTURE. Stable IDs preserve the full hierarchy, source, build and import timestamp. SQLite stores build-scoped structural records and the personal weapon, including migration of existing snapshots.

Importer simplification runs separately for each source mesh region. A contiguous triangle range retains source node ancestry and mesh ID. The collision worker builds an indirect BVH so face identity survives acceleration. Nearest unique exact named part ancestor owns a region; ambiguous or unnamed regions remain UNMAPPED. No Body fallback is used. Derived region bounds support path candidate generation; the actual first hull triangle must belong to the selected part for a structural solution. Replacement components and hull structure remain distinct.

Damage routes shield → entry part → armor response → transmitted structural damage and independent remaining-penetration component branch. Only the identified structural pool changes; damage is not spread across unrelated parts. Structural damage uses the same estimated hull transmission equation already documented above. A projectile can reduce both that pool and an internal component. HP is clamped at zero. Detachable zero pools become DETACHED, ordinary zero pools become DESTROYED without an automatic vehicle kill. Geometry stays stable and receives restrained damage tinting.

`VehicleKillRuleset` separates the observation CRITICAL STRUCTURAL PART DESTROYED from SOFT KILL under `4.10-intended-soft-death-estimate-v1`. It does not claim an explosion or reproduce patch bugs. CIG's [4.10.1 release notes](https://robertsspaceindustries.com/spectrum/community/SC/forum/190048/thread/star-citizen-alpha-4-10-1-live-release-notes/9136697) describe intended ground-vehicle soft death. Exact current runtime thresholds and component-to-vehicle shutdown conditions remain unverified; component destruction is reported independently. The mapping from critical-zero to intended soft death is explicitly ESTIMATED.

The first destructive projectile fixes component counts even if the model continues the chosen impact path to compare structural effects. A critical one-shot stops immediately at that projectile, including inside a synchronized volley. The shot log records entry identity, structural before/damage/after, part destruction, critical destruction and soft-kill observation independently of component damage. Unmapped HP can be inspected and used as an explicit Weapon Lab target; Fire Solution never invents a position.

## Cosmetic isolation

ShipRoot owns a separate GooglyEyesGroup on cosmetic layer 3. Surface sampling uses canonical ship-local orientation and real hull intersections, with a real triangle-centroid fallback for asymmetric hulls. Eyes use shallow procedural white meshes and small black pupils with damped, bounded movement. Only pupil offsets animate; settled pupils stop scene redraws. Eyes never enter collision buffers, picking registries, structural queries, worker BVHs, combat inputs or exported combat JSON. They retain independent opacity and ordinary depth occlusion. The toggle is a local UI preference, not source data.


## 0.3.3 handheld range and arrival diagnostics

The Scourge's 24,000 rating applies to a full-charge projectile. The default engagement distance could exceed its sourced 200 m range; the existing simulator correctly produced zero damage but still displayed rated alpha without identifying the reason. Personal-weapon selection now clamps only an excessive starting distance to the selected weapon's range. Subsequent manual distances remain user-controlled. Each shot reports in_range, weapon_range and impact_alpha, and the timeline explicitly calls out misses beyond range. Structural selected-target damage/applied/overkill now reports the struck hull pool rather than the unrelated component branch. An insufficient component penetration depth does not suppress hull damage at the entry part. Full armor still blocks transmission on the first shot, while shield absorption and armor wear resolve before later shots.

[Vendetta source, pinned 4.10.1](https://api.star-citizen.wiki/api/v2/items/vendetta-hmg?version=4.10.1-LIVE.12660092): 18.5 physical alpha, 1,000 RPM, 1,000-round capacity, 1,600 m range, zero base_distance and 0.5 m near_radius. The source max_penetration_thickness of 0.4 is retained but not conflated with penetration base distance. Exterior direct hits can damage components; internal components require positive depth reaching the measured route. This is the existing estimated combat model, not a claim of verified runtime equivalence.


## Ship modifier audit (0.3.3)

Hull damage uses the selected ship's per-channel `armor.damage_multiplier`; this API field is grouped under armor, but its value remains constant as armor health changes and still applies at zero armor. The separate estimated armor transmission factor is `(1 - pre-shot armor fraction)`. Armor wear instead uses `armor.resistance_multiplier`; these are different branches and fields.

For a penetrating internal hit, component damage uses transmitted hull damage multiplied once by the ship's independent `penetration_multiplier.components`, followed by the installed component's damage-taken modifier. Geometric reach remains a separate gate. Direct exterior hits retain the existing direct-hit branch without hull traversal; they are not treated as penetrating internal hits.

The shipped native calculation was verified with shield and armor health at zero, one 24,000-alpha full-charge Scourge projectile and a reachable 0.5 m internal path: Gladius 0.75 hull / 0.4 component yields 18,000 hull and 7,200 component damage; Arrow 0.75 / 0.3 yields 18,000 / 5,400; Idris-M 0.75 / 1.0 yields 18,000 / 18,000. The initial-state reference agrees with the projectile timeline. No production calculation changes were needed and neither modifier was added a second time.

## Distortion and EMPs (0.3.4)

Distortion bypasses the armor wear, hull damage and ballistic penetration branches entirely. Active shields prevent electrical load reaching components. Shield-break residual is eligible in that same firing event. Source component distortion resistance multiplies electrical damage, independently of physical hull and penetration modifiers. Distortion never subtracts component durability HP, armor HP or structural HP.

Projectile distortion uses ammunition explosion inner/outer radii centered on hull impact. Geometry checks nearest-point distance to the selected oriented component volume, in ship metres. EMP uses its inner/outer radius centered on the attacker. The current area model applies full damage inside the inner radius, linearly falls to zero at the outer radius, and applies zero outside. This falloff is an estimated interpretation of sourced radius fields. Shields use attacker-to-hull distance for EMP attenuation; residual component damage additionally uses the component's area factor, without multiplying attenuation twice. Missing geometry/radius/threshold is reported as incomplete; no successful shutdown is invented.

Electrical charge accumulates per firing event. At charge >= source distortion maximum, the component shuts down. Each electrical hit resets the decay delay. Charge then decreases at source decay_rate, clamped at zero. Recovery requires both source shutdown_time since shutdown and charge <= maximum × recovery_ratio. This timing/ratio mapping is estimated; missing required recovery fields leave recovery unconfirmed. Further hits can delay recovery by raising charge and resetting the decay delay. The first shutdown remains a historical disable metric, while current shutdown and charge can recover. Time-axis events continue through the requested horizon after ammunition ends, preserving instantaneous hits and continuous cool-off.

EMP records are extracted from the installed DataCore database, with source build attribution. First pulse occurs after charge_duration, then pulses repeat after charge + unleash + cooldown. EMP alpha is electrical damage, never multiplied by a personal-weapon charge bonus. Only the selected component's state is modeled, not all systems in the sphere or downstream shield/power behavior.

## Zero-shield scenario correction (0.3.5)

The original model treated the shield slider only as initial HP. Sourced regeneration during a charged EMP's 26-second charge restored shields before firing, despite the UI still showing 0%. Zero now means shields off throughout the scenario unless simulation.shield_regeneration is explicitly true. A positive initial shield setting enables regeneration by default; explicit false can disable it. Regeneration for normally active shields depleted by fire still follows source delays/rates.

Falloff arithmetic is unchanged: area_factor=1 inside the inner radius, (outer-distance)/(outer-inner) in the outer band, and 0 at/beyond the outer radius. Electrical damage is shield-resolved damage × area factor × component distortion resistance. For EMP, the area factor used on shield impact and the factor at the component are reconciled without multiplying attenuation twice. Per-event radius/factor fields and UI now expose the calculation. Radius data is sourced; this linear curve remains an estimate.

## Area visualization (0.3.6)

The off-by-default AREA RADIUS button draws the selected path weapon's sourced inner radius as a faint sphere with solid great-circle rings, and its larger outer radius as dashed rings. Projectile explosions use the selected solution's hull impact; EMP uses impact + outward bearing × engagement distance, matching the calculation origin. Radii use the same world-space metre scale as ship geometry. This is a cosmetic overlay on a separate layer, excluded from raycasting, collision and combat state. It neither changes camera framing nor introduces physical splash simulation onto additional parts/components.

## Shield faces (0.3.7)

Auto uses the pinned ship shield.face_type: Bubble retains one pool, Quadrant splits it into Front, Aft, Port and Starboard. S2 Vanguard is sourced Bubble, while S4 Idris is sourced Quadrant; generator size alone is not used to override the ship layout. Manual Bubble/Four-quadrant overrides are explicit scenario assumptions.

Default capacity shares are 25% per quadrant. Scenario shield_allocations is normalized to sum to one; changing one allocation in the UI redistributes the remaining share proportionally across the other three. Each face has independent initial remaining health, defaulting to the master shield fraction. The master slider sets all faces together; individual controls update the master to their capacity-weighted average. Reset 25% Each resets capacity distribution, preserving each face's health percentage. Active loadout capacity, including replacement generators, supplies the HP pool.

Fire Solution sends the solved ship-local outward direction and impact point. The face is the dominant horizontal X/Z bearing: -Z Front, +Z Aft, -X Port, +X Starboard. Vertical bearings use the impact point. These four wedge sectors and boundary tie rules are estimates; actual shield collision surfaces are unavailable. Weapon Lab uses its explicit selected face. Switching alternate bearings recalculates the corresponding face.

A projectile reads/mutates only that face's HP. Installed generator capacity and regeneration rate are scaled by the face allocation; source resistance/absorption interpolate using that face's remaining fraction. Per-generator damage/downed delays remain independent. Other faces cannot absorb spillover from a depleted face. Unhit faces regenerate independently from their own initial state. Per-shot and result snapshots report all faces, selected-face HP and the whole-ship sum. The blue shield graph and initial-state depletion reference use the selected face rather than total HP. Zero allocation correctly passes the projectile through instead of swallowing damage. Zero master health still keeps shields off unless regeneration is explicitly enabled.

### Generator and power availability (0.3.9)

Each face stores per-generator energy. Installed port IDs bind the selected component’s durability/disable/distortion state to its generator. Going offline zeros that generator across all faces and prevents both blocking and regeneration. Raw damage is apportioned across operational capacity only, so an offline generator cannot swallow or resist a share of a projectile. All sourced power-plant ports are counted: any active plant allows shields, and loss/shutdown of the last one zeros every generator. Initial simulation.component_states are keyed by full port ID (ACTIVE, DESTROYED, SHUTDOWN or DISABLED). Unspecified other components start active; only the selected component receives incoming damage. This models availability rather than detailed power output/budgets or area damage to multiple components.

Temporary distortion recovery re-enables eligible generators from zero, with sourced downed delay measured from recovery. It never restores the old stored shield HP. Destruction and physical disable stay offline. Per-shot shield_damage reports absorbed projectile damage; shield_collapsed_hp separately records selected-face energy lost through system shutdown. Each face snapshot exposes operational max_hp and installed_max_hp; the result exposes generator availability, power availability, operational capacity and lifecycle events. Static initial-state references respect explicitly offline systems.


## Ordnance, continuous beams and custom rays (0.4.0)

Ordnance is a separate weapon-source category. The pinned local DataCore supplies 69 ship missiles, torpedoes and bombs, plus Animus. Animus fires three individual 1,100-alpha missiles after its one-second charge, at 0.2-second intervals. The minimum-destruction count stops at the first required missile. Other ordnance is a finite payload sequence; unknown reload cadence is not converted to sourced RPM or sustained DPS. Range is sourced lock range where positive, otherwise nominal speed times maximum lifetime; bombs with no range field represent an explicitly placed impact. This is an impact analysis, not a guidance, interception or arming simulation.

Explosive ordnance uses source inner/outer radii in metres, but its blast does not penetrate the hull. Being inside that radius never grants reach to an internal component, even at zero armor or after the struck structural part loses its HP. Ordnance still damages the struck shield/armor/hull under the existing defense model. A selected visible exterior target requires an unobstructed route and receives shield-resolved blast damage with estimated linear radius falloff. Unknown exposure does not invent an internal hit. Distortion retains its separate shield-gated area path through hull and armor. Ordnance hull splash is evaluated per mapped structural part using its nearest exposed triangle surface inside the radius. Hull between detonation and that surface blocks reach; unmapped geometry is not assigned invented HP. Each part receives one hit at the minimum visible surface distance, not one hit per triangle. Shield-resolved channel damage is reduced by the radius factor before checking the local armor gate and hull transmission. The existing pre-shot armor fraction is shared; global armor wear is not duplicated once per hull part. Internal component splash remains blocked. In replay, the final stage grows the sourced blast-radius overlay at the detonation point; it does not draw an internal penetration cone.

Beam lasers use sourced channel DPS multiplied by elapsed time. A 0.05-second numerical integration step updates shared shields, armor wear, hull damage and component damage; a partial final interval uses its actual duration. This interval is neither projectile alpha nor a weapon rate of fire. Continuous damage bypasses the discrete projectile alpha/deflection gate, while shields, armor attenuation, range, resistance and available penetration depth remain in the routing. This continuous erosion mapping is estimated, rather than a verified in-game beam/armor equation. Heat, capacitors and ramp timing remain unmodeled. Beam groups expose time to destruction and integration steps, and never label an interval a one-shot kill or count integration steps as required projectiles.

Custom shot angle fixes the ray from the camera through a clicked hull point. It uses the same metre-scaled BVH, structural triangle mapping, shield bearing and penetration calculation as optimized solutions, but does not search alternate angles. A miss of the selected component leaves its HP unchanged while the struck, mapped hull part receives applicable damage. Explosive and distortion area reach still use the component's actual distance from the impact. Targeting a structural part directly selects the clicked entry part.

Main and maneuvering thruster volumes are exterior targets. The catalogue includes pinned local component health records; imported geometry supplies installed port identity and location. Main thrusters are mint green and maneuvering thrusters yellow before selection/state overrides. Hornet Mark II health follows the actual installed component record, rather than a value guessed from the ship name.

Selection cleanup merges mechanically identical records and prefers ordinary weapon classes. Differing sizes, damage, capacitor/heat/firing data, shield configurations and meaningful ship variants remain distinct. Raw UUIDs are retained for installed loadouts and saved scenarios. The 0.4.0 audit removes four repeated weapon choices, four development payload records and eight repeated ship skin choices; 251 raw weapon records remain available to the backend.


## 0.4.1 corrections (supersedes earlier release behavior)

Custom-angle picking is a one-click action with an on-view prompt, automatic exit after a successful hull pick, Escape cancellation. The custom pick is consumed by one calculation; the next Calculate uses automatic angles. Its ray/OBB intersection flag is independent of penetration distance, hull exits and obstruction status. A ray crossing a selected volume shows its measured entry-to-component distance even with insufficient penetration. Gaps or detached meshes along a fixed ray do not invent a target miss; separately modeled bulkheads can still prevent physical reach. A genuine miss keeps the displayed ray on its actual line instead of drawing toward the target center. Occluded exterior equipment uses the hull/armor/penetration route, while directly visible exterior equipment keeps direct damage routing.

Player selections use readable platform/size labels for PDC, capital and bespoke variants. Raw class names remain available as source data, rather than being appended to ordinary gun names. Animus and Boomtube appear under Personal / Anti-Vehicle. The fired Boomtube ammunition has one loaded 41,000-alpha blast (20,000 physical + 21,000 energy), with inner/outer damage radius 1.5 m and nominal range 2,160 m (135 m/s x 16 s). Its ammunition reference supersedes the unused container missile component, which incorrectly supplied 1,500 alpha in 0.4.1. Separate 20 physical contact damage is recorded but not added to the blast-area estimate. Reload/re-arming cadence is unverified and no extra loaded rounds are invented. Ship rocket pods remain Ship Weapons; Ordnance contains ship missiles, torpedoes and bombs.

Hull bleed-through now uses the sourced armor damage multiplier at full armor, interpolating to 1 at zero armor. Deflection still checks shield-reduced damage first. A large first projectile can immediately destroy a struck critical hull pool even while armor starts at 100%. Ballistic internal-component depth remains a distinct condition; explosive payloads use their sourced area distance/falloff after shield and armor damage reduction. Earlier full-armor hull-immunity and permanent zero-armor mitigation statements are obsolete.

CIG's 4.10 armor release notes identify armor damage reduction as health-dependent and remove reduction from depleted armor: https://robertsspaceindustries.com/en/comm-link/Patch-Notes/21293-Star-Citizen-Alpha-410 . The source armor multipliers are pinned local/API data; the partial-health interpolation remains estimated rather than a confirmed runtime equation.


In 0.4.2, automatic angles are the default for each Calculate action. Picking a custom angle arms it for one successful calculation, then the next calculation uses automatic angles without a reset button. The prior result remains visible until recalculated; custom intent is not restored from saved scenarios.


### 0.4.3 catalogue and cosmetic controls
Weapon labels retain their localized source names, including named mass drivers. The nine-S3 Firestorm pod is localized as Yebira III in the pinned English game file. Ship Weapons exposes all available sourced sizes next to the source selector without changing existing fire groups when a filter changes. Calculation Sparks is an off-by-default, persisted cosmetics toggle. Its short screen-space particle bursts have gravity and swept collisions with visible controls. This effect has no effect on combat or viewer picking, consumes no pointer events and has no idle rendering loop.


### Electrical replay and structural rendering

Distortion replay grows its sourced inner/outer area at hull impact only after shields allow positive residual damage through. It does not animate a physical projectile into the component. EMP replay starts its growing pulse at impact + outward bearing × engagement distance (the attacker), with no projectile trail or hull-impact flight. The radius remains visible during the recorded electrical-load stage. Missing inner-radius data stays unknown. No simulator equations or recoverable distortion state are changed by these visuals.

Structural damage overlays use a separate depth pass from the same tactical hull used to construct their region triangles. Overlay colors depth-test against that surface rather than an independently simplified visual LOD. Rear surfaces remain occluded, clipping applies to both passes, and component hitboxes render afterward. No targeting vertices, collision normals or world-space distances are offset to fix the appearance.


### Hull blast records and remaining-HP colors

Physical ordnance falloff is full damage through the sourced inner radius, linear between sourced inner and outer radii, and zero beyond the outer radius (zero at the outer boundary when the radii differ). Equal radii mean a constant inner sphere with an abrupt cutoff. The interpolation remains an estimate from the available radius fields, not a verified runtime explosion curve. Electrical distortion keeps its existing separate calculation.

Every shot records per-part distance, radius factor, incoming damage, actual HP lost, overkill and before/after HP. Duplicate geometry belonging to one part cannot multiply damage. Secondary critical-part destruction can trigger a structural soft kill; selected-part counts still stop at the first projectile destroying that selected part. The projectile summary reports total hull damage and total actual HP loss, while the graph is explicitly the entry hull part's HP. Replay rewinds all affected parts for an earlier shot.

Only damaged hull surfaces receive health colors: yellow for remaining HP >75%, orange for >50% through 75%, red for >0% through 50%, and dark red at zero. Untouched hull surfaces keep their ordinary appearance.
