//! Optional sidecar import and build-scoped local geometry access.
use crate::{models::*, State};
use serde_json::{json, Value};
use std::{
    fs,
    io::{BufRead, BufReader, Read, Write},
    path::PathBuf,
    process::{Command, Stdio},
    sync::Mutex,
};
use tauri::{Emitter, Manager};
pub static IMPORT_LOCK: Mutex<()> = Mutex::new(());
fn cached_source_matches(metadata: &Value, source_build: &str) -> bool {
    metadata["source_game_build"].as_str().or_else(||metadata["game_version"].as_str())==Some(source_build)
}
pub fn installation_status(input: &str, build: &str) -> Result<Value> {
    let archive = crate::installation_inputs::archive_path(input);
    let manifest = crate::installation_inputs::installation_manifest(&archive)
        .map_err(|e| AppError::new("INSTALLATION", e.to_string()))?;
    let change = manifest["Data"]["RequestedP4ChangeNum"].as_str().unwrap();
    let mode=crate::installation_inputs::compatibility_mode(&manifest,build);
    let compatible=mode.is_ok();
    let exact=mode.as_ref().is_ok_and(|m|*m=="EXACT");
    Ok(json!({"path":archive.display().to_string(),"changelist":change,"branch":manifest["Data"]["Branch"],"catalogue":build,"compatible":compatible,"exact":exact,"mode":mode.as_ref().ok(),"source_build":crate::installation_inputs::source_build(&manifest,build),"message":if exact {format!("Installation changelist {change} matches {build}. Import is available.")} else {mode.unwrap_err().to_string()}}))
}
#[tauri::command]
pub fn inspect_installation(state: tauri::State<State>, p4k: String) -> Result<Value> {
    let build = state.lock.lock().map_err(|_| AppError::new("LOCK", "Data lock unavailable"))?.data.build.clone();
    installation_status(&p4k, &build)
}
fn complete_import(path: &std::path::Path) -> bool {
    [
        "metadata.json",
        "components.json",
        "visual_lod0.glb",
        "visual_lod1.glb",
        "visual_lod2.glb",
        "targeting_hull.glb",
        "collision.glb",
        "build_manifest.json",
    ]
    .iter()
    .all(|f| path.join(f).metadata().is_ok_and(|m| m.len() > 0))
}
fn normalize_door(component: &mut Value) {
    let is_door = component["type"] == "Door" ||
        (component["type"] == "DockingAnimator" && component["class"].as_str().is_some_and(|c| c.to_ascii_lowercase().starts_with("door_")));
    if is_door {
        component["type"] = json!("Door");
        component["target_class"] = json!("EXTERIOR_COMPONENT");
        let name = component["port_name"].as_str().or(component["id"].as_str()).unwrap_or("Door").trim_start_matches("hardpoint_").trim_start_matches("Hardpoint_").replace('_', " ");
        component["display_name"] = json!(format!("Exterior door - {name}"));
    }
}
fn safe(s: &str) -> Result<&str> {
    if !s.is_empty()
        && s.len() < 180
        && s.bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
        && s != "."
        && s != ".."
    {
        Ok(s)
    } else {
        Err(AppError::new("PATH", "Invalid build or class"))
    }
}
pub fn folder(state: &State, build: &str, class: &str) -> Result<PathBuf> {
    Ok(state
        .root
        .join("builds")
        .join(safe(build)?)
        .join("ships")
        .join(safe(class)?))
}
#[tauri::command]
pub fn detect_installation() -> Vec<String> {
    let mut paths = vec![PathBuf::from(r"C:\StarCitizen\LIVE\Data.p4k")];
    for drive in ['C', 'D', 'E', 'F', 'G'] {
        for parent in [
            "Program Files\\Roberts Space Industries\\StarCitizen",
            "Games\\StarCitizen",
            "StarCitizen",
        ] {
            for channel in ["LIVE", "PTU", "EPTU"] {
                paths.push(PathBuf::from(format!(
                    "{drive}:\\{parent}\\{channel}\\Data.p4k"
                )));
            }
        }
    }
    paths.sort();
    paths.dedup();
    paths
        .into_iter()
        .filter(|p| p.is_file())
        .map(|p| p.display().to_string())
        .collect()
}
#[tauri::command]
pub fn local_geometry(
    state: tauri::State<State>,
    build: String,
    class: String,
) -> Result<Option<Value>> {
    let p = folder(&state, &build, &class)?.join("metadata.json");
    if !p.exists() {
        return Ok(None);
    }
    let mut metadata: Value = serde_json::from_slice(&fs::read(p)?)?;
    if let Some(components) = metadata["components"].as_array_mut() {
        for component in components { normalize_door(component); }
    }
    Ok(Some(metadata))
}
#[tauri::command]
pub fn geometry_asset(
    state: tauri::State<State>,
    build: String,
    class: String,
    file: String,
) -> Result<tauri::ipc::Response> {
    if ![
        "visual_lod0.glb",
        "visual_lod1.glb",
        "visual_lod2.glb",
        "collision.glb",
        "targeting_hull.glb",
    ]
    .contains(&file.as_str())
    {
        return Err(AppError::new("PATH", "Asset not allowed"));
    }
    let base = folder(&state, &build, &class)?.canonicalize()?;
    let p = base.join(file).canonicalize()?;
    if !p.starts_with(&base) {
        return Err(AppError::new("PATH", "Asset outside import directory"));
    }
    Ok(tauri::ipc::Response::new(fs::read(p)?))
}
#[tauri::command]
pub async fn import_ship(app: tauri::AppHandle, p4k: String, ship_id: String) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let _import_guard = IMPORT_LOCK.try_lock().map_err(|_| AppError::new("IMPORT_BUSY", "Another import is already running"))?;
        let started = std::time::Instant::now();
        let state = app.state::<State>();
        let (build, class) = {
            let g = state
                .lock
                .lock()
                .map_err(|_| AppError::new("LOCK", "Data lock unavailable"))?;
            let ship = g
                .data
                .ships
                .iter()
                .find(|s| s["uuid"] == ship_id)
                .ok_or_else(|| AppError::new("SHIP", "Ship missing"))?;
            (
                g.data.build.clone(),
                ship["class_name"]
                    .as_str()
                    .ok_or_else(|| AppError::new("CLASS", "Class missing"))?
                    .to_owned(),
            )
        };
        // Verify the selected installation even when a catalogue-scoped cache
        // exists: another hotfix must never silently reuse its predecessor.
        let archive = crate::installation_inputs::archive_path(&p4k);
        let manifest=crate::installation_inputs::read_manifest(&archive, &build)
            .map_err(|e| AppError::new("BUILD_MISMATCH", e.to_string()))?;
        let source_build=crate::installation_inputs::source_build(&manifest,&build);
        let target = folder(&state, &build, &class)?;
        if complete_import(&target) {
            let mut cached: Value = serde_json::from_slice(&fs::read(target.join("metadata.json"))?)?;
            if cached["structural_regions"].is_array() && cached["ship_id"] == ship_id && cached["game_version"] == build && cached_source_matches(&cached,&source_build) {
                if let Some(cs) = cached["components"].as_array_mut() { for c in cs { normalize_door(c); } }
                return Ok(cached);
            }
        }
        let p4k = archive.display().to_string();
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|e| AppError::new("TIME", e))?.as_nanos();
        let stage = target.with_file_name(format!("{class}.pending-{stamp}"));
        fs::create_dir_all(&stage)?;
        let executable = std::env::current_exe()?
            .parent()
            .ok_or_else(|| AppError::new("PATH", "EXE parent missing"))?
            .join("vector-importer.exe");
        if !executable.exists() {
            return Err(AppError::new(
                "IMPORTER",
                "Keep vector-importer.exe beside VECTOR.exe",
            ));
        }
        let mut cmd = Command::new(executable);
        cmd.args([&p4k, &class, &stage.display().to_string(), &build]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000);
        }
        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
        let mut log = fs::File::create(stage.join("import.log"))?;
        let mut child = cmd.spawn()?;
        let stdout = child.stdout.take().ok_or_else(|| AppError::new("IMPORTER", "Missing output pipe"))?;
        // Drain both pipes concurrently so neither can block the importer.
        let output_reader = std::thread::spawn(move || {
            let mut bytes = Vec::new();
            BufReader::new(stdout).read_to_end(&mut bytes).map(|_| bytes)
        });
        let stderr = child.stderr.take().ok_or_else(|| AppError::new("IMPORTER", "Missing progress pipe"))?;
        let mut diagnostics = String::new();
        for line in BufReader::new(stderr).lines() {
            let line = match line { Ok(line) => line, Err(e) => {
                let _ = child.kill(); let _ = child.wait(); let _ = output_reader.join();
                return Err(AppError::new("IMPORT_LOG", e));
            }};
            // A log write failure must not leave a child blocked on its pipe.
            let _ = writeln!(log, "{line}");
            diagnostics.push_str(&line); diagnostics.push('\n');
            if diagnostics.len() > 32_000 { diagnostics = diagnostics.chars().rev().take(16_000).collect::<String>().chars().rev().collect(); }
            let _ = app.emit("import-progress", json!({"ship_id":ship_id,"message":line,"elapsed_seconds":started.elapsed().as_secs(),"log_path":stage.join("import.log").display().to_string()}));
        }
        let status = child.wait()?;
        let stdout = output_reader.join().map_err(|_| AppError::new("IMPORTER", "Output reader failed"))??;
        let _ = log.write_all(&stdout);
        drop(log); // Windows requires closing the live log before publishing its directory.
        if !status.success() {
            return Err(AppError::new("IMPORT_FAILED", format!("Importer exited with {status}. {diagnostics}\nLog: {}", stage.join("import.log").display())));
        }
        if !complete_import(&stage) { return Err(AppError::new("IMPORT_INCOMPLETE", "Importer did not produce all required assets; previous import retained")); }
        let mut m: Value = serde_json::from_slice(&fs::read(stage.join("metadata.json"))?)?;
        if let Some(cs) = m["components"].as_array_mut() { for c in cs { normalize_door(c); } }
        if m["ship_id"] != ship_id || m["game_version"] != build || m["source_game_build"] != source_build {
            return Err(AppError::new("VERSION", "Imported identity mismatch"));
        }
        // Publish only a validated complete import; restore the prior one on failure.
        let backup = target.with_file_name(format!("{class}.backup-{stamp}"));
        let had_previous = target.exists();
        if had_previous { fs::rename(&target, &backup)?; }
        if let Err(e) = fs::rename(&stage, &target) {
            if had_previous { fs::rename(&backup, &target)?; }
            return Err(e.into());
        }
        state
            .lock
            .lock()
            .map_err(|_| AppError::new("LOCK", "Data lock unavailable"))?
            .calculations
            .clear();
        Ok(m)
    })
    .await
    .map_err(|e| AppError::new("TASK", e))?
}
pub fn component_health(state: &State, data: &Dataset, s: &mut Scenario) {
    if !s.simulation.is_null() && !s.simulation.is_object() {
        return;
    }
    if s.simulation.is_null() {
        s.simulation = json!({});
    }
    let user_hp = s
        .simulation
        .get("component_hp")
        .is_some_and(|v| !v.is_null());
    if user_hp {
        s.simulation["hp_source"] = json!("User supplied scenario HP");
    }
    let Some(ship) = data.ships.iter().find(|x| x["uuid"] == s.ship_id) else {
        return;
    };
    let Some(class) = ship["class_name"].as_str() else {
        return;
    };
    let Some(p) = folder(state, &s.build, class).ok() else {
        return;
    };
    let Some(m) = fs::read(p.join("metadata.json"))
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
    else {
        return;
    };
    s.simulation["geometry_source_build"] = m["source_game_build"].clone();
    s.simulation["compatibility_mode"] = m["compatibility_mode"].clone();
    if let Some(c) = m["components"].as_array().and_then(|cs| {
        cs.iter()
            .find(|c| c["id"].as_str() == s.component_id.as_deref())
    }) {
        let exterior = c["target_class"] == "EXTERIOR_COMPONENT"
            || (c["type"] == "DockingAnimator" && c["class"].as_str().is_some_and(|name| name.to_ascii_lowercase().starts_with("door_")))
            || ["WeaponGun", "Turret", "Missile", "MissileLauncher", "MainThruster", "ManneuverThruster", "ManeuverThruster", "Door"]
                .contains(&c["type"].as_str().unwrap_or(""));
        s.simulation["target_classification"] = json!(if exterior {
            "EXTERIOR_COMPONENT"
        } else {
            "INTERNAL_COMPONENT"
        });
        if !user_hp {
            s.simulation["component_hp"] = c["health"].clone();
            s.simulation["hp_source"] = json!("Local DataCore component Health");
        }
    }
}
#[tauri::command]
pub fn export_debug(state: tauri::State<State>, report: Value, png: Vec<u8>) -> Result<String> {
    if png.len() > 30_000_000 || !png.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Err(AppError::new("PNG", "Invalid screenshot"));
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| AppError::new("TIME", e))?
        .as_millis();
    let dir = state.root.join("reports").join(stamp.to_string());
    fs::create_dir_all(&dir)?;
    fs::write(dir.join("screenshot.png"), png)?;
    fs::write(dir.join("debug.json"), serde_json::to_vec_pretty(&report)?)?;
    Ok(dir.display().to_string())
}

