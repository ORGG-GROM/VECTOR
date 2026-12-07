#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
#![recursion_limit = "512"]
mod armor_gate;
mod blast;
#[path = "../../importer/src/inputs.rs"]
mod installation_inputs;
mod combat;
mod data;
#[cfg(test)]
mod test_fixtures;
mod profile;
mod history;
mod distortion;
mod loadout;
mod local_import;
mod local_catalogue;
mod models;
mod shield_faces;
mod shield_system;
mod simulation;
#[cfg(test)]
mod simulation_tests;
mod structure;
mod weapons;
use combat::{CombatRuleset, Ruleset410};
use models::*;
use std::{collections::HashMap, path::PathBuf, sync::Mutex};
use tauri::Manager;
struct Engine {
    data: Dataset,
    calculations: HashMap<String, Calculation>,
}
struct State {
    root: PathBuf,
    lock: Mutex<Engine>,
}
#[tauri::command]
fn dataset(state: tauri::State<State>) -> Result<Dataset> {
    let g = state
        .lock
        .lock()
        .map_err(|_| AppError::new("LOCK", "Data lock unavailable"))?;
    Ok(g.data.clone())
}
#[tauri::command]
async fn calculate(app: tauri::AppHandle, mut scenario: Scenario) -> Result<Calculation> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<State>();
        let mut g = state
            .lock
            .lock()
            .map_err(|_| AppError::new("LOCK", "Data lock unavailable"))?;
        local_import::component_health(&state, &g.data, &mut scenario);
        let key = serde_json::to_string(&scenario)?;
        if let Some(r) = g.calculations.get(&key) {
            return Ok(r.clone());
        }
        let items = loadout::catalogue(&state.root, &g.data)?;
        let active = loadout::apply(&g.data, &mut scenario, &items)?;
        let mut r = Ruleset410.calculate(&active, &scenario)?;
        if scenario.simulation["geometry_source_build"].is_string() {
            let source=scenario.simulation["geometry_source_build"].clone();
            r.simulation["provenance"]=serde_json::json!({"geometry_source_build":source,"catalogue_build":g.data.build,"statistics_exact":source==g.data.build,"source_kind":"LOCAL_DATACORE"});
        }
        if g.calculations.len() >= 4 {
            g.calculations.clear()
        }
        g.calculations.insert(key, r.clone());
        Ok(r)
    })
    .await
    .map_err(|e| AppError::new("TASK", e))?
}
#[tauri::command]
async fn check_updates(p4k: Option<String>) -> Result<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(move || data::check_for_installation(p4k.as_deref()))
        .await
        .map_err(|e| AppError::new("TASK", e))?
}
#[tauri::command]
async fn refresh_data(app: tauri::AppHandle, p4k: Option<String>) -> Result<Dataset> {
    tauri::async_runtime::spawn_blocking(move || {
        let s = app.state::<State>();
        let d = if let Some(path)=p4k.as_deref().filter(|p|!p.trim().is_empty()) {
            local_catalogue::refresh(&app,&s.root,path)?
        } else {return Err(AppError::new("INSTALLATION_REQUIRED","Select or detect Data.p4k before updating local statistics"));};
        let mut g=s.lock.lock().map_err(|_|AppError::new("LOCK","Data lock unavailable"))?;
        g.data = d.clone();
        g.calculations.clear();
        Ok(d)
    })
    .await
    .map_err(|e| AppError::new("TASK", e))?
}
#[tauri::command]
fn rollback_data(state: tauri::State<State>) -> Result<Dataset> {
    let mut g = state
        .lock
        .lock()
        .map_err(|_| AppError::new("LOCK", "Data lock unavailable"))?;
    let d = data::rollback(&state.root)?;
    g.data = d.clone();
    g.calculations.clear();
    Ok(d)
}
#[tauri::command]
fn save_scenario(state: tauri::State<State>, scenario: Scenario) -> Result<()> {
    data::save_scenario(&state.root, &scenario)
}
#[tauri::command]
fn load_scenario(state: tauri::State<State>) -> Result<serde_json::Value> {
    data::load_scenario(&state.root)
}
#[tauri::command]
fn load_preferences(state: tauri::State<State>) -> Result<serde_json::Value> {
    Ok(profile::read_json(&state.root,"preferences.json")?.unwrap_or(serde_json::json!({})))
}
#[tauri::command]
fn save_preferences(state: tauri::State<State>, preferences:serde_json::Value) -> Result<()> {
    let valid=preferences.as_object().is_some_and(|map|map.iter().all(|(k,v)|k.starts_with("vector.")&&v.is_string()));
    if !valid {return Err(AppError::new("PREFERENCES","Invalid preferences"));}
    profile::write_json(&state.root,"preferences.json",&preferences)
}
#[tauri::command]
fn cache_location(state:tauri::State<State>)->String {state.root.display().to_string()}
fn main() {
    // Headless smoke test exercises the exact release backend without opening WebView.
    if std::env::args().any(|a| a == "--self-test") {
        let result = (|| -> Result<()> {
            let root = data::portable_root()?;
            data::initialize(&root)?;
            let d = data::load(&root)?;
            std::fs::write(root.join("self-test.json"),serde_json::to_vec_pretty(&serde_json::json!({"build":d.build,"weapons":d.weapons.len(),"ships":d.ships.len(),"requires_local_scan":d.build.is_empty()}))?)?;
            Ok(())
        })();
        if let Err(e) = result {
            eprintln!("{}", e.message);
            std::process::exit(1)
        }
        return;
    }
    tauri::Builder::default().setup(|app|{let root=data::portable_root().map_err(|e|e.message)?;data::initialize(&root).map_err(|e|e.message)?;app.manage(State{root:root.clone(),lock:Mutex::new(Engine{data:data::load(&root).map_err(|e|e.message)?,calculations:HashMap::new()})});tauri::WebviewWindowBuilder::new(app,"main",tauri::WebviewUrl::App("index.html".into())).title("VECTOR · Star Citizen fire solution").inner_size(1500.,960.).min_inner_size(1100.,700.).data_directory(root.join("webview")).build()?;Ok(())}).invoke_handler(tauri::generate_handler![history::change_history,history::stat_changes,load_preferences,save_preferences,cache_location,armor_gate::armor_gate_overview,loadout::component_catalogue,local_import::export_debug,local_import::detect_installation,local_import::inspect_installation,local_import::local_geometry,local_import::geometry_asset,local_import::import_ship,dataset,calculate,check_updates,refresh_data,rollback_data,save_scenario,load_scenario]).run(tauri::generate_context!()).expect("Unable to start VECTOR; check your VECTOR cache folder and WebView2 installation");
}
