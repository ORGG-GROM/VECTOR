//! Current-build combat statistics, read directly from DataCore and vehicle XML.
use serde_json::{Map, Value, json};
use starbreaker_datacore::{
    Database,
    loadout::{EntityIndex, LoadoutNode, resolve_loadout_indexed},
    types::Record,
};
use starbreaker_p4k::MappedP4k;
use std::{cell::RefCell, collections::HashMap, fs, path::Path};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
const KINDS: [&str; 6] = [
    "physical",
    "energy",
    "distortion",
    "thermal",
    "biochemical",
    "stun",
];
const TITLES: [&str; 6] = [
    "Physical",
    "Energy",
    "Distortion",
    "Thermal",
    "Biochemical",
    "Stun",
];
fn number(v: &Value, p: &str) -> Option<f64> {
    v.pointer(p)?.as_f64().filter(|n| n.is_finite())
}
fn comp(v: &Value, kind: &str) -> Value {
    v["Components"]
        .as_array()
        .and_then(|cs| cs.iter().find(|c| c["_Type_"] == kind))
        .cloned()
        .unwrap_or(Value::Null)
}
fn key(s: &str) -> String {
    s.replace('\\', "/")
        .trim_end_matches(".json")
        .trim_end_matches(".xml")
        .split('/')
        .filter(|p| !p.is_empty() && *p != "." && *p != ".." && *p != "file:")
        .collect::<Vec<_>>()
        .join("/")
        .trim_start_matches("Data/")
        .to_ascii_lowercase()
}
fn damage(v: &Value) -> Value {
    Value::Object(
        KINDS
            .iter()
            .zip(TITLES)
            .map(|(k, t)| (k.to_string(), v[format!("Damage{t}")].clone()))
            .collect(),
    )
}
fn total(v: &Value) -> Option<f64> {
    KINDS.iter().map(|k| v[*k].as_f64()).sum()
}
fn first<'a>(v: &'a Value, predicate: &impl Fn(&Value) -> bool) -> Option<&'a Value> {
    if predicate(v) {
        return Some(v);
    }
    match v {
        Value::Array(a) => a.iter().find_map(|x| first(x, predicate)),
        Value::Object(o) => o.values().find_map(|x| first(x, predicate)),
        _ => None,
    }
}
fn ai_only_ship(class: &str, name: &str) -> bool {
    class.split(|c: char| c == '_' || c == '-' || c.is_whitespace())
        .any(|part| part.eq_ignore_ascii_case("AI") || part.eq_ignore_ascii_case("NPC"))
        || name.to_ascii_lowercase().split(|c: char| !c.is_ascii_alphanumeric())
            .filter(|p| !p.is_empty()).collect::<Vec<_>>().windows(2)
            .any(|p| (p[0] == "ai" || p[0] == "npc") && p[1] == "only")
}
fn npc_variant(class: &str) -> bool {
    class.split('_').any(|part| ["Unmanned", "Wreck", "Crewless", "Hijacked", "Mission", "Template", "Test", "PU", "SalvageableDebris"]
        .iter().any(|marker| part.eq_ignore_ascii_case(marker)))
}
fn tags(v: &Value) -> Vec<&str> {
    v.as_str().unwrap_or("").split_whitespace().collect()
}
fn impact_damage(projectile: &Value) -> Value {
    let mut result = damage(&projectile["damage"]);
    let d = &projectile["detonationParams"];
    if d["explodeOnFinalImpact"] == true || d["explodeOnImpact"] == true {
        let blast = damage(&d["explosionParams"]["damage"]);
        for k in KINDS {
            result[k] = json!(
                result[k]
                    .as_f64()
                    .zip(blast[k].as_f64())
                    .map(|(a, b)| a + b)
            );
        }
    }
    result
}
fn sequence_offsets(actions: &Value) -> Option<Vec<f64>> {
    let s = first(actions, &|v| v["_Type_"] == "SWeaponActionSequenceParams")?;
    let mut t = 0.;
    let mut out = vec![];
    for e in s["sequenceEntries"].as_array()? {
        let delay = number(e, "/delay")?;
        let dt = match e["unit"].as_str()? {
            "RPM" if delay > 0. => 60. / delay,
            "Seconds" | "Second" => delay,
            _ => return None,
        };
        for _ in 0..e["repetitions"].as_u64()?.min(4096) {
            t += dt;
            out.push(t);
        }
    }
    Some(out)
}
fn utc_time(seconds: u64) -> String {
    let z = (seconds / 86400) as i64 + 719468;
    let era = z / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let mut y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = mp + if mp < 10 { 3 } else { -9 };
    if month <= 2 {
        y += 1;
    }
    let sec = seconds % 86400;
    format!(
        "{y:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        sec / 3600,
        sec % 3600 / 60,
        sec % 60
    )
}
struct Context<'a> {
    db: &'a Database<'a>,
    files: HashMap<String, usize>,
    ids: HashMap<String, usize>,
    names: HashMap<String, usize>,
    cache: RefCell<HashMap<usize, Value>>,
    loc: HashMap<String, String>,
    build: String,
}
impl<'a> Context<'a> {
    fn new(db: &'a Database<'a>, p4k: &MappedP4k, build: String) -> Result<Self> {
        let mut files = HashMap::new();
        let mut ids = HashMap::new();
        let mut names = HashMap::new();
        for (i, r) in db.records().iter().enumerate() {
            ids.insert(r.id.to_string(), i);
            let name = db.resolve_string2(r.name_offset);
            if name.starts_with("EntityClassDefinition.") && db.is_main_record(r) {
                names.insert(
                    name.rsplit('.').next().unwrap_or("").to_ascii_lowercase(),
                    i,
                );
            }
            if db.is_main_record(r) {
                files.insert(key(db.resolve_string(r.file_name_offset)), i);
            }
        }
        let bytes = p4k.read_file("Data\\Localization\\english\\global.ini")?;
        let text = String::from_utf8_lossy(&bytes);
        let loc = text
            .lines()
            .filter_map(|l| l.trim_start_matches('\u{feff}').split_once('='))
            .map(|(k, v)| (k.to_ascii_lowercase(), v.to_string()))
            .collect();
        Ok(Self {
            db,
            files,
            ids,
            names,
            cache: RefCell::new(HashMap::new()),
            loc,
            build,
        })
    }
    fn body(&self, r: &Record) -> Value {
        let i = self.ids[&r.id.to_string()];
        if let Some(v) = self.cache.borrow().get(&i) {
            return v.clone();
        }
        let value = starbreaker_datacore::export::to_json_compact(self.db, r)
            .ok()
            .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
            .map(|v| v["_RecordValue_"].clone())
            .unwrap_or(Value::Null);
        self.cache.borrow_mut().insert(i, value.clone());
        value
    }
    fn resolve(&self, v: &Value) -> Value {
        let i = v["_RecordId_"]
            .as_str()
            .and_then(|s| self.ids.get(s))
            .or_else(|| v.as_str().and_then(|s| self.files.get(&key(s))));
        i.map(|i| self.body(&self.db.records()[*i]))
            .unwrap_or_else(|| {
                if v.is_object() {
                    v.clone()
                } else {
                    Value::Null
                }
            })
    }
    fn entity(&self, name: &str) -> Option<&Record> {
        self.names
            .get(&name.to_ascii_lowercase())
            .map(|i| &self.db.records()[*i])
    }
    fn localized(&self, v: &Value, fallback: &str) -> String {
        let text = v.as_str().unwrap_or("");
        if text.starts_with('@') {
            self.loc
                .get(&text.trim_start_matches('@').to_ascii_lowercase())
                .filter(|s| !s.is_empty() && !s.starts_with('<'))
                .cloned()
                .unwrap_or_else(|| fallback.into())
        } else if text.is_empty() {
            fallback.into()
        } else {
            text.into()
        }
    }
    fn base(&self, r: &Record, v: &Value, kind: &str) -> Value {
        let cls = self
            .db
            .resolve_string2(r.name_offset)
            .rsplit('.')
            .next()
            .unwrap_or("");
        let a = comp(v, "SAttachableComponentParams")["AttachDef"].clone();
        let d = &a["inventoryOccupancyDimensions"];
        let h = comp(v, "SHealthComponentParams");
        let dist = comp(v, "SDistortionParams");
        let decay = number(&dist, "/DecayRate");
        let max = number(&dist, "/Maximum");
        let delay = number(&dist, "/DecayDelay");
        let resistance: Map<String, Value> = KINDS
            .iter()
            .zip(TITLES)
            .map(|(k, t)| {
                (
                    k.to_string(),
                    h["DamageResistances"][format!("{t}Resistance")]["Multiplier"].clone(),
                )
            })
            .collect();
        let manufacturer = self.resolve(&a["Manufacturer"]);
        json!({"uuid":r.id.to_string(),"class_name":cls,"name":self.localized(&a["Localization"]["Name"],cls),"type":kind,"sub_type":a["SubType"],"size":a["Size"],"version":self.build,"source_kind":"LOCAL_DATACORE","source":"Local Data.p4k / DataCore","source_record":self.db.resolve_string2(r.name_offset),"source_file":self.db.resolve_string(r.file_name_offset),"tags":tags(&a["Tags"]),"required_tags":tags(&a["RequiredTags"]),"manufacturer":{"name":self.localized(&manufacturer["Localization"]["Name"],manufacturer["Code"].as_str().unwrap_or("Unknown manufacturer"))},"dimension":{"true_dimension":{"width":d["x"],"length":d["y"],"height":d["z"]}},"durability":{"health":h["Health"],"resistance":resistance},"distortion":{"max":dist["Maximum"],"maximum":dist["Maximum"],"decay_rate":decay,"decay_delay":delay,"warning_ratio":dist["WarningRatio"],"recovery_ratio":dist["RecoveryRatio"],"shutdown_time":max.zip(decay).zip(delay).and_then(|((m,r),d)|if r>0.{Some(m/r+d)}else{None}),"shutdown_time_source":"Derived: Maximum / DecayRate + DecayDelay"}})
    }
    fn item(&self, r: &Record, v: &Value, kind: &str) -> Value {
        let mut out = self.base(r, v, kind);
        if ["PowerPlant", "Cooler"].contains(&kind) {
            let resource = comp(v, "ItemResourceComponentParams");
            let online = resource["states"]
                .as_array()
                .and_then(|states| states.iter().find(|s| s["name"] == "Online"));
            let supply = online.and_then(|s| {
                first(s, &|v| {
                    (v["_Type_"] == "ItemResourceDeltaGeneration" || v["_Type_"] == "ItemResourceDeltaConversion")
                        && v["generation"]["resource"]
                            == if kind == "PowerPlant" {
                                "Power"
                            } else {
                                "Coolant"
                            }
                })
            });
            let units = supply.and_then(|s| number(s, "/generation/resourceAmountPerSecond/units"));
            let standard = supply.and_then(|s| number(s, "/generation/resourceAmountPerSecond/standardResourceUnits"));
            if kind == "PowerPlant" {
                out["power_plant"] = json!({"power_segment_generation":units});
            } else {
                out["cooler"] = json!({"coolant_segment_generation":units,"cooling_rate":standard});
            }
            out["resource_network"] = resource;
        }
        if kind == "Shield" {
            let s = comp(v, "SCItemShieldGeneratorParams");
            let pairs = |key: &str| {
                Value::Object(
                    KINDS
                        .iter()
                        .enumerate()
                        .map(|(i, k)| {
                            (
                                k.to_string(),
                                json!({"min":s[key][i]["Min"],"max":s[key][i]["Max"]}),
                            )
                        })
                        .collect(),
                )
            };
            out["shield"] = json!({"max_health":s["MaxShieldHealth"],"max_regen":s["MaxShieldRegen"],"regen_rate":s["MaxShieldRegen"],"regen_delay":{"damage":s["DamagedRegenDelay"],"downed":s["DownedRegenDelay"]},"downed_regen_delay":s["DownedRegenDelay"],"damaged_regen_delay":s["DamagedRegenDelay"],"absorption":pairs("ShieldAbsorption"),"resistance":pairs("ShieldResistance")});
        }
        if kind == "Armor" {
            let a = comp(v, "SCItemVehicleArmorParams");
            out["armor"] = json!({"uuid":r.id.to_string(),"health":out["durability"]["health"],"deflection":damage(&a["armorDeflection"]["deflectionValue"]),"damage_multiplier":damage(&a["damageMultiplier"]),"resistance_multiplier":out["durability"]["resistance"],"penetration_resistance":{"base":a["armorPenetrationResistance"]["basePenetrationReduction"],"channels":damage(&a["armorPenetrationResistance"]["penetrationAbsorptionForType"])}});
        }
        if kind == "EMP" {
            let p = first(v, &|x| {
                x["_Type_"].as_str().is_some_and(|s| {
                    s.to_ascii_lowercase().contains("emp") && x.get("distortionDamage").is_some()
                })
            })
            .cloned()
            .unwrap_or(Value::Null);
            out["emp"] = json!({"distortion_damage":p["distortionDamage"],"emp_radius":p["empRadius"],"charge_duration":p["chargeTime"],"unleash_duration":p["unleashTime"],"cooldown_duration":p["cooldownTime"]});
        }
        if ["WeaponGun", "WeaponPersonal"].contains(&kind) {
            self.gun(r, v, &mut out);
        }
        if ["Missile", "Bomb"].contains(&kind) {
            let p = comp(
                v,
                if kind == "Missile" {
                    "SCItemMissileParams"
                } else {
                    "SCItemBombParams"
                },
            );
            let e = &p["explosionParams"];
            let alpha = damage(&e["damage"]);
            out["type"] = json!("WeaponOrdnance");
            out["ordnance"] = json!({"kind":if kind=="Missile" && number(&out,"/size").unwrap_or(0.)>=5.{"Torpedo"}else{kind},"projectile_offsets":[0.],"capacity":1,"range":number(&p,"/targetingParams/lockRangeMax").filter(|r|*r>0.).or_else(||number(&p,"/GCSParams/linearSpeed").zip(number(&p,"/maxLifetime")).map(|(a,b)|a*b)),"damage":{"alpha_total":total(&alpha),"alpha":alpha},"explosion_radius":{"min":e["minRadius"],"max":e["maxRadius"]}});
        }
        out
    }
    fn gun(&self, r: &Record, v: &Value, out: &mut Value) {
        let w = comp(v, "SCItemWeaponComponentParams");
        let actions = &w["fireActions"];
        let action = first(actions, &|x| {
            x["launchParams"].is_object() && x.get("fireRate").is_some()
        })
        .cloned()
        .unwrap_or(Value::Null);
        let charge = first(actions, &|x| {
            x["_Type_"] == "SWeaponActionFireChargedParams"
        })
        .cloned()
        .unwrap_or(Value::Null);
        let launch = &action["launchParams"];
        let container = comp(v, "SAmmoContainerComponentParams");
        let indirect = self.resolve(&w["ammoContainerRecord"]);
        let container = if container["ammoParamsRecord"].is_null() {
            comp(&indirect, "SAmmoContainerComponentParams")
        } else {
            container
        };
        let ammo = self.resolve(&container["ammoParamsRecord"]);
        let p = &ammo["projectileParams"];
        let mut alpha = impact_damage(p);
        let multiplier = number(launch, "/damageMultiplier").unwrap_or(1.);
        // The source AmmoParams DamageInfo is ONE projectile. pelletCount is
        // deliberately separate and never multiplies the armor-gate alpha.
        let charge_modifier = charge
            .get("maxChargeModifier")
            .or_else(|| charge.get("chargeModifier"))
            .or_else(|| charge.get("modifier"));
        let full_multiplier = charge_modifier
            .and_then(|m| number(m, "/damageMultiplier"))
            .unwrap_or(1.);
        for k in KINDS {
            if let Some(n) = alpha[k].as_f64() {
                alpha[k] = json!(n * multiplier * full_multiplier);
            }
        }
        let pellets = launch["pelletCount"]
            .as_u64()
            .filter(|n| *n > 0)
            .unwrap_or(1);
        let nominal_rpm = number(&action, "/fireRate");
        let rpm = if charge.is_null() {
            nominal_rpm
        } else {
            number(&charge, "/chargeTime")
                .zip(number(&charge, "/cooldownTime"))
                .zip(nominal_rpm)
                .map(|((t, c), r)| 60. / (t + c).max(60. / r))
        };
        let speed = number(&ammo, "/speed");
        let life = number(&ammo, "/lifetime");
        let range = speed.zip(life).map(|(a, b)| a * b);
        let dps = Value::Object(
            KINDS
                .iter()
                .map(|k| {
                    (
                        k.to_string(),
                        json!(
                            alpha[*k]
                                .as_f64()
                                .zip(rpm)
                                .map(|(a, r)| a * r / 60. * pellets as f64)
                        ),
                    )
                })
                .collect(),
        );
        let cls = out["class_name"].as_str().unwrap_or("").to_string();
        let label = if cls.starts_with("RPOD_") {
            "Rocket Pod"
        } else if cls.to_ascii_lowercase().contains("scatter") {
            if number(&alpha, "/physical").unwrap_or(0.) > 0. {
                "Ballistic Scattergun"
            } else if number(&alpha, "/distortion").unwrap_or(0.) > 0. {
                "Distortion Scattergun"
            } else {
                "Laser Scattergun"
            }
        } else {
            out["name"].as_str().unwrap_or("Weapon")
        };
        let model = json!({"type":label,"nominal_rpm":nominal_rpm,"rpm":rpm,"range":range,"capacity":number(&container,"/maxAmmoCount").filter(|n|*n>0.),"pellets_per_shot":pellets,"alpha_basis":"SINGLE_PROJECTILE","damage":{"alpha":alpha,"alpha_total":total(&alpha),"dps":dps,"dps_total":total(&dps)},"modes":[{"type":if !charge.is_null(){"charged"}else{"projectile"},"rpm":rpm,"pellets_per_shot":pellets}],"charge":if charge.is_null(){Value::Null}else{json!({"time":charge["chargeTime"],"overcharge_time":charge["overchargeTime"],"cooldown_time":charge["cooldownTime"],"require_full_charge":charge["fireOnlyOnFullCharge"].as_bool().map(|v|v as u8),"interpolate_bonus":charge["interpolateChargeBonus"].as_bool().map(|v|v as u8)})},"charge_modifier":if charge.is_null(){Value::Null}else{json!({"damage":full_multiplier})}});
        out["vehicle_weapon"] = model.clone();
        if out["type"] == "WeaponPersonal" {
            out["personal_weapon"] = model;
        }
        let explosion = &p["detonationParams"]["explosionParams"];
        let radius = if number(p, "/impactRadius").is_some_and(|r| r > 0.) {
            json!({"min":p["minImpactRadius"],"max":p["impactRadius"]})
        } else {
            json!({"min":explosion["minRadius"],"max":explosion["maxRadius"]})
        };
        let ammo_id = container["ammoParamsRecord"]
            .as_str()
            .and_then(|s| self.files.get(&key(s)))
            .map(|i| self.db.records()[*i].id.to_string());
        out["ammunition"] = json!({"uuid":ammo_id,"speed":speed,"lifetime":life,"range":range,"penetration":{"base_distance":p["penetrationParams"]["basePenetrationDistance"],"near_radius":p["penetrationParams"]["nearRadius"],"far_radius":p["penetrationParams"]["farRadius"]},"explosion_radius":radius});
        out["source_values"] = json!({"projectile_damage":p["damage"],"impact_explosion_damage":explosion["damage"],"pellet_count":pellets,"launch_damage_multiplier":multiplier,"full_charge_damage_multiplier":full_multiplier});
        if let Some(beam) = first(actions, &|v| v["_Type_"] == "SWeaponActionFireBeamParams") {
            let dps = damage(&beam["damagePerSecond"]);
            out["vehicle_weapon"] = json!({"type":"Laser Beam","rpm":null,"range":beam["zeroDamageRange"],"full_damage_range":beam["fullDamageRange"],"damage":{"alpha_total":null,"dps_total":total(&dps),"dps":dps},"modes":[{"type":"beam","damage_per_second":total(&dps),"charge_up_time":beam["chargeUpTime"],"charge_down_time":beam["chargeDownTime"]}]});
        }
        if cls == "none_special_ballistic_01" {
            out["ordnance"] = json!({"kind":"Rocket Launcher","projectile_offsets":[0.],"capacity":container["maxAmmoCount"],"range":range,"damage":{"alpha":alpha,"alpha_total":total(&alpha)},"explosion_radius":out["ammunition"]["explosion_radius"]});
        }
        if launch["_Type_"] == "SMissileLauncher" {
            fn missile_payload(ctx: &Context, node: &LoadoutNode) -> Option<Value> {
                let v = ctx.body(&node.record);
                if comp(&v, "SCItemMissileParams").is_object() {
                    return Some(v);
                }
                node.children.iter().find_map(|n| missile_payload(ctx, n))
            }
            let index = EntityIndex::new(self.db);
            let tree = resolve_loadout_indexed(&index, r);
            let from_ports = missile_payload(self, &tree.root);
            let loadout = comp(v, "SEntityComponentDefaultLoadoutParams");
            let payload = from_ports
                .or_else(|| {
                    loadout["loadout"]["entries"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .find_map(|e| {
                            let name = e["entityClassName"].as_str().unwrap_or("");
                            let candidate = if name.is_empty() {
                                self.resolve(&e["entityClassReference"])
                            } else {
                                self.entity(name)
                                    .map(|r| self.body(r))
                                    .unwrap_or(Value::Null)
                            };
                            if comp(&candidate, "SCItemMissileParams").is_object() {
                                Some(candidate)
                            } else {
                                None
                            }
                        })
                })
                .unwrap_or(Value::Null);
            let missile = comp(&payload, "SCItemMissileParams");
            let e = &missile["explosionParams"];
            let alpha = damage(&e["damage"]);
            let offsets = sequence_offsets(actions);
            out["ordnance"] = json!({"kind":"Missile Launcher","projectile_offsets":offsets,"capacity":offsets.as_ref().map(Vec::len),"range":number(&missile,"/targetingParams/lockRangeMax").filter(|r|*r>0.).or_else(||number(&missile,"/GCSParams/linearSpeed").zip(number(&missile,"/maxLifetime")).map(|(s,t)|s*t)),"damage":{"alpha":alpha,"alpha_total":total(&alpha)},"explosion_radius":{"min":e["minRadius"],"max":e["maxRadius"]}});
        }
    }
}
fn xml_value(xml: &starbreaker_cryxml::CryXml, n: &starbreaker_cryxml::CryXmlNode) -> Value {
    json!({"tag":xml.node_tag(n),"attributes":xml.node_attributes(n).map(|(k,v)|(k.to_string(),json!(v))).collect::<Map<_,_>>(),"children":xml.node_children(n).map(|c|xml_value(xml,c)).collect::<Vec<_>>()})
}
fn children<'a>(v: &'a Value, tag: &str) -> Vec<&'a Value> {
    v["children"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|c| c["tag"] == tag)
        .collect()
}
fn xml_parts(root: &Value, critical: &mut Vec<Value>, detach: &mut Vec<Value>) -> Vec<Value> {
    let mut out = vec![];
    for container in children(root, "Parts") {
        for p in children(container, "Part") {
            let a = &p["attributes"];
            let hp = a["damageMax"].as_str().and_then(|s| s.parse::<f64>().ok());
            let sub = xml_parts(p, critical, detach);
            let behaviors = children(p, "DamageBehaviors");
            let destroys = behaviors.iter().any(|b| {
                first(b, &|v| {
                    v["tag"] == "Group" && v["attributes"]["name"] == "Destroy"
                })
                .is_some()
            });
            if let Some(hp) = hp.filter(|h| *h > 0.) {
                if destroys {
                    critical.push(json!({"Name":a["name"],"HP":hp}));
                } else if a["detachRatio"].as_str().is_some_and(|s| s != "0") {
                    detach.push(json!({"Name":a["name"],"HP":hp}));
                }
            }
            if hp.is_some() || !sub.is_empty() {
                out.push(json!({"name":a["name"],"damage_max":hp,"children":sub,"source":"Local vehicle XML"}));
            }
        }
    }
    out
}
fn ports(
    ctx: &Context,
    node: &LoadoutNode,
    parent: &Value,
    xml_defs: &HashMap<String, Value>,
    items: &mut HashMap<String, Value>,
    generators: &mut Vec<Value>,
    armor: &mut Value,
    face: &mut Value,
    prefix: &str,
) -> Vec<Value> {
    let mut out = vec![];
    for child in &node.children {
        let v = ctx.body(&child.record);
        let a = comp(&v, "SAttachableComponentParams")["AttachDef"].clone();
        let kind = a["Type"].as_str().unwrap_or("");
        let path = if prefix.is_empty() {
            child.item_port_name.clone()
        } else {
            format!("{prefix}/{}", child.item_port_name)
        };
        let item = ctx.item(&child.record, &v, kind);
        if kind == "Shield" {
            let mut g = item["shield"].clone();
            g["port_id"] = json!(path);
            g["item_id"] = item["uuid"].clone();
            generators.push(g);
        }
        if kind == "Armor" {
            *armor = item["armor"].clone();
        }
        if kind == "ShieldController" {
            *face = comp(&v, "SCItemShieldEmitterParams")["FaceType"].clone();
        }
        let sub = ports(
            ctx, child, &v, xml_defs, items, generators, armor, face, &path,
        );
        if CORE.contains(&kind) {
            items
                .entry(child.record.id.to_string())
                .or_insert(item.clone());
        }
        if CORE.contains(&kind) || !sub.is_empty() {
            let defs = comp(parent, "SItemPortContainerComponentParams");
            let definition = defs["Ports"]
                .as_array()
                .and_then(|ps| ps.iter().find(|p| p["Name"] == child.item_port_name))
                .cloned()
                .or_else(|| xml_defs.get(&child.item_port_name).cloned())
                .unwrap_or(Value::Null);
            let rules:Vec<_>=definition["Types"].as_array().into_iter().flatten().map(|r|json!({"type":r.get("Type").or_else(||r.get("type")),"sub_types":r.get("SubTypes").or_else(||r.get("sub_types"))})).collect();
            let flags = definition["Flags"].as_str().unwrap_or(&child.port_flags);
            out.push(json!({"name":child.item_port_name,"type":kind,"sub_type":a["SubType"],"version":ctx.build,"equipped_item_uuid":child.record.id.to_string(),"equipped_item_name":item["name"],"editable":!flags.to_ascii_lowercase().contains("uneditable"),"flags":flags,"sizes":{"min":definition["MinSize"],"max":definition["MaxSize"]},"compatible_types":rules,"required_tags":tags(&definition["RequiredTags"]),"port_tags":tags(&definition["PortTags"]),"ports":sub}));
        }
    }
    out
}
const CORE: [&str; 18] = [
    "WeaponGun",
    "WeaponPersonal",
    "Shield",
    "PowerPlant",
    "Cooler",
    "QuantumDrive",
    "JumpDrive",
    "Radar",
    "Relay",
    "Turret",
    "MissileLauncher",
    "MainThruster",
    "ManneuverThruster",
    "ManeuverThruster",
    "Door",
    "EMP",
    "Armor",
    "ShieldController",
];
fn xml_port_defs(n: &Value, out: &mut HashMap<String, Value>) {
    if n["tag"] == "Part" && n["attributes"]["class"] == "ItemPort" {
        if let Some(p) = children(n, "ItemPort").first() {
            let a = &p["attributes"];
            let rules:Vec<_>=children(p,"Types").iter().flat_map(|c|children(c,"Type")).map(|t|json!({"type":t["attributes"]["type"],"sub_types":tags(&t["attributes"]["subtypes"])})).collect();
            if let Some(name) = n["attributes"]["name"].as_str() {
                out.insert(name.to_string(),json!({"MinSize":a["minSize"].as_str().and_then(|s|s.parse::<u32>().ok()),"MaxSize":a["maxSize"].as_str().and_then(|s|s.parse::<u32>().ok()),"Types":rules,"Flags":a["flags"],"RequiredTags":a["requiredItemTags"],"PortTags":a["itemPortTags"]}));
            }
        }
    }
    for c in n["children"].as_array().into_iter().flatten() {
        xml_port_defs(c, out);
    }
}
fn shield(generators: &[Value], face: Value) -> Value {
    let hp: Option<f64> = generators.iter().map(|g| number(g, "/max_health")).sum();
    let response = |field: &str| {
        Value::Object(
            KINDS
                .iter()
                .map(|k| {
                    let values = Value::Object(
                        ["min", "max"]
                            .iter()
                            .map(|bound| {
                                let weighted: Option<f64> = generators
                                    .iter()
                                    .map(|g| {
                                        number(g, &format!("/{field}/{k}/{bound}"))
                                            .zip(number(g, "/max_health"))
                                            .map(|(v, h)| v * h)
                                    })
                                    .sum();
                                (
                                    bound.to_string(),
                                    json!(weighted.zip(hp).map(|(v, h)| if h > 0. {
                                        v / h
                                    } else {
                                        0.
                                    })),
                                )
                            })
                            .collect(),
                    );
                    (k.to_string(), values)
                })
                .collect(),
        )
    };
    json!({"hp":hp,"face_type":face,"generators":generators,"absorption":response("absorption"),"resistance":response("resistance")})
}
pub fn extract(archive: &Path, out: &Path) -> Result<()> {
    fs::create_dir_all(out)?;
    let manifest = crate::inputs::installation_manifest(archive)?;
    let patch = manifest["Data"]["Branch"]
        .as_str()
        .and_then(|s| s.strip_prefix("sc-alpha-"))
        .ok_or("Cannot identify installed patch from build manifest")?;
    if patch.split('.').count() != 3
        || !patch
            .split('.')
            .all(|p| !p.is_empty() && p.bytes().all(|c| c.is_ascii_digit()))
    {
        return Err("Invalid installed patch".into());
    }
    let channel = if manifest["Data"]["Tag"] == "public" {
        "LIVE"
    } else {
        manifest["Data"]["Tag"]
            .as_str()
            .ok_or("Installation channel missing")?
    };
    let build = format!(
        "{patch}-{}.{}",
        channel.to_ascii_uppercase(),
        manifest["Data"]["RequestedP4ChangeNum"].as_str().unwrap()
    );
    eprintln!("Reading local combat catalogue: {build}");
    let p4k = MappedP4k::open(archive)?;
    let bytes = p4k
        .read_file("Data\\Game2.dcb")
        .or_else(|_| p4k.read_file("Data\\Game.dcb"))?;
    let db = Database::from_bytes(&bytes)?;
    let ctx = Context::new(&db, &p4k, build.clone())?;
    let kind = db.compile_rooted::<String>(
        "EntityClassDefinition.Components[SAttachableComponentParams].AttachDef.Type",
    )?;
    let vehicle = db.compile_rooted::<String>(
        "EntityClassDefinition.Components[VehicleComponentParams].vehicleDefinition",
    )?;
    let index = EntityIndex::new(&db);
    let mut items = HashMap::<String, Value>::new();
    let mut ships = vec![];
    let mut weapons = vec![];
    let mut warnings = vec![];
    for r in db.records_of_type(kind.root_struct_id()) {
        if !db.is_main_record(r) {
            continue;
        }
        let k = db
            .query::<String>(&kind, r)?
            .into_iter()
            .next()
            .unwrap_or_default();
        let class = db
            .resolve_string2(r.name_offset)
            .rsplit('.')
            .next()
            .unwrap_or("");
        let allowed_personal = [
            "apar_special_ballistic_01",
            "apar_special_ballistic_02",
            "none_special_ballistic_01",
            "apar_hmg_ballistic_01",
        ]
        .contains(&class);
        if CORE.contains(&k.as_str()) || ["Missile", "Bomb"].contains(&k.as_str()) {
            if k == "WeaponPersonal" && !allowed_personal {
                continue;
            }
            let v = ctx.body(r);
            let item = ctx.item(r, &v, &k);
            if ["WeaponGun", "WeaponPersonal", "EMP", "Missile", "Bomb"].contains(&k.as_str())
                && !class.to_ascii_lowercase().contains("template")
                && !class.starts_with("MASTER_")
                && !(k == "Missile"
                    && (class.to_ascii_lowercase().contains("rpod")
                        || class.starts_with("apar_special_ballistic_02_")))
            {
                weapons.push(item.clone());
            }
            items.insert(r.id.to_string(), item);
        }
        let xml_path = db
            .query::<String>(&vehicle, r)?
            .into_iter()
            .next()
            .filter(|s| !s.is_empty());
        let Some(xml_path) = xml_path else {
            continue;
        };
        let v = ctx.body(r);
        let params = comp(&v, "VehicleComponentParams");
        let full_name = ctx.localized(&params["vehicleName"], class);
        let name = ctx.localized(
            &comp(&v, "SAttachableComponentParams")["AttachDef"]["Localization"]["ShortName"],
            &full_name,
        );
        if name == class || name.starts_with('<') || class.starts_with("MASTER_") {
            continue;
        }
        let path = format!("Data\\{}", xml_path.replace('/', "\\"));
        let xml_bytes = match p4k.read_file(&path) {
            Ok(b) => b,
            Err(e) => {
                warnings.push(format!("{class}: vehicle XML unavailable: {e}"));
                continue;
            }
        };
        let xml = starbreaker_cryxml::from_bytes(&xml_bytes)?;
        let root = xml_value(&xml, xml.root());
        let tree = resolve_loadout_indexed(&index, r);
        let mut gs = vec![];
        let mut armor = Value::Null;
        let mut face = Value::Null;
        let mut xml_defs = HashMap::new();
        xml_port_defs(&root, &mut xml_defs);
        let ps = ports(
            &ctx, &tree.root, &v, &xml_defs, &mut items, &mut gs, &mut armor, &mut face, "",
        );
        let mut critical = vec![];
        let mut detach = vec![];
        let parts = xml_parts(&root, &mut critical, &mut detach);
        let d = &params["maxBoundingBoxSize"];
        let mut ship = ctx.base(r, &v, "Vehicle");
        ship["is_ai_only"] = json!(ai_only_ship(class, &full_name) || ai_only_ship(class, &name));
        ship["is_npc_variant"] = json!(npc_variant(class));
        ship["full_name"] = json!(full_name);
        ship["name"] = json!(name);
        ship["ports"] = json!(ps);
        ship["armor"] = armor;
        ship["shield"] = shield(&gs, face);
        ship["parts"] = json!(parts);
        ship["damage_limits"] = json!({"before_destruction":critical,"before_detach":detach});
        ship["dimension"] = json!({"width":d["x"],"length":d["y"],"height":d["z"]});
        ship["penetration_multiplier"] = json!({"components":params["componentPenetrationDamageMultiplier"],"fuses":params["fusePenetrationDamageMultiplier"]});
        ship["component_damage_modifiers"] = params["vehicleArmourModifiers"].clone();
        ships.push(ship);
        if ships.len() % 25 == 0 {
            eprintln!(
                "Local catalogue: {} vehicles, {} weapon records",
                ships.len(),
                weapons.len()
            );
        }
    }
    if crate::inputs::installation_manifest(archive)? != manifest {
        return Err(
            "Installation manifest changed during catalogue extraction; no data activated".into(),
        );
    }
    if weapons.is_empty() || ships.is_empty() {
        return Err("Local combat catalogue is empty".into());
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)?
        .as_secs();
    let dataset = json!({"build":build,"channel":channel.to_ascii_lowercase(),"refreshed":utc_time(now),"weapons":weapons,"ships":ships});
    let payload = json!({"schema":1,"source_kind":"LOCAL_DATACORE","manifest":manifest,"dataset":dataset,"components":items.into_values().collect::<Vec<_>>(),"warnings":warnings});
    fs::write(out.join("catalogue.json"), serde_json::to_vec(&payload)?)?;
    eprintln!(
        "Local combat catalogue complete: {} weapons, {} vehicles",
        payload["dataset"]["weapons"].as_array().unwrap().len(),
        payload["dataset"]["ships"].as_array().unwrap().len()
    );
    Ok(())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ai_markers_do_not_hide_player_ship_names_or_loadouts() {
        assert!(ai_only_ship("AEGS_Gladius_AI_Pirate", "Gladius"));
        assert!(ai_only_ship("DRAK_Cutlass_NPC", "Cutlass"));
        assert!(ai_only_ship("AEGS_Idris", "Idris-M (AI Only)"));
        assert!(!ai_only_ship("XNAA_SanTokYai", "San’tok.yāi"));
        assert!(!ai_only_ship("RSI_Constellation_Aquila_GS", "Aquila"));
        assert!(!ai_only_ship("AEGS_Gladius_Valiant", "Gladius Valiant"));
        assert!(npc_variant("AEGS_Gladius_Unmanned_Salvage"));
        assert!(npc_variant("AEGS_Idris_M_PU_Invictus"));
        assert!(!npc_variant("DRAK_Caterpillar_Pirate"));
        assert!(!npc_variant("RSI_Constellation_Aquila_GS"));
    }
    #[test]
    fn impact_alpha_combines_one_carriers_direct_and_impact_explosion_only() {
        let d = json!({"DamagePhysical":20.,"DamageEnergy":0.,"DamageDistortion":0.,"DamageThermal":0.,"DamageBiochemical":0.,"DamageStun":0.});
        let e = json!({"DamagePhysical":20000.,"DamageEnergy":21000.,"DamageDistortion":0.,"DamageThermal":0.,"DamageBiochemical":0.,"DamageStun":0.});
        let mut p = json!({"damage":d,"detonationParams":{"explodeOnFinalImpact":true,"explosionParams":{"damage":e}}});
        assert_eq!(total(&impact_damage(&p)), Some(41020.));
        p["detonationParams"]["explodeOnFinalImpact"] = json!(false);
        assert_eq!(total(&impact_damage(&p)), Some(20.));
    }
    #[test]
    fn source_sequence_and_timestamp_are_not_guessed() {
        let s = json!([{"_Type_":"SWeaponActionSequenceParams","sequenceEntries":[{"delay":1.,"unit":"Seconds","repetitions":1},{"delay":300.,"unit":"RPM","repetitions":2}]}]);
        let offsets = sequence_offsets(&s).unwrap();
        assert_eq!(offsets.len(), 3);
        assert!((offsets[2] - 1.4).abs() < 1e-9);
        assert_eq!(utc_time(0), "1970-01-01T00:00:00Z");
        assert!(total(&damage(&Value::Null)).is_none());
    }
}
