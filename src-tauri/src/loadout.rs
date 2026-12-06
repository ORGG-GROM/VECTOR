use crate::models::*;
use serde_json::{json, Value};
use std::path::Path;

pub fn catalogue(root: &Path, data: &Dataset) -> Result<Vec<Value>> {
    let c = crate::data::connect(root)?;
    c.execute_batch("CREATE TABLE IF NOT EXISTS component_catalogue(build TEXT,id TEXT,json TEXT,PRIMARY KEY(build,id));")?;
    let count:i64=c.query_row("SELECT count(*) FROM component_catalogue WHERE build=?1",[&data.build],|row|row.get(0))?;
    if count==0 && !data.build.is_empty(){return Err(AppError::new("LOCAL_COMPONENTS_MISSING","Read local data in DATA to build component statistics from the installed game files."));}
    let mut stmt = c.prepare("SELECT json FROM component_catalogue WHERE build=?1")?;
    let rows = stmt.query_map([&data.build], |row| row.get::<_, String>(0))?;
    let mut items = vec![];
    for row in rows {
        items.push(serde_json::from_str::<Value>(&row?)?);
    }
    items.extend(data.weapons.clone());
    Ok(items)
}
#[tauri::command]
pub async fn component_catalogue(app: tauri::AppHandle) -> Result<Vec<Value>> {
    use tauri::Manager;
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<crate::State>();
        let data = state
            .lock
            .lock()
            .map_err(|_| AppError::new("LOCK", "Data lock unavailable"))?.data.clone();
        // A new build can require network requests; do not hold the engine
        // lock while filling its component catalogue.
        catalogue(&state.root, &data)
    })
    .await
    .map_err(|e| AppError::new("TASK", e))?
}
pub fn slots(ship: &Value) -> Vec<(String, Value)> {
    fn visit(value: &Value, prefix: &str, out: &mut Vec<(String, Value)>) {
        for port in value.as_array().into_iter().flatten() {
            if let Some(name) = port["name"].as_str() {
                let id = format!("{prefix}{name}");
                out.push((id.clone(), port.clone()));
                visit(&port["ports"], &format!("{id}/"), out);
            }
        }
    }
    let mut out = vec![];
    visit(&ship["ports"], "", &mut out);
    out
}
fn tags(v: &Value) -> Vec<&str> {
    v.as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect()
}
pub fn compatible(port: &Value, item: &Value, build: &str) -> bool {
    if port["version"] != build
        || item["version"] != build
        || port["editable"] != true
        || port["uneditable"] == true
        || tags(&port["flags"]).contains(&"uneditable")
    {
        return false;
    }
    let permitted = port["compatible_types"].as_array().is_some_and(|rules| {
        rules.iter().any(|r| {
            r["type"] == item["type"]
                && (tags(&r["sub_types"]).is_empty()
                    || tags(&r["sub_types"]).contains(&item["sub_type"].as_str().unwrap_or("")))
        })
    });
    let size = number(item, "/size");
    if !permitted
        || !size
            .zip(number(port, "/sizes/min"))
            .zip(number(port, "/sizes/max"))
            .is_some_and(|((s, min), max)| s >= min && s <= max)
    {
        return false;
    }
    for key in ["required_tags", "port_tags"] {
        if !port[key].is_null()
            && !port[key]
                .as_array()
                .is_some_and(|a| a.iter().all(Value::is_string))
        {
            return false;
        }
    }
    if !item["required_tags"].is_null()
        && !item["required_tags"]
            .as_array()
            .is_some_and(|a| a.iter().all(Value::is_string))
    {
        return false;
    }
    let mut item_tags = tags(&item["tags"]);
    item_tags.extend(tags(&item["entity_tags"]));
    tags(&port["required_tags"])
        .iter()
        .all(|t| item_tags.contains(t))
        && tags(&item["required_tags"])
            .iter()
            .all(|t| tags(&port["port_tags"]).contains(t))
}
pub fn apply(data: &Dataset, scenario: &mut Scenario, items: &[Value]) -> Result<Dataset> {
    let mut active = data.clone();
    let ship = active
        .ships
        .iter_mut()
        .find(|s| s["uuid"] == scenario.ship_id)
        .ok_or_else(|| AppError::new("LOADOUT", "Ship missing"))?;
    let ports = slots(ship);
    let override_value = scenario
        .simulation
        .get("loadout")
        .cloned()
        .unwrap_or(Value::Null);
    let overrides = override_value.as_object();
    if let Some(overrides) = overrides {
        for (id, value) in overrides {
            let port = ports
                .iter()
                .find(|(p, _)| p == id)
                .map(|(_, p)| p)
                .ok_or_else(|| AppError::new("LOADOUT", "Port unavailable"))?;
            let item = items.iter().find(|i| i["uuid"] == *value).ok_or_else(|| {
                AppError::new("LOADOUT", "Loadout item unavailable in current build")
            })?;
            if !compatible(port, item, &data.build) {
                return Err(AppError::new(
                    "LOADOUT",
                    "Replacement violates item-port restrictions",
                ));
            }
            let dimension = item
                .pointer("/dimension/true_dimension")
                .or_else(|| item.pointer("/dimension/dimensions"));
            if !dimension.is_some_and(|d| {
                ["width", "height", "length"]
                    .iter()
                    .all(|key| d[key].as_f64().is_some_and(|v| v.is_finite() && v > 0.))
            }) {
                return Err(AppError::new(
                    "LOADOUT",
                    "Replacement dimensions unavailable; hit volume cannot be updated safely",
                ));
            }
        }
    }
    let installed = |id: &str, port: &Value| -> Option<&Value> {
        let uuid = overrides
            .and_then(|o| o.get(id))
            .unwrap_or(&port["equipped_item_uuid"]);
        items
            .iter()
            .find(|i| i["uuid"] == *uuid && i["version"] == data.build)
    };
    let mut generators = vec![];
    for (id, port) in &ports {
        if port["type"] == "Shield" {
            if let Some(item) = installed(id, port) {
                let mut generator = item["shield"].clone();
                generator["port_id"] = json!(id);
                generator["item_id"] = item["uuid"].clone();
                generators.push(generator);
            } else if overrides.is_some_and(|o| !o.is_empty()) {
                return Err(AppError::new(
                    "LOADOUT",
                    "Stock shield details unavailable; cannot safely rebuild shield state",
                ));
            }
        }
        if scenario
            .component_id
            .as_ref()
            .is_some_and(|c| c.eq_ignore_ascii_case(id))
        {
            if let Some(item) = installed(id, port) {
                if !scenario.simulation.is_object() {
                    scenario.simulation = json!({});
                }
                // Active item durability supersedes stale source/local-import HP after a swap.
                if overrides.is_some_and(|o| o.contains_key(id))
                    || scenario.simulation["component_hp"].is_null()
                    || scenario.simulation["hp_source"] != "User supplied scenario HP"
                {
                    scenario.simulation["component_hp"] = item["durability"]["health"].clone();
                    scenario.simulation["hp_source"] = json!("Active loadout item durability");
                }
                scenario.simulation["component_resistance"] =
                    item["durability"]["resistance"].clone();
                scenario.simulation["component_distortion"] = item["distortion"].clone();
                scenario.simulation["target_classification"] =
                    json!(if ["WeaponGun", "Turret", "MissileLauncher", "MainThruster", "ManneuverThruster", "ManeuverThruster", "Door"]
                        .contains(&port["type"].as_str().unwrap_or(""))
                    {
                        "EXTERIOR_COMPONENT"
                    } else {
                        "INTERNAL_COMPONENT"
                    });
            }
        }
    }
    if !generators.is_empty() {
        let hp: Option<f64> = generators.iter().map(|g| number(g, "/max_health")).sum();
        ship["shield"]["hp"] = json!(hp);
        ship["shield"]["generators"] = json!(generators);
    }
    Ok(active)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::combat::{CombatRuleset, Ruleset410};
    #[test]
    fn port_constraints_reject_wrong_type_size_tags_locked_and_build() {
        let p = json!({"version":"test","editable":true,"sizes":{"min":1,"max":2},"compatible_types":[{"type":"Shield","sub_types":[]}],"required_tags":["fit"],"port_tags":["ship"]});
        let item = json!({"version":"test","type":"Shield","size":1,"tags":["fit"],"required_tags":["ship"]});
        assert!(compatible(&p, &item, "test"));
        for (key, value) in [
            ("type", json!("Cooler")),
            ("size", json!(3)),
            ("size", json!(0)),
            ("tags", json!([])),
            ("version", json!("old")),
            ("required_tags", json!(["other"])),
        ] {
            let mut i = item.clone();
            i[key] = value;
            assert!(!compatible(&p, &i, "test"));
        }
        let mut locked = p.clone();
        locked["uneditable"] = json!(true);
        assert!(!compatible(&locked, &item, "test"));
    }
    #[test]
    fn independent_shield_swap_changes_combat_and_stock_reset_without_mutating_source() {
        let build="4.10.test".to_string();let mut data=crate::test_fixtures::dataset(&build);
        let generator=|id:&str,hp:f64|json!({"uuid":id,"name":id,"version":build,"type":"Shield","size":1,"dimension":{"true_dimension":{"width":1.,"height":1.,"length":1.}},"durability":{"health":100.},"shield":{"max_health":hp,"resistance":{"physical":{"minimum":0.,"maximum":0.}},"absorption":{"physical":{"minimum":1.,"maximum":1.}}}});
        let mut stock_item=generator("stock",100.);let mut replacement_item=generator("Palisade",200.);
        for item in [&mut stock_item,&mut replacement_item] {for k in ["physical","energy","distortion","thermal","biochemical","stun"] {item["shield"]["resistance"][k]=json!({"min":0.,"max":0.});item["shield"]["absorption"][k]=json!({"min":1.,"max":1.});}}
        for k in ["physical","energy","distortion","thermal","biochemical","stun"] {for field in ["deflection","damage_multiplier","resistance_multiplier"] {data.ships[0]["armor"][field][k]=json!(1.);}}
        let items=&vec![stock_item,replacement_item];
        data.ships[0]["ports"]=json!([{"name":"shield-left","type":"Shield","version":build,"compatible_types":[{"type":"Shield"}],"editable":true,"sizes":{"min":1,"max":1},"equipped_item_uuid":"stock"},{"name":"shield-right","type":"Shield","version":build,"compatible_types":[{"type":"Shield"}],"editable":true,"sizes":{"min":1,"max":1},"equipped_item_uuid":"stock"}]);
        let ship=data.ships[0].clone();
        let gun = data
            .weapons
            .iter()
            .find(|w| {
                w["vehicle_weapon"]["damage"]["alpha"]["physical"]
                    .as_f64()
                    .unwrap_or(0.)
                    > 0.
            })
            .unwrap();
        let port = slots(&ship)
            .into_iter()
            .find(|(_, p)| p["type"] == "Shield")
            .unwrap();
        let replacement = items.iter().find(|i| i["name"] == "Palisade").unwrap();
        let mut scenario = Scenario {
            build: build.clone(),
            groups: vec![Group {
                weapon_id: gun["uuid"].as_str().unwrap().into(),
                quantity: 1,
                mode: "continuous".into(),
                ammo_limit: None,
            }],
            ship_id: ship["uuid"].as_str().unwrap().into(),
            component_id: Some(port.0.clone()),
            shield: 1.,
            armor: 0.,
            distance: 1.,
            path: Some(0.),
            simulation: json!({"seconds":1.}),
        };
        let stock = apply(&data, &mut scenario, items).unwrap();
        let baseline = Ruleset410.calculate(&stock, &scenario).unwrap();
        let before = data.ships[0].clone();
        scenario.simulation["loadout"] = json!({port.0.clone():replacement["uuid"]});
        let active = apply(&data, &mut scenario, items).unwrap();
        let changed = Ruleset410.calculate(&active, &scenario).unwrap();
        assert_eq!(
            active.ships[0]["shield"]["generators"]
                .as_array()
                .unwrap()
                .len(),
            2
        );
        assert!(baseline.simulation["shield_initial"].is_number(), "{}",baseline.simulation);
        assert_ne!(
            baseline.simulation["shield_initial"],
            changed.simulation["shield_initial"]
        );
        assert_eq!(
            scenario.simulation["component_hp"],
            replacement["durability"]["health"]
        );
        assert_eq!(data.ships[0], before);
        scenario.simulation["loadout"] = json!({});
        scenario.simulation["component_hp"] = Value::Null;
        let restored = apply(&data, &mut scenario, items).unwrap();
        assert_eq!(
            restored.ships[0]["shield"]["hp"],
            stock.ships[0]["shield"]["hp"]
        );
        scenario.simulation["loadout"] = json!({port.0: "unknown"});
        assert!(apply(&data, &mut scenario, items).is_err());
    }
}
