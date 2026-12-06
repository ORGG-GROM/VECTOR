//! Source structural HP and deterministic observations, distinct from estimated vehicle states.
use serde_json::{json, Value};
pub fn parts(ship: &Value, build: &str, imported: &str) -> Vec<Value> {
    fn visit(
        nodes: &Value,
        parent: Option<&str>,
        ship: &Value,
        build: &str,
        imported: &str,
        out: &mut Vec<Value>,
    ) {
        for n in nodes.as_array().into_iter().flatten() {
            let name = n["name"].as_str().unwrap_or("");
            let id = parent
                .map(|p| format!("{p}/{name}"))
                .unwrap_or_else(|| name.to_owned());
            let limit = |key: &str| {
                ship["damage_limits"][key]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .find(|p| p["Name"].as_str() == Some(name))
            };
            let critical = limit("before_destruction");
            let detachable = limit("before_detach");
            let hp = critical
                .or(detachable)
                .and_then(|p| p["HP"].as_f64())
                .or_else(|| n["damage_max"].as_f64())
                .unwrap_or(0.);
            if hp > 0. {
                out.push(json!({"id":format!("structure:{id}"),"name":n["display_name"].as_str().unwrap_or(name),"source_name":name,"class":if critical.is_some(){"CRITICAL"}else if detachable.is_some(){"DETACHABLE"}else{"STRUCTURE"},"max_hp":hp,"current_hp":hp,"parent_part":parent.map(|p|format!("structure:{p}")),"child_parts":[],"local_transform":null,"hit_volume":null,"mesh_reference":null,"geometry_confidence":"UNMAPPED","damage_state":"ACTIVE","source":"Versioned vehicle parts / damage_limits from Star Citizen Wiki game data","game_build":build,"import_time":imported}));
            }
            visit(&n["children"], Some(&id), ship, build, imported, out);
        }
    }
    let mut out = vec![];
    visit(&ship["parts"], None, ship, build, imported, &mut out);
    let ids: Vec<_> = out
        .iter()
        .map(|p| (p["id"].clone(), p["parent_part"].clone()))
        .collect();
    for p in &mut out {
        p["child_parts"] = json!(ids
            .iter()
            .filter(|(_, parent)| *parent == p["id"])
            .map(|(id, _)| id.clone())
            .collect::<Vec<_>>());
    }
    out
}
pub struct VehicleKillRuleset;
impl VehicleKillRuleset {
    pub fn result(build: &str, critical_zero: bool) -> Value {
        json!({"ruleset":"4.10-intended-soft-death-estimate-v1","observation":if critical_zero{"CRITICAL STRUCTURAL PART DESTROYED"}else{"NO CRITICAL DESTRUCTION"},"vehicle_state":if critical_zero && build.starts_with("4.10."){"SOFT KILL"}else if critical_zero{"UNKNOWN"}else{"ACTIVE"},"confidence":"ESTIMATED","vehicle_destroyed":false})
    }
}
