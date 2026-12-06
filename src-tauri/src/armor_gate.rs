use crate::{models::*, State};
use serde_json::{json, Value};
use tauri::Manager;

pub fn classify(channels: &[Value]) -> &'static str {
    if channels.iter().any(|c| c["type"] != "distortion" && c["pass"] == true && number(c, "/leak").unwrap_or(0.) > 0.) { "PASS" }
    else if channels.iter().any(|c| c["type"] == "distortion" && number(c, "/leak").unwrap_or(0.) > 0.) { "BYPASS" }
    else if channels.iter().all(|c| number(c, "/leak").unwrap_or(0.) <= 0.) { "SHIELD_BLOCKED" }
    else { "ARMOR_BLOCKED" }
}

pub fn overview(data: &Dataset, ship_id: &str, shield: f64, armor: f64, face: &str) -> Result<Value> {
    if ![shield,armor].iter().all(|v| v.is_finite() && (0. ..=1.).contains(v)) || !["FRONT","AFT","PORT","STARBOARD","BUBBLE"].contains(&face) {
        return Err(AppError::new("INVALID_INPUT", "Invalid armor gate state"));
    }
    let ship = data.ships.iter().find(|s| s["uuid"] == ship_id).ok_or_else(|| AppError::new("SHIP", "Ship unavailable"))?;
    let mut scenario = Scenario { build:data.build.clone(), ship_id:ship_id.into(), groups:vec![], component_id:None, shield, armor, distance:0., path:None,
        simulation:json!({"seconds":600.,"shield_face":face,"shield_regeneration":false,"target_classification":"INTERNAL_COMPONENT"}) };
    let layout = crate::shield_faces::Layout::new(ship, &scenario);
    let gates: Vec<_> = ["physical","energy","thermal","biochemical","stun"].iter().map(|kind| {
        let base = number(ship, &format!("/armor/deflection/{kind}"));
        json!({"type":kind,"base":base,"current":if armor==0. {Some(0.)} else {base.map(|v| v*armor)}})
    }).collect();
    let mut rows = vec![];
    for weapon in &data.weapons {
        let Some(id) = weapon["uuid"].as_str() else { continue };
        if crate::weapons::is_beam(weapon) {
            rows.push(json!({"id":id,"status":"CONTINUOUS","reason":"Continuous sourced-DPS beam; no discrete projectile alpha threshold. Use Weapon Lab for armor erosion over time."}));
            continue;
        }
        scenario.groups = vec![Group {weapon_id:id.into(),quantity:1,mode:"full".into(),ammo_limit:Some(1)}];
        // Every weapon receives a fresh copy of the chosen starting state. No preceding weapons wear down defenses.
        let result = crate::simulation::simulate(data, &scenario);
        let Some(shot) = result["shots"].as_array().and_then(|s| s.first()) else {
            rows.push(json!({"id":id,"status":"UNKNOWN","reason":result["reason"].as_str().unwrap_or("No first firing event available")}));
            continue;
        };
        let channels = shot["channels"].as_array().cloned().unwrap_or_default();
        let mut status = if channels.is_empty() {"UNKNOWN"} else { classify(&channels) };
        if status == "BYPASS" && number(shot,"/shield_after").unwrap_or(0.) > 0. { status = "SHIELD_BLOCKED"; }
        rows.push(json!({"id":id,"status":status,"alpha":shot["raw"],"shield_resisted":shot["shield_resisted"],"shield_absorbed":shot["shield_damage"],"armor_input":shot["armor_input"],"channels":channels,"face":shot["shield_face"],"event_kind":shot["event_kind"],"reason":if status=="BYPASS" {"Distortion bypasses armor; this checks shield transmission only. Component area reach and shutdown are not evaluated."} else {"One projectile, normal impact, full charge when applicable; passing the gate does not confirm component penetration or destruction."}}));
    }
    Ok(json!({"build":data.build,"ship_id":ship_id,"shield_face":layout.names[layout.index],"shield_max":number(ship,"/shield/hp").map(|hp|hp*layout.share()),"shield_hp":number(ship,"/shield/hp").map(|hp|hp*layout.share()*shield),"armor_max":number(ship,"/armor/health"),"armor_hp":number(ship,"/armor/health").map(|hp|hp*armor),"gates":gates,"rows":rows}))
}

#[tauri::command]
pub async fn armor_gate_overview(app: tauri::AppHandle, ship_id: String, shield: f64, armor: f64, face: String) -> Result<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        let state=app.state::<State>();
        let data=state.lock.lock().map_err(|_| AppError::new("LOCK","Data lock unavailable"))?.data.clone();
        overview(&data,&ship_id,shield,armor,&face)
    }).await.map_err(|e| AppError::new("TASK",e))?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn mixed_damage_uses_per_channel_gate_not_summed_alpha() {
        let blocked=vec![json!({"type":"physical","leak":60,"pass":false}),json!({"type":"energy","leak":60,"pass":false})];
        assert_eq!(classify(&blocked),"ARMOR_BLOCKED");
        let mut passed=blocked; passed[1]["pass"]=json!(true);
        assert_eq!(classify(&passed),"PASS");
    }
    #[test]
    fn distortion_bypass_requires_actual_shield_transmission() {
        assert_eq!(classify(&[json!({"type":"distortion","leak":0,"pass":true})]),"SHIELD_BLOCKED");
        assert_eq!(classify(&[json!({"type":"distortion","leak":100,"pass":true})]),"BYPASS");
    }
}
