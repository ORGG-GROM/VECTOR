use crate::models::*;
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::{
    collections::HashSet,
    fs,
    path::{Path, PathBuf},
    time::Duration,
};
pub const SOURCE: &str = "https://api.star-citizen.wiki/api";
pub fn connect(root: &Path) -> Result<Connection> {
    fs::create_dir_all(root)?;
    let c = Connection::open(root.join("vector.sqlite"))?;
    c.busy_timeout(Duration::from_secs(5))?;
    c.execute_batch(include_str!("schema.sql"))?;
    Ok(c)
}
pub fn empty()->Dataset { Dataset{build:String::new(),channel:"live".into(),refreshed:String::new(),weapons:vec![],ships:vec![]} }
pub fn initialize(root:&Path)->Result<()> {let _=connect(root)?;Ok(())}
#[cfg(test)]
pub fn seed(root:&Path)->Result<()> {initialize(root)?;if load(root)?.build.is_empty(){activate(root,&crate::test_fixtures::dataset(crate::test_fixtures::BUILD))?;}Ok(())}
pub fn validate(d: &Dataset) -> Result<()> {
    if d.build.is_empty() || d.weapons.is_empty() || d.ships.is_empty() {
        return Err(AppError::new(
            "INCOMPLETE_DATASET",
            "Build, weapons or vehicles missing",
        ));
    }
    for list in [&d.weapons, &d.ships] {
        let mut ids = HashSet::new();
        for r in list {
            let id = r["uuid"]
                .as_str()
                .filter(|x| !x.is_empty())
                .ok_or_else(|| AppError::new("INVALID_RECORD", "Missing UUID"))?;
            if !ids.insert(id) || r["version"] != d.build || !r["name"].is_string() {
                return Err(AppError::new(
                    "INVALID_RECORD",
                    "Duplicate UUID, absent name or mixed build",
                ));
            }
        }
    }
    Ok(())
}
pub fn activate(root: &Path, d: &Dataset) -> Result<()> {
    activate_with_components(root,d,None)
}
pub fn activate_with_components(root: &Path, d: &Dataset, components: Option<&[Value]>) -> Result<()> {
    activate_with_report(root,d,components,None)
}
pub fn activate_with_report(root: &Path, d: &Dataset, components: Option<&[Value]>, report:Option<&crate::history::Report>) -> Result<()> {
    validate(d)?;
    let source=if d.weapons.first().is_some_and(|w|w["source_kind"]=="LOCAL_DATACORE") {"Local Data.p4k / DataCore"} else {SOURCE};
    if let Some(items)=components {let mut ids=HashSet::new();if items.is_empty() || items.iter().any(|i|i["version"]!=d.build || !i["uuid"].as_str().is_some_and(|id|ids.insert(id))){return Err(AppError::new("INVALID_RECORD","Invalid local component identities or build"));}}
    let mut c = connect(root)?;
    let exists: i64 = c.query_row("SELECT count(*) FROM active_dataset", [], |r| r.get(0))?;
    if exists > 0 {
        c.backup(
            rusqlite::DatabaseName::Main,
            root.join("previous.sqlite"),
            None,
        )?;
    }
    let tx = c.transaction()?;
    if let Some(items)=components {
        tx.execute_batch("CREATE TABLE IF NOT EXISTS component_catalogue(build TEXT,id TEXT,json TEXT,PRIMARY KEY(build,id));")?;
        tx.execute("DELETE FROM component_catalogue WHERE build=?1",[&d.build])?;
        for item in items {tx.execute("INSERT OR REPLACE INTO component_catalogue VALUES(?1,?2,?3)",params![d.build,item["uuid"].as_str(),item.to_string()])?;}
    }
    tx.execute(
        "INSERT INTO game_builds VALUES(?1,?2,?3,?4,?5,?6) ON CONFLICT(id) DO UPDATE SET source=excluded.source,last_updated=excluded.last_updated",
        params![
            d.build,
            d.channel,
            d.build.split('-').next(),
            d.build.rsplit('.').next(),
            source,
            d.refreshed
        ],
    )?;
    tx.execute("DELETE FROM staging_records", [])?;
    // Replace this build's complete snapshot; otherwise a same-build refresh
    // would retain removed records and repeatedly report phantom removals.
    for table in ["ship_loadouts","ship_components","weapons","ships","items","ammunition","shields","armor","manufacturers","structural_parts"] {
        tx.execute(&format!("DELETE FROM {table} WHERE build=?1"),[&d.build])?;
    }
    for (kind, records) in [("weapons", &d.weapons), ("ships", &d.ships)] {
        for record in records {
            tx.execute(
                "INSERT INTO staging_records VALUES(?1,?2,?3,?4)",
                params![kind, record["uuid"].as_str(), d.build, record.to_string()],
            )?;
        }
    }
    for w in &d.weapons {
        let id = w["uuid"].as_str().unwrap();
        tx.execute(
            "INSERT OR REPLACE INTO items VALUES(?1,?2,?3,?4,?5)",
            params![
                d.build,
                id,
                w["class_name"].as_str(),
                w["name"].as_str(),
                w.to_string()
            ],
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO weapons VALUES(?1,?2,?3,?4,?5)",
            params![
                d.build,
                id,
                number(w, "/vehicle_weapon/rpm"),
                number(w, "/vehicle_weapon/damage/alpha_total"),
                w.to_string()
            ],
        )?;
        let a = if w["ammunition"].is_object() {
            &w["ammunition"]
        } else {
            &w["vehicle_weapon"]["ammunition"]
        };
        if let Some(aid) = a["uuid"].as_str() {
            tx.execute(
                "INSERT OR REPLACE INTO ammunition VALUES(?1,?2,?3,?4,?5,?6)",
                params![
                    d.build,
                    aid,
                    number(a, "/penetration/base_distance"),
                    number(a, "/penetration/near_radius"),
                    number(a, "/penetration/far_radius"),
                    a.to_string()
                ],
            )?;
        }
    }
    for s in &d.ships {
        let id = s["uuid"].as_str().unwrap();
        tx.execute(
            "INSERT OR REPLACE INTO ships VALUES(?1,?2,?3,?4,?5)",
            params![
                d.build,
                id,
                s["class_name"].as_str(),
                s["name"].as_str(),
                s.to_string()
            ],
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO armor VALUES(?1,?2,?3,?4)",
            params![
                d.build,
                id,
                number(s, "/armor/health"),
                s["armor"].to_string()
            ],
        )?;
        tx.execute(
            "INSERT OR REPLACE INTO shields VALUES(?1,?2,?3,?4)",
            params![
                d.build,
                id,
                number(s, "/shield/hp"),
                s["shield"].to_string()
            ],
        )?;
        if let Some(mid) = s["manufacturer"]["uuid"].as_str() {
            tx.execute(
                "INSERT OR REPLACE INTO manufacturers VALUES(?1,?2,?3)",
                params![d.build, mid, s["manufacturer"].to_string()],
            )?;
        }
        fn ports(
            tx: &rusqlite::Transaction,
            build: &str,
            ship: &str,
            ps: &Value,
            parent: &str,
        ) -> Result<()> {
            if let Some(ps) = ps.as_array() {
                for p in ps {
                    let name = format!("{}{}", parent, p["name"].as_str().unwrap_or("unknown"));
                    tx.execute(
                        "INSERT OR REPLACE INTO ship_loadouts VALUES(?1,?2,?3,?4)",
                        params![build, ship, name, p["equipped_item_uuid"].as_str()],
                    )?;
                    tx.execute(
                        "INSERT OR REPLACE INTO ship_components VALUES(?1,?2,?3,?4,?5,?6,?7)",
                        params![
                            build,
                            ship,
                            name,
                            p["equipped_item_uuid"].as_str(),
                            p["type"].as_str(),
                            number(p, "/health"),
                            p.to_string()
                        ],
                    )?;
                    ports(tx, build, ship, &p["ports"], &format!("{name}/"))?;
                }
            }
            Ok(())
        }
        ports(&tx, &d.build, id, &s["ports"], "")?;
    }
    tx.execute(
        "INSERT OR REPLACE INTO raw_source_metadata VALUES(?1,?2,?3,?4)",
        params![d.build, source, format!("cache/{}", d.build), d.refreshed],
    )?;
    tx.execute("INSERT OR REPLACE INTO ruleset_metadata VALUES('4.10-estimate-v1','ESTIMATED','docs/COMBAT.md')",[])?;
    tx.execute("INSERT INTO active_dataset VALUES(1,?1,NULL) ON CONFLICT(singleton) DO UPDATE SET previous=active_dataset.build,build=excluded.build",[&d.build])?;
    tx.execute("DELETE FROM staging_records", [])?;
    if let Some(report)=report {
        tx.execute("INSERT INTO stat_change_reports(id,json) VALUES(?1,?2)",params![report.id,serde_json::to_string(report)?])?;
    }
    tx.commit()?;
    Ok(())
}
pub fn load(root: &Path) -> Result<Dataset> {
    let c = connect(root)?;
    let current:Option<(String,String,String)>=c.query_row("SELECT b.id,b.channel,b.last_updated FROM game_builds b JOIN active_dataset a ON a.build=b.id",[],|r|Ok((r.get(0)?,r.get(1)?,r.get(2)?))).optional()?;
    let Some((build,channel,refreshed))=current else {return Ok(empty());};
    let read = |table: &str| -> Result<Vec<Value>> {
        let mut stmt = c.prepare(
            &format!("SELECT json FROM {table} WHERE build=?1 ORDER BY name").replace(
                "ORDER BY name",
                if table == "ships" {
                    "ORDER BY name"
                } else {
                    "ORDER BY id"
                },
            ),
        )?;
        let rows = stmt.query_map([&build], |r| r.get::<_, String>(0))?;
        let mut out = vec![];
        for r in rows {
            out.push(serde_json::from_str(&r?)?)
        }
        Ok(out)
    };
    let ships = read("ships")?;
    {
        let tx = c.unchecked_transaction()?;
        for ship in &ships {
            for part in crate::structure::parts(ship, &build, &refreshed) {
                tx.execute(
                    "INSERT OR REPLACE INTO structural_parts VALUES(?1,?2,?3,?4)",
                    params![
                        build,
                        ship["uuid"].as_str(),
                        part["id"].as_str(),
                        part.to_string()
                    ],
                )?;
            }
        }
        tx.commit()?;
    }
    Ok(Dataset {
        weapons: {
            let mut ws = read("weapons")?;
            for w in &mut ws {
                crate::weapons::normalize(w);
            }
            ws
        },
        ships,
        build,
        channel,
        refreshed,
    })
}
pub fn check_for_installation(p4k: Option<&str>) -> Result<Value> {
    let path=p4k.filter(|p|!p.trim().is_empty()).ok_or_else(||AppError::new("INSTALLATION_REQUIRED","Select or detect your Data.p4k above before updating. Combat statistics are rebuilt from the installed files."))?;
    let archive=crate::installation_inputs::archive_path(path);
    let manifest=crate::installation_inputs::installation_manifest(&archive).map_err(|e|AppError::new("INSTALLATION",e.to_string()))?;
    let build=crate::installation_inputs::source_build(&manifest,"");
    Ok(json!({"data":{"code":build,"channel":if manifest["Data"]["Tag"]=="public"{"live"}else{"test"}},"source_kind":"LOCAL_DATACORE","meta":{"processed_at":manifest["Data"]["BuildDateStamp"]},"installation":{"changelist":manifest["Data"]["RequestedP4ChangeNum"],"statistics_exact":true}}))
}
pub fn validate_refresh(old: &Dataset, new: &Dataset) -> Result<()> {
    validate(new)?;
    // The vehicle-weapons endpoint supplies WeaponGun records. Personal weapons,
    // EMPs and build-specific local ordnance are separate sources, and must not
    // inflate the baseline used to detect an incomplete endpoint response.
    let guns = |d: &Dataset| d.weapons.iter().filter(|w| w["type"] == "WeaponGun").count();
    for (label, before, after) in [
        ("Ship weapon", guns(old), guns(new)),
        ("Vehicle", old.ships.len(), new.ships.len()),
    ] {
        if after * 10 < before * 8 {
            return Err(AppError::new("SUSPICIOUS_DATASET", format!(
                "{label} catalogue shrank by more than 20% ({before} → {after}); active data retained. Separate personal, EMP and bundled ordnance records are excluded from the ship-weapon comparison."
            )));
        }
    }
    Ok(())
}
pub fn rollback(root: &Path) -> Result<Dataset> {
    let mut c = connect(root)?;
    let prev = root.join("previous.sqlite");
    if !prev.exists() {
        return Err(AppError::new(
            "NO_SNAPSHOT",
            "No previous successful snapshot",
        ));
    }
    c.restore(
        rusqlite::DatabaseName::Main,
        &prev,
        None::<fn(rusqlite::backup::Progress)>,
    )?;
    drop(c);
    load(root)
}
pub fn save_scenario(root: &Path, s: &Scenario) -> Result<()> {
    crate::profile::write_json(root,"scenario.json",&serde_json::to_value(s)?)?;
    let c = connect(root)?;
    c.execute(
        "INSERT OR REPLACE INTO user_weapon_groups VALUES(1,?1)",
        [serde_json::to_string(s)?],
    )?;
    Ok(())
}
pub fn load_scenario(root: &Path) -> Result<Value> {
    if let Some(value)=crate::profile::read_json(root,"scenario.json")? {return Ok(value);}
    let c = connect(root)?;
    let mut q = c.prepare("SELECT json FROM user_weapon_groups WHERE id=1")?;
    let mut r = q.query([])?;
    Ok(if let Some(r) = r.next()? {
        serde_json::from_str(&r.get::<_, String>(0)?)?
    } else {
        json!(null)
    })
}
pub fn portable_root() -> Result<PathBuf> {
    crate::profile::root()
}
#[cfg(test)]
mod integration_tests {
    use super::*;
    #[test]
    fn fresh_install_has_no_default_catalogue() {
        let root=std::env::temp_dir().join(format!("vector-empty-{}",std::process::id()));initialize(&root).unwrap();let d=load(&root).unwrap();assert!(d.build.is_empty()&&d.weapons.is_empty()&&d.ships.is_empty());
        let new=crate::test_fixtures::dataset("local-test");validate_refresh(&d,&new).unwrap();activate(&root,&new).unwrap();assert_eq!(load(&root).unwrap().build,"local-test");
    }
    #[test]
    fn existing_cache_is_preserved_without_injected_weapons() {
        let root=std::env::temp_dir().join(format!("vector-existing-{}",std::process::id()));seed(&root).unwrap();let before=load(&root).unwrap();initialize(&root).unwrap();let after=load(&root).unwrap();assert_eq!(after.weapons,before.weapons);assert_eq!(after.ships,before.ships);
    }
    #[test]
    fn atomic_activation_and_rollback() {
        let root = std::env::temp_dir().join(format!(
            "vector-data-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let make = |build: &str| Dataset {
            build: build.into(),
            channel: "live".into(),
            refreshed: "test".into(),
            weapons: vec![json!({"uuid":"w","name":"Weapon","version":build})],
            ships: vec![json!({"uuid":"s","name":"Ship","version":build})],
        };
        activate(&root, &make("4.10.a")).unwrap();
        assert_eq!(load(&root).unwrap().build, "4.10.a");
        let mut bad = make("bad");
        bad.weapons[0]["version"] = json!("wrong");
        assert!(activate(&root, &bad).is_err());
        assert_eq!(load(&root).unwrap().build, "4.10.a");
        let c = connect(&root).unwrap();
        c.execute_batch("CREATE TRIGGER reject_ship BEFORE INSERT ON ships WHEN NEW.build='4.10.fail' BEGIN SELECT RAISE(ABORT,'simulated write failure'); END;").unwrap();
        drop(c);
        assert!(activate(&root, &make("4.10.fail")).is_err());
        assert_eq!(load(&root).unwrap().build, "4.10.a");
        activate(&root, &make("4.10.b")).unwrap();
        assert_eq!(load(&root).unwrap().build, "4.10.b");
        assert_eq!(rollback(&root).unwrap().build, "4.10.a");
    }

}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_components_and_statistics_activate_and_roll_back_together() {
        let root=std::env::temp_dir().join(format!("vector-local-atomic-{}",std::process::id()));
        let d=refresh_fixture(1,0,1);let item=|hp:f64|json!({"uuid":"component","version":"test","durability":{"health":hp}});
        activate_with_components(&root,&d,Some(&[item(100.)])).unwrap();
        let c=connect(&root).unwrap();c.execute_batch("CREATE TRIGGER reject_local_ship BEFORE INSERT ON ships WHEN NEW.name='reject' BEGIN SELECT RAISE(ABORT,'test failure'); END;").unwrap();drop(c);
        let mut bad=d.clone();bad.ships[0]["name"]=json!("reject");
        assert!(activate_with_components(&root,&bad,Some(&[item(200.)])).is_err());
        let hp=||{let c=connect(&root).unwrap();let text:String=c.query_row("SELECT json FROM component_catalogue WHERE build='test' AND id='component'",[],|r|r.get(0)).unwrap();serde_json::from_str::<Value>(&text).unwrap()["durability"]["health"].as_f64().unwrap()};
        assert_eq!(hp(),100.);
        activate_with_components(&root,&d,Some(&[item(200.)])).unwrap();assert_eq!(hp(),200.);
        rollback(&root).unwrap();assert_eq!(hp(),100.);
        assert!(activate_with_components(&root,&d,Some(&[json!({"uuid":"component","version":"wrong"})])).is_err());
        assert_eq!(hp(),100.);
    }
    #[test]
    fn installation_update_reads_the_actual_build_without_network() {
        let root=std::env::temp_dir().join(format!("vector-local-descriptor-{}",std::process::id()));fs::create_dir_all(&root).unwrap();
        fs::write(root.join("Data.p4k"),b"archive").unwrap();
        fs::write(root.join("build_manifest.id"),br#"{"Data":{"RequestedP4ChangeNum":"12913470","Branch":"sc-alpha-4.10.2","Config":"shipping","Tag":"public"}}"#).unwrap();
        let update=check_for_installation(root.to_str()).unwrap();
        assert_eq!(update["data"]["code"],"4.10.2-LIVE.12913470");
        assert_eq!(update["source_kind"],"LOCAL_DATACORE");
    }
    fn refresh_fixture(guns: usize, supplements: usize, ships: usize) -> Dataset {
        Dataset { build:"test".into(),channel:"live".into(),refreshed:"test".into(),
            weapons:(0..guns+supplements).map(|i| json!({"uuid":format!("w{i}"),"name":"Weapon","version":"test","type":if i<guns {"WeaponGun"} else {"WeaponOrdnance"}})).collect(),
            ships:(0..ships).map(|i| json!({"uuid":format!("s{i}"),"name":"Ship","version":"test"})).collect() }
    }
    #[test]
    fn refresh_compares_ship_guns_without_build_specific_supplements() {
        let old=refresh_fixture(174,78,299);
        let new=refresh_fixture(174,7,310);
        assert!(validate_refresh(&old,&new).is_ok());
        assert!(validate_refresh(&old,&refresh_fixture(140,0,310)).is_ok());
        let error=validate_refresh(&old,&refresh_fixture(139,100,310)).unwrap_err();
        assert_eq!(error.code,"SUSPICIOUS_DATASET");
        assert!(error.message.contains("174 → 139"));
    }
    #[test]
    fn refresh_still_rejects_missing_vehicles_and_mixed_builds() {
        let old=refresh_fixture(174,78,100);
        assert!(validate_refresh(&old,&refresh_fixture(174,7,80)).is_ok());
        assert!(validate_refresh(&old,&refresh_fixture(174,7,79)).unwrap_err().message.contains("Vehicle"));
        let mut mixed=refresh_fixture(174,7,100);
        mixed.weapons[0]["version"]=json!("wrong");
        assert_eq!(validate_refresh(&old,&mixed).unwrap_err().code,"INVALID_RECORD");
    }
    #[test]
    fn mixed_build_rejected() {
        let d = Dataset {
            build: "a".into(),
            channel: "live".into(),
            refreshed: "".into(),
            weapons: vec![json!({"uuid":"w","name":"w","version":"b"})],
            ships: vec![json!({"uuid":"s","name":"s","version":"a"})],
        };
        assert!(validate(&d).is_err());
    }
    #[test]
    fn empty_rejected() {
        assert!(validate(&Dataset {
            build: "a".into(),
            channel: "live".into(),
            refreshed: "".into(),
            weapons: vec![],
            ships: vec![]
        })
        .is_err());
    }
}
