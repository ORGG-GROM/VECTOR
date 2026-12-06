//! Small test-only mechanical examples, not a game catalogue or runtime fallback.
use crate::models::*;
use serde_json::{json,Value};
pub const BUILD:&str="4.10.1-LIVE.12660092";
pub fn personal(build:&str)->Vec<Value>{
 let channel=|amount:f64|json!({"physical":amount,"energy":0.,"distortion":0.,"thermal":0.,"biochemical":0.,"stun":0.});
 let mut charged=json!({"uuid":crate::weapons::SCOURGE,"name":"Charged test weapon","type":"WeaponPersonal","version":build,"personal_weapon":{"rpm":24.,"range":200.,"capacity":5,"pellets_per_shot":1,"damage":{"alpha":channel(24000.),"alpha_total":24000.},"charge":{"time":2.,"cooldown_time":0.5,"overcharge_time":3.,"require_full_charge":0,"interpolate_bonus":0},"charge_modifier":{"damage":300.}},"ammunition":{"penetration":{"base_distance":1.2}}});
 let mut automatic=json!({"uuid":crate::weapons::VENDETTA,"name":"Automatic test weapon","type":"WeaponPersonal","version":build,"personal_weapon":{"rpm":1000.,"range":1000.,"capacity":100,"damage":{"alpha":channel(18.5),"alpha_total":18.5}},"ammunition":{"penetration":{"base_distance":0.}}});
 crate::weapons::normalize(&mut charged);crate::weapons::normalize(&mut automatic);vec![charged,automatic]
}
pub fn ordnance(build:&str)->Vec<Value>{
 let make=|id:&str,cls:&str,alpha:f64,offsets:Vec<f64>,inner:f64,outer:f64|{
  let mut w=json!({"uuid":id,"class_name":cls,"name":"Test ordnance","type":"WeaponOrdnance","version":build,"ordnance":{"kind":"Test payload","projectile_offsets":offsets,"capacity":offsets.len(),"range":2160.,"damage":{"alpha_total":alpha,"alpha":{"physical":alpha,"energy":0.,"distortion":0.,"thermal":0.,"biochemical":0.,"stun":0.}},"explosion_radius":{"min":inner,"max":outer}}});crate::weapons::normalize(&mut w);w
 };
 vec![make(crate::weapons::ANIMUS,"test_sequence",1100.,vec![1.,1.2,1.4],2.,3.),make("test-torpedo","MISL_S09_CS_TALN_Argos",50000.,vec![0.],5.,10.),make("test-launcher","none_special_ballistic_01",41000.,vec![0.],1.,1.5)]
}
pub fn dataset(build:&str)->Dataset {
 let weapon=json!({"uuid":"w","class_name":"TestGun","name":"Test gun","type":"WeaponGun","version":build,"vehicle_weapon":{"rpm":60.,"range":1000.,"capacity":10,"damage":{"alpha":{"physical":100.,"energy":0.,"distortion":0.,"thermal":0.,"biochemical":0.,"stun":0.}}},"ammunition":{"penetration":{"base_distance":1.}}});
 let ship=json!({"uuid":"s","class_name":"TestShip","name":"Test ship","version":build,"shield":{"hp":100.,"generators":[]},"armor":{"health":100.,"deflection":{"physical":1.},"damage_multiplier":{"physical":1.},"resistance_multiplier":{"physical":1.}},"penetration_multiplier":{"components":1.},"ports":[],"parts":[{"name":"Body","damage_max":1000.,"children":[]}]});
 Dataset{build:build.into(),channel:"test".into(),refreshed:"test".into(),weapons:vec![weapon],ships:vec![ship]}
}