#[cfg(test)]
mod import_tests {
    use super::*;
    #[test]
    fn hotfix_cache_is_not_reused_for_another_installed_changelist() {
        let m=json!({"game_version":"4.10.2-LIVE.12881860","source_game_build":"4.10.2-LIVE.12913470"});
        assert!(cached_source_matches(&m,"4.10.2-LIVE.12913470"));
        assert!(!cached_source_matches(&m,"4.10.2-LIVE.13000000"));
        assert!(!cached_source_matches(&m,"4.10.2-LIVE.12881860"));
        assert!(cached_source_matches(&json!({"game_version":"4.10.1-LIVE.12660092"}),"4.10.1-LIVE.12660092"));
    }
    #[test]
    fn patched_installation_is_reported_without_starting_an_import() {
        let root = std::env::temp_dir().join(format!("vector-patch-preflight-{}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("Data.p4k"), b"archive").unwrap();
        fs::write(root.join("build_manifest.id"), br#"{"Data":{"RequestedP4ChangeNum":"12913470","Branch":"sc-alpha-4.10.2","Config":"shipping","Tag":"public"}}"#).unwrap();
        let old = installation_status(root.to_str().unwrap(), "4.10.1-LIVE.12660092").unwrap();
        assert_eq!(old["compatible"], false);
        assert_eq!(old["changelist"], "12913470");
        assert!(old["message"].as_str().unwrap().contains("cached ships"));
        let same_patch = installation_status(root.to_str().unwrap(), "4.10.2-LIVE.12881860").unwrap();
        assert_eq!(same_patch["compatible"], false);
        assert_eq!(same_patch["exact"], false);
        assert!(same_patch["mode"].is_null());
        assert_eq!(same_patch["source_build"], "4.10.2-LIVE.12913470");
        let exact = installation_status(root.to_str().unwrap(), "4.10.2-LIVE.12913470").unwrap();
        assert_eq!(exact["compatible"], true);
        assert_eq!(fs::read_dir(root).unwrap().count(), 2);
    }
    #[test]
    fn cached_doors_are_exterior_targets_but_controllers_are_not() {
        for kind in ["Door", "DockingAnimator"] {
            let mut door = json!({"type":kind,"class":"Door_RN_Airlock","id":"hardpoint_door_airlock","health":24000,"target_class":"INTERNAL_COMPONENT"});
            normalize_door(&mut door);
            assert_eq!(door["type"], "Door");
            assert_eq!(door["target_class"], "EXTERIOR_COMPONENT");
            assert_eq!(door["health"], 24000);
        }
        let mut controller = json!({"type":"DoorController","class":"Controller_Door"});
        normalize_door(&mut controller);
        assert_eq!(controller["type"], "DoorController");
    }
    #[test]
    fn partial_import_is_never_a_cache_hit() {
        let path = std::env::temp_dir().join(format!("vector-import-cache-{}", std::process::id()));
        fs::create_dir_all(&path).unwrap();
        fs::write(path.join("metadata.json"), b"{}").unwrap();
        assert!(!complete_import(&path));
        for f in [
            "components.json",
            "visual_lod0.glb",
            "visual_lod1.glb",
            "visual_lod2.glb",
            "targeting_hull.glb",
            "collision.glb",
            "build_manifest.json",
        ] {
            fs::write(path.join(f), b"test").unwrap();
        }
        assert!(complete_import(&path));
        fs::write(path.join("targeting_hull.glb"), b"").unwrap();
        assert!(!complete_import(&path));
    }
}
