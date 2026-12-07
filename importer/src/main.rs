//! Optional, offline, read-only Star Citizen import using pinned StarBreaker parsers.
mod inputs;
mod catalogue;
mod processing;
mod workers;
use serde_json::{Value, json};
use starbreaker_3d::{ExportOptions, MaterialMode, assemble_glb_with_loadout};
use starbreaker_datacore::{
    database::Database,
    loadout::{EntityIndex, LoadoutNode, resolve_loadout_indexed},
};
use std::{env, fs, path::PathBuf};
fn loadout(
    db: &Database,
    node: &LoadoutNode,
    invisible: &std::collections::HashSet<String>,
) -> Value {
    let id = node.record.id;
    json!({"invisible_vehicle_port":invisible.contains(&node.item_port_name),"port_flags":node.port_flags,"class":node.entity_name,"uuid":id.to_string(),"port":node.item_port_name,"helper":node.helper_bone_name,"offset_position":node.offset_position,"offset_rotation":node.offset_rotation,"no_rotation":node.no_rotation,"geometry_source":node.geometry_path,"record":serde_json::from_slice::<Value>(&starbreaker_datacore::export::to_json(db,&node.record).unwrap_or_default()).unwrap_or(Value::Null),"children":node.children.iter().map(|n|loadout(db,n,invisible)).collect::<Vec<_>>()})
}
fn main() {
    if let Err(error) = run() {
        eprintln!("Import error: {error}");
        std::process::exit(1);
    }
}
fn run() -> Result<(), Box<dyn std::error::Error>> {
    rayon::ThreadPoolBuilder::new().num_threads(workers::count()).build_global()?;
    eprintln!("Import worker budget: {}", workers::count());
    let a: Vec<String> = env::args().collect();
    if a.len()==4 && a[1]=="--catalogue" {
        return catalogue::extract(&inputs::archive_path(&a[2]),&PathBuf::from(&a[3]));
    }
    if a.len() == 6 && a[1] == "--reprocess" {
        let out = PathBuf::from(&a[4]);
        fs::create_dir_all(&out)?;
        let source = fs::read(&a[2])?;
        let loadout = serde_json::from_slice(&fs::read(&a[3])?)?;
        processing::process(&source, &loadout, &out, &a[5])?;
        return Ok(());
    }
    if a.len() != 5 {
        return Err("Usage: vector-importer <Data.p4k> <exact entity class> <output directory> <catalogue build>".into());
    }
    let out = PathBuf::from(&a[3]);
    fs::create_dir_all(&out)?;
    let archive = inputs::archive_path(&a[1]);
    eprintln!(
        "Checking game archive and build manifest: {}",
        archive.display()
    );
    let manifest = inputs::read_manifest(&archive, &a[4])?;
    eprintln!("Reading archive index");
    let p4k = starbreaker_p4k::MappedP4k::open(&archive)
        .map_err(|e| format!("Cannot open game archive '{}': {e}", archive.display()))?;
    let bytes = p4k
        .read_file("Data\\Game2.dcb")
        .or_else(|_| p4k.read_file("Data\\Game.dcb"))?;
    eprintln!("Resolving DataCore and default loadout");
    let db = Database::from_bytes(&bytes)?;
    let idx = EntityIndex::new(&db);
    let record = idx
        .find_record(&a[2])
        .ok_or("Exact entity class not found")?;
    let tree = resolve_loadout_indexed(&idx, record);
    let invisible = starbreaker_3d::load_invisible_ports(&db, &p4k, record);
    let loadout = loadout(&db, &tree.root, &invisible);
    eprintln!("Assembling source hierarchy and geometry");
    let opts = ExportOptions {
        material_mode: MaterialMode::Colors,
        lod_level: 1,
        include_lights: false,
        include_shields: true,
        apply_default_animation_pose: false,
        threads: workers::count(),
        ..Default::default()
    };
    let result = assemble_glb_with_loadout(&db, &p4k, record, &tree, &opts)?;
    eprintln!("Deriving component volumes and simplifying tactical LODs");
    if std::env::var_os("VECTOR_IMPORT_DEBUG").is_some() {
        fs::write(out.join("debug-source.glb"), &result.glb)?;
        fs::write(
            out.join("debug-loadout.json"),
            serde_json::to_vec_pretty(&loadout)?,
        )?;
    }
    let mut metadata = processing::process(&result.glb, &loadout, &out, &a[4])?;
    let source_build=inputs::source_build(&manifest,&a[4]);
    let mode=inputs::compatibility_mode(&manifest,&a[4])?;
    metadata["catalogue_build"]=json!(a[4]);
    metadata["source_game_build"]=json!(source_build);
    metadata["compatibility_mode"]=json!(mode);
    metadata["statistics_exact"]=json!(mode=="EXACT");
    for c in metadata["components"].as_array_mut().into_iter().flatten() {
        c["source_game_build"]=json!(source_build);
        c["catalogue_build"]=json!(a[4]);
    }
    fs::write(out.join("metadata.json"),serde_json::to_vec_pretty(&metadata)?)?;
    fs::write(out.join("components.json"),serde_json::to_vec_pretty(&metadata["components"])?)?;
    fs::write(
        out.join("build_manifest.json"),
        serde_json::to_vec_pretty(&manifest)?,
    )?;
    println!(
        "{}",
        json!({"components":metadata["components"].as_array().map(Vec::len),"unresolved":metadata["unresolved"].as_array().map(Vec::len),"meshes":metadata["meshes"]})
    );
    Ok(())
}
