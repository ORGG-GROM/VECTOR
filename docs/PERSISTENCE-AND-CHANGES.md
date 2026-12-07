# Persistent data and change reports

VECTOR 0.4.8 uses `%LOCALAPPDATA%\VECTOR` by default. The location is shown in DATA under Stat changes. It contains the database, imported geometry and source caches, WebView profile, `preferences.json`, `scenario.json`, queued import preferences and the `changes` folder. Preferences include display/region filters, hidden component categories, opacity, clipping, area overlay, per-ship camera poses, expanded view, graph settings, panel folds, cosmetics, weapon filters and Armor Gate settings. Scenario edits save without requiring Calculate. Calculated results and temporary one-use aim picks are recalculated rather than restored.

When the external profile has no database, the first launch copies an existing `data` folder beside the executable. It publishes the migrated database last and leaves the original folder intact. An existing external profile wins over an older app-local copy. Close the old app before upgrading. Subsequent executable updates use the same external cache. `VECTOR_DATA_DIR` can explicitly choose another persistent directory; it is also used for isolated validation.

## Import queue

The calculator offers **Import target ship** when its model is absent for the active build. If no installation is selected, it opens DATA so the path can be set. IMPORT allows searchable multiple ship selection (Ctrl/Shift) and a serial queue. Imports continue while switching tabs. Pause stops before the next ship; the current import finishes. Failed entries show the error and can be retried. Pending/interrupted entries survive restarts and wait for Resume. Duplicate pending/running jobs are merged. A catalogue build change requires old queued jobs to be removed and queued for the new build.

## Comparisons

Every successful Read local data & activate compares the new weapons, vehicles and components with the preceding active snapshot. Class identity matches records across builds even when UUIDs change. Ports with distinct source names are compared by name, so reordering alone is ignored. Added and removed fields/records are shown as Added/Removed; a missing value remains unknown instead of becoming zero.

Component/equipment mass fields, display names, identity/version metadata and raw source copies are excluded. Vehicle mass is retained. Normalized numeric/boolean/enum statistics, defenses, weapon output, loadouts and component health/resistance/distortion are compared. A source transition is explicitly labelled: new source fields are not automatically game balance changes.

The comparison is committed with statistics and component data in the same SQLite transaction. Complete JSON, summary and plain `.txt` reports are exported to `changes`. A failed export is retried when history opens. The report files remain after data rollback. Failed data activation never publishes a report. No-change updates are recorded too. History filters by category, equipment type, name/class/stat search; results are paged in bounded batches.

The first new update creates history; earlier releases did not keep a complete chronological series. Reports contain sourced changes, not claims that the combat model's estimated equations changed.

In 5.0, IMPORT holds the dataset and model queue. DATA holds history, cosmetics and inspection. Panel collapse, ordnance size filters, viewer background/grid/colors and impact-effect preferences are persistent. Replays are temporary visualizations of recorded events; replay state does not persist or affect simulations.
