//! Adapt source personal weapons to the common projectile schema, preserving their platform.
use crate::models::*;
use serde_json::{json, Value};
pub const SCOURGE: &str = "699db405-4ca1-4993-ba58-a9f90001ae6b";
pub const VENDETTA: &str = "e302c7ae-b850-412d-983e-36dbf04f98fe";
pub const ANIMUS: &str = "3666c8ac-d552-4006-8c47-7e8f773b11a4";
pub const BEAM_STEP: f64 = 0.05;
#[cfg(test)]
mod projectile_tests {
    use super::*;
    #[test]
    fn legacy_scatter_alpha_is_converted_once_and_local_alpha_is_not_divided() {
        let mut w=json!({"type":"WeaponGun","vehicle_weapon":{"modes":[{"pellets_per_shot":8}],"damage":{"alpha":{"energy":1116.},"alpha_total":1116.,"dps_total":930.}}});
        normalize(&mut w);assert_eq!(w["vehicle_weapon"]["damage"]["alpha_total"],139.5);assert_eq!(w["vehicle_weapon"]["damage"]["dps_total"],930.);
        normalize(&mut w);assert_eq!(w["vehicle_weapon"]["damage"]["alpha_total"],139.5);
        let mut local=json!({"type":"WeaponGun","vehicle_weapon":{"alpha_basis":"SINGLE_PROJECTILE","pellets_per_shot":8,"damage":{"alpha":{"energy":139.5},"alpha_total":139.5}}});
        normalize(&mut local);assert_eq!(local["vehicle_weapon"]["damage"]["alpha_total"],139.5);
    }
}
pub fn pellets(w:&Value)->u32 {number(w,"/vehicle_weapon/pellets_per_shot").filter(|n|*n>=1. && *n<=1024.).unwrap_or(1.) as u32}
fn normalize_projectiles(w:&mut Value) {
    let count=number(w,"/vehicle_weapon/pellets_per_shot").or_else(||w["vehicle_weapon"]["modes"].as_array().and_then(|ms|ms.iter().find_map(|m|number(m,"/pellets_per_shot")))).unwrap_or(1.).max(1.);
    if count>1. && w["vehicle_weapon"]["alpha_basis"]!="SINGLE_PROJECTILE" {
        for k in ["physical","energy","distortion","thermal","biochemical","stun"] {if let Some(a)=number(w,&format!("/vehicle_weapon/damage/alpha/{k}")){w["vehicle_weapon"]["damage"]["alpha"][k]=json!(a/count);}}
        if let Some(a)=number(w,"/vehicle_weapon/damage/alpha_total"){w["vehicle_weapon"]["damage"]["alpha_total"]=json!(a/count);}
        w["vehicle_weapon"]["alpha_basis"]=json!("SINGLE_PROJECTILE");
    }
    w["vehicle_weapon"]["pellets_per_shot"]=json!(count);
}
pub fn is_beam(w: &Value) -> bool {
    w["vehicle_weapon"]["modes"].as_array().is_some_and(|ms| ms.iter().any(|m| m["type"] == "beam" && number(m,"/damage_per_second").is_some_and(|d| d>0.)))
}
pub fn normalize(w: &mut Value) {
    if w["ordnance"].is_object() {
        w["platform_class"] = json!("ORDNANCE");
        w["vehicle_weapon"] = json!({"type":w["ordnance"]["kind"],"rpm":null,"range":w["ordnance"]["range"],"capacity":w["ordnance"]["capacity"],"damage":w["ordnance"]["damage"]});
        w["ammunition"] = json!({"explosion_radius":w["ordnance"]["explosion_radius"]});
        return;
    }
    if is_beam(w) { w["vehicle_weapon"]["type"] = json!("Laser Beam"); w["beam"] = json!({"step_seconds":BEAM_STEP,"dps":w["vehicle_weapon"]["damage"]["dps"]}); return; }
    if w["type"] == "EMP" {
        w["platform_class"] = json!("EMP DEVICE");
        w["weapon_type"] = json!("EMP");
        let period = number(w, "/emp/charge_duration").unwrap_or(0.)
            + number(w, "/emp/unleash_duration").unwrap_or(0.)
            + number(w, "/emp/cooldown_duration").unwrap_or(0.);
        w["vehicle_weapon"] = json!({"type":"EMP Pulse","rpm":if period>0. {Some(60./period)} else {None},"range":w["emp"]["emp_radius"],"damage":{"alpha_total":w["emp"]["distortion_damage"],"alpha":{"physical":0.,"energy":0.,"distortion":w["emp"]["distortion_damage"],"thermal":0.,"biochemical":0.,"stun":0.}}});
        return;
    }
    if w["type"] != "WeaponPersonal" {
        normalize_projectiles(w);
        return;
    }
    w["platform_class"] = json!("PERSONAL / ANTI-VEHICLE");
    w["weapon_type"] = json!(if w["personal_weapon"]["charge"].is_object() {
        "RAILGUN"
    } else {
        "HMG / GATLING"
    });
    w["vehicle_weapon"] = w["personal_weapon"].clone();
    normalize_projectiles(w);
}
#[cfg(test)]
pub fn bundled(build:&str)->Option<Value>{crate::test_fixtures::personal(build).into_iter().next()}
#[cfg(test)]
pub fn bundled_personal(build:&str)->Vec<Value>{crate::test_fixtures::personal(build)}
#[cfg(test)]
pub fn bundled_ordnance(build:&str)->Vec<Value>{crate::test_fixtures::ordnance(build)}
/// Full source alpha already includes charge_modifier. Never multiply it again.
pub fn charged(w: &Value, mode: &str) -> Result<(Value, f64, f64)> {
    let mut w = w.clone();
    normalize(&mut w);
    if is_beam(&w) {
        // Numerical integration cadence, never a sourced RPM or projectile alpha.
        for k in ["physical","energy","distortion","thermal","biochemical","stun"] {
            let d = number(&w,&format!("/vehicle_weapon/damage/dps/{k}")).ok_or_else(||AppError::new("BEAM","Beam channel DPS unavailable"))?;
            w["vehicle_weapon"]["damage"]["alpha"][k]=json!(d*BEAM_STEP);
        }
        w["vehicle_weapon"]["damage"]["alpha_total"]=json!(w["vehicle_weapon"]["damage"]["alpha"].as_object().unwrap().values().filter_map(Value::as_f64).sum::<f64>());
        w["vehicle_weapon"]["rpm"]=json!(60./BEAM_STEP);
        return Ok((w,BEAM_STEP,BEAM_STEP));
    }
    if w["ordnance"].is_object() {
        let start = w["ordnance"]["projectile_offsets"][0].as_f64().unwrap_or(0.);
        w["vehicle_weapon"]["rpm"]=json!(60.);
        return Ok((w,start,1.));
    }
    if w["type"] == "EMP" {
        let charge = number(&w, "/emp/charge_duration")
            .ok_or_else(|| AppError::new("EMP", "Charge time missing"))?;
        let period = charge
            + number(&w, "/emp/unleash_duration")
                .ok_or_else(|| AppError::new("EMP", "Unleash time missing"))?
            + number(&w, "/emp/cooldown_duration")
                .ok_or_else(|| AppError::new("EMP", "Cooldown missing"))?;
        return Ok((w, charge, period));
    }
    if !w
        .pointer("/personal_weapon/charge")
        .is_some_and(Value::is_object)
    {
        return Ok((w, 0., 0.));
    }
    let full = number(&w, "/personal_weapon/charge/time")
        .ok_or_else(|| AppError::new("CHARGE", "Charge time unavailable"))?;
    let cooldown = number(&w, "/personal_weapon/charge/cooldown_time")
        .ok_or_else(|| AppError::new("CHARGE", "Cooldown unavailable"))?;
    let bonus = number(&w, "/personal_weapon/charge_modifier/damage")
        .ok_or_else(|| AppError::new("CHARGE", "Charge multiplier unavailable"))?;
    let base_ratio = 1. / bonus.max(1.);
    let (duration, ratio) = match mode {
        "minimum" if w["personal_weapon"]["charge"]["require_full_charge"] == 0 => (0., base_ratio),
        "partial" if w["personal_weapon"]["charge"]["interpolate_bonus"] == 1 => {
            (full * 0.5, base_ratio + (1. - base_ratio) * 0.5)
        }
        "partial" => {
            return Err(AppError::new(
                "CHARGE",
                "Source disables interpolated charge bonus; partial charge damage is not supported",
            ))
        }
        "overcharge" => (
            number(&w, "/personal_weapon/charge/overcharge_time")
                .ok_or_else(|| AppError::new("CHARGE", "Overcharge unavailable"))?,
            1.,
        ),
        "full" | "continuous" | "burst" | "sustained" => (full, 1.),
        _ => return Err(AppError::new("CHARGE", "Unsupported charge state")),
    };
    for k in [
        "physical",
        "energy",
        "distortion",
        "thermal",
        "biochemical",
        "stun",
    ] {
        let alpha = number(&w, &format!("/personal_weapon/damage/alpha/{k}"))
            .ok_or_else(|| AppError::new("CHARGE", "Charge alpha unavailable"))?
            * ratio;
        w["vehicle_weapon"]["damage"]["alpha"][k] = json!(alpha);
    }
    w["vehicle_weapon"]["damage"]["alpha_total"] =
        json!(number(&w, "/personal_weapon/damage/alpha_total").unwrap_or(0.) * ratio);
    // Repeated charge begins only after cooldown. Minimum-charge firing retains source RPM.
    let nominal=if duration==0. {number(&w,"/personal_weapon/nominal_rpm")} else {None};
    let period = (duration + cooldown).max(60. / nominal.or_else(||number(&w, "/personal_weapon/rpm")).unwrap_or(24.));
    w["vehicle_weapon"]["rpm"] = json!(60. / period);
    Ok((w, duration, period))
}
