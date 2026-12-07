# Local combat data

A fresh install has no bundled catalogue. Use the first-run local scan before choosing a ship or weapon. Previously cached data is retained. The local extractor does not require seed data or an online catalogue.

In IMPORT, detect or enter the installation's Data.p4k, click **Check installed build**, then **Read local data & activate**. VECTOR reads the current DataCore database, English localization and vehicle XML through the bundled importer. No catalogue download is required. Missing source fields remain unknown.

The generated catalogue uses the installation's actual patch, channel and changelist. Weapon damage, penetration, RPM, charge settings, explosions, beam DPS, component durability/resistance/distortion, shield capacity/absorption/resistance/regeneration, armor gates/modifiers, installed equipment and structural HP come from those local sources. Component power/coolant generation comes from the source resource-network state. Derived values such as DPS and distortion recovery duration are calculated from the extracted fields. Existing defense and damage-routing equations remain estimates.

Statistics and component records activate in one SQLite transaction, with the previous database retained for rollback. Extraction logs and a source-labelled catalogue are stored under %LOCALAPPDATA%\VECTOR\cache\<build>\local-scan-*. Complete imports and calculations remain portable after the scan; the persistent cache remains at %LOCALAPPDATA%\VECTOR when updating or moving the executable.

After updating statistics, import the selected ship's geometry. Geometry and statistics must have the same exact source build. A different changelist is never accepted by relabeling older data or by a same-patch bypass. The installed manifest is checked before and after extraction, and caches record the actual source build.

Scattergun alpha and armor gates use one projectile. Pellet count is separate. The simulator resolves pellets individually at the same firing-event time, with each pellet seeing the shields/armor left by preceding pellets. Destruction stops at the first required projectile. Nominal DPS includes pellet count; cached legacy scattergun alpha is converted once to the same per-projectile basis.

The current archive contains development variants as well as player equipment. Utility/dummy weapon records are kept for source identity but omitted from weapon choices. Unsupported fields are not filled with older online statistics. The viewer remains empty until geometry is imported.

AI/NPC-only ship classes, explicitly labelled AI-only variants and unmanned/wreck/mission/test source variants are omitted from all ship selectors. Raw source records remain in the catalogue for reference integrity; player variants with different equipment remain available. This filtering also applies to previously cached catalogues.


### Bounded geometry-import parallelism

Importer 0.3.7 uses up to four workers (leaving one CPU available where possible). Tactical source regions are scheduled in small batches of at most 16. Workers borrow one source mesh, simplify each region with its existing locked-border error bound, and collect results in original region order before writing triangle-to-part mapping. A failed chunk rejects that pending import; the existing cache activation rules are unchanged. Visual LOD simplification remains whole-mesh and the multi-ship queue stays sequential. Source geometry assembly's worker count is bounded too. Import progress includes completed-region counts. Reprocessing an existing 890 Jump source fixture covered 10,168 regions; all three visual LODs and the targeting hull were byte-identical to prior outputs.
