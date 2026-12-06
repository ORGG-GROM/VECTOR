use serde_json::{Value, json};
use starbreaker_datacore::Database;
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = std::env::args().collect();
    let p4k = starbreaker_p4k::MappedP4k::open(&args[1])?;
    let bytes = p4k.read_file("Data\\Game2.dcb").or_else(|_| p4k.read_file("Data\\Game.dcb"))?;
    let db = Database::from_bytes(&bytes)?;
    let mut rows = Vec::new();
    for r in db.records().iter() {
        let name = db.resolve_string2(r.name_offset);
        let lower = name.to_lowercase();
        if ["missile", "torpedo", "bomb", "special_ballistic", "rocket", "thruster", "laserbeam", "msl_", "misl_", "torp_"].iter().any(|k| lower.contains(k)) {
            let value: Value = serde_json::from_slice(&starbreaker_datacore::export::to_json(&db, r)?)?;
            rows.push(json!({"uuid":r.id.to_string(),"class_name":name.rsplit('.').next().unwrap_or(name),"record":value}));
        }
    }
    std::fs::write(&args[2], serde_json::to_vec_pretty(&rows)?)?;
    if let Ok(loc) = p4k.read_file("Data\\Localization\\english\\global.ini") { std::fs::write(format!("{}.ini", &args[2]),loc)?; }
    println!("Exported {} matching records", rows.len());
    Ok(())
}
