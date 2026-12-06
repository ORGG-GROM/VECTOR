# Armor Gate

Included in VECTOR 0.4.7 on `main`.

The fourth navigation tab lists weapons on the left and ship state on the right. Choose a ship, shield health, armor health and, for sourced quadrant shields, the attacked face. Size, damage type, result and name filters narrow the list. Expand any row for shield resistance, shield absorption and per-channel armor thresholds. Target state is saved independently of Fire Solution.

Every weapon starts against the same selected state. The overview calls the existing Rust combat simulator for one projectile at normal incidence and zero travel distance, using full charge when applicable. Shields resolve before armor. A channel passes only when its damage reaching armor strictly exceeds the current gate. Armor health scales the sourced base threshold; shield health affects the incoming damage. Sourced quadrants default to one quarter of the total pool.

Distortion is labeled separately because it bypasses armor when shields cease blocking it. Component area reach and shutdown are not checked here. Continuous beams are identified separately instead of inventing projectile alpha. Missing source inputs produce Unknown results.

Passing the gate does not guarantee component penetration, range, area reach, or destruction. This overview uses the existing estimated combat rules, not newly verified in-game equations. Use Fire Solution or Weapon Lab for the complete path and timeline.

Validation: 110 Rust application tests and 56 frontend tests passed. Windows native checks verified the fourth tab, size/damage/result filters, expanded channel details, shield blocking, armor-state changes, sourced quadrant capacity and state preservation across tabs. Three optional local-import integration tests were skipped; the importer is unchanged.

VECTOR 0.4.7 is the main release. The original 0.4.6 archive and stable Git branch remain preserved. The viewer stays empty until matching geometry is imported; built-in approximations no longer load automatically.

## Game patch compatibility — November 8, 2026

Statistics can now be rebuilt directly from the selected installation, including 4.10.2-LIVE.12913470. Select Data.p4k, check the installed build, and read local data in DATA. The generated catalogue matches the actual installed changelist; published online versions are not required. See [local data](LOCAL-DATA.md).

The Data screen checks the local manifest before enabling model import. Updating local data activates current weapon, component and ship statistics atomically. Model imports still require an exact build match, and old geometry remains in its original cache. Missing/malformed manifests are errors; changing only a build label or allowing a same-patch mismatch is not supported.

Patch-handling validation: 116 application Rust tests, 10 importer tests and 56 frontend tests pass. Three optional local-import tests remain skipped. Native Windows checks verify the real installed changelist is shown, incompatible imports are disabled, and direct import IPC rejects the mismatch before staging.

## Catalogue shrink guard correction

The original update guard compared the entire augmented weapon list, including build-specific bundled ordnance, against a newly downloaded list without those supplements. It incorrectly rejected a complete update from 252 total weapon records to 181 even though the ship-weapon endpoint still contains 174 records and the vehicle catalogue grows from 299 to 310.

The guard now compares ship-gun records to ship-gun records and vehicles to vehicles. A real loss greater than 20% still rejects activation and reports the affected category and counts. Complete pagination, record identity, unique UUID and exact record-build validation remain enforced. Supplemental data is never copied between game builds to inflate counts; ordnance absent from the new build remains unavailable.

Automatic Gladius/Arrow schematics are removed. Component catalogue downloads take a snapshot of the dataset and release the engine lock before network access. Geometry imports remain isolated by build.

Validation now includes 118 application Rust tests, with regressions for supplemental record changes, the 20% boundary, genuine ship-gun and vehicle loss, and mixed-build rejection. The native Windows updater successfully downloads and activates 4.10.2-LIVE.12881860 (174 ship guns, 181 total weapons, 310 vehicles), retains the installation mismatch warning for 12913470, and restores the complete original catalogue through rollback. This corrects catalogue updates; it does not make a different changelist compatible with the installed archive.
