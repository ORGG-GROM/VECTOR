//! Physical ordnance splash. Electrical distortion uses its unchanged module.
use serde_json::{json, Value};
use crate::models::number;

pub fn falloff(distance: f64, inner: Option<f64>, outer: Option<f64>) -> Option<f64> {
    let outer = outer.filter(|r| r.is_finite() && *r >= 0.)?;
    if !distance.is_finite() || distance < 0. {return None;}
    let inner = inner.filter(|r| r.is_finite()).unwrap_or(outer).clamp(0., outer);
    Some(if distance > outer {0.} else if distance <= inner {1.} else {(outer-distance)/(outer-inner)})
}
fn hull_damage(ship: &Value, channels: &[Value], factor: f64, armor: f64) -> Option<f64> {
    let mut damage = 0.;
    for channel in channels {
        let kind = channel["type"].as_str()?;
        if kind == "distortion" {continue;}
        let incident = number(channel,"/leak")? * factor;
        if incident <= 0. {continue;}
        let threshold = if armor == 0. {0.} else {number(ship,&format!("/armor/deflection/{kind}"))? * armor};
        if incident <= threshold {continue;}
        let multiplier = number(ship,&format!("/armor/damage_multiplier/{kind}"))?;
        damage += incident * crate::combat::armor_transmission(multiplier, armor);
    }
    Some(damage.max(0.))
}
pub fn record(part: &Value, before: f64, damage: f64, distance: f64, factor: f64) -> Value {
    let after=(before-damage).max(0.);
    json!({"id":part["id"],"name":part["name"],"class":part["class"],"distance":distance,"falloff":factor,"hp_before":before,"hp_after":after,"damage":damage,"applied":before-after,"overkill":(damage-before).max(0.),"destroyed":before>0. && after==0.})
}
pub fn secondary(parts: &mut [Value], candidates: &Value, primary: Option<&str>, ship: &Value, channels: &[Value], armor: f64, inner: Option<f64>, outer: Option<f64>) -> Vec<Value> {
    let mut distances=std::collections::BTreeMap::<String,f64>::new();
    for candidate in candidates.as_array().into_iter().flatten() {
        let (Some(id),Some(distance))=(candidate["id"].as_str(),number(candidate,"/distance")) else {continue};
        if Some(id)==primary || candidate["visible"]!=true || !distance.is_finite() || distance<0. {continue;}
        distances.entry(id.into()).and_modify(|d|*d=d.min(distance)).or_insert(distance);
    }
    let mut events=vec![];
    for (id,distance) in distances {
        let Some(factor)=falloff(distance,inner,outer).filter(|f|*f>0.) else {continue};
        let Some(part)=parts.iter_mut().find(|p|p["id"]==id) else {continue};
        let Some(before)=number(part,"/current_hp") else {continue};
        let Some(damage)=hull_damage(ship,channels,factor,armor) else {continue};
        let event=record(part,before,damage,distance,factor);
        part["current_hp"]=event["hp_after"].clone(); part["geometry_confidence"]=json!("DERIVED");
        if event["destroyed"]==true {part["damage_state"]=json!(if part["class"]=="DETACHABLE" {"DETACHED"} else {"DESTROYED"});}
        events.push(event);
    }
    events
}

#[cfg(test)]
mod tests {
 use super::*;
 #[test] fn sourced_inner_outer_falloff_and_equal_radius_cutoff() {
  for (distance,factor) in [(0.,1.),(2.,1.),(6.,0.5),(10.,0.),(11.,0.)] {assert_eq!(falloff(distance,Some(2.),Some(10.)),Some(factor));}
  assert_eq!(falloff(1.5,Some(1.5),Some(1.5)),Some(1.));assert_eq!(falloff(1.51,Some(1.5),Some(1.5)),Some(0.));assert_eq!(falloff(f64::NAN,Some(0.),Some(10.)),None);
 }
 #[test] fn each_exposed_part_receives_one_falloff_adjusted_hit_and_no_primary_double_hit() {
  let mut parts=vec![json!({"id":"body","current_hp":1000.,"class":"STRUCTURE"}),json!({"id":"wing","current_hp":1000.,"class":"DETACHABLE"}),json!({"id":"rear","current_hp":1000.,"class":"STRUCTURE"})];
  let ship=json!({"armor":{"damage_multiplier":{"physical":1.},"deflection":{"physical":500.}}});let channels=vec![json!({"type":"physical","leak":800.})];
  let candidates=json!([{"id":"body","distance":0.,"visible":true},{"id":"wing","distance":7.,"visible":true},{"id":"wing","distance":6.,"visible":true},{"id":"rear","distance":1.,"visible":false}]);
  let events=secondary(&mut parts,&candidates,Some("body"),&ship,&channels,0.,Some(2.),Some(10.));
  assert_eq!(events.len(),1);assert_eq!(events[0]["damage"],400.);assert_eq!(parts[1]["current_hp"],600.);assert_eq!(parts[0]["current_hp"],1000.);assert_eq!(parts[2]["current_hp"],1000.);
 }
 #[test] fn radial_damage_is_reduced_before_the_armor_gate() {
  let ship=json!({"armor":{"damage_multiplier":{"physical":0.75},"deflection":{"physical":500.}}});let channels=vec![json!({"type":"physical","leak":800.})];
  assert_eq!(hull_damage(&ship,&channels,0.5,1.),Some(0.));assert_eq!(hull_damage(&ship,&channels,1.,1.),Some(600.));
 }
}
