//! Deterministic, mutable per-projectile combat. Missing inputs stop the model;
//! estimated game rules are distinct from sourced numbers and user overrides.
use crate::models::*;
use serde_json::{json, Value};
const KINDS: [&str; 6] = [
    "physical",
    "energy",
    "distortion",
    "thermal",
    "biochemical",
    "stun",
];
#[derive(Clone)]
struct Gun {
    group: usize,
    gun: u32,
    cycle: u32,
    pellet: u32,
    pellets: u32,
    next: f64,
    period: f64,
    charge: f64,
    cooldown: f64,
    left: Option<u32>,
    alpha: [f64; 6],
    base: Option<f64>,
    range: f64,
    area_inner: Option<f64>,
    area_outer: Option<f64>,
    emp: bool,
    beam: bool,
    ordnance: bool,
    sequence: Option<Vec<f64>>,
}

#[derive(Debug, PartialEq)]
struct DamageApplication {
    after: Option<f64>,
    applied: Option<f64>,
    overkill: Option<f64>,
    destroyed: bool,
}

/// Apply one projectile to the selected target. The effective value is the
/// damage after every applicable defense stage, never raw weapon alpha.
fn apply_target_damage(current: Option<f64>, effective: Option<f64>) -> DamageApplication {
    let (Some(before), Some(effective)) = (current, effective) else {
        return DamageApplication {
            after: None,
            applied: None,
            overkill: None,
            destroyed: false,
        };
    };
    let effective = effective.max(0.);
    let applied = before.min(effective);
    let after = (before - effective).max(0.);
    DamageApplication {
        after: Some(after),
        applied: Some(applied),
        overkill: Some((effective - before).max(0.)),
        destroyed: before > 0. && after == 0.,
    }
}
pub fn shield_response(v: &Value, p: &str, fraction: f64) -> Option<f64> {
    if let Some(generators) = v.pointer("/shield/generators").and_then(Value::as_array) {
        let path = p.strip_prefix("/shield")?;
        let mut total = 0.;
        let mut weighted = 0.;
        for generator in generators {
            let hp = number(generator, "/max_health")?;
            let low = number(generator, &format!("{path}/min"))?;
            let high = number(generator, &format!("{path}/max"))?;
            total += hp;
            weighted += hp * (low + (high - low) * fraction.clamp(0., 1.));
        }
        return (total > 0.).then_some(weighted / total);
    }
    let low = number(v, &format!("{p}/minimum"))?;
    let high = number(v, &format!("{p}/maximum"))?;
    Some((low + (high - low) * fraction.clamp(0., 1.)).clamp(0., 1.))
}
fn unknown(reason: &str) -> Value {
    json!({"status":"DATA INCOMPLETE","reason":reason,"shots":[],"projectiles":0})
}
pub fn simulate(data: &Dataset, s: &Scenario) -> Value {
    if !data.build.starts_with("4.10.") {
        return unknown("No ruleset for this build");
    }
    let Some(ship) = data.ships.iter().find(|x| x["uuid"] == s.ship_id) else {
        return unknown("Ship missing");
    };
    let config = &s.simulation;
    let target_classification = config["target_classification"]
        .as_str()
        .unwrap_or("INTERNAL_COMPONENT");
    let exterior_target = target_classification == "EXTERIOR_COMPONENT" && config["geometric_miss"]!=true && config["direct_exterior_hit"]!=false;
    let horizon = number(config, "/seconds").unwrap_or(60.).clamp(0.01, 600.);
    let total_shield_max =
        number(ship, "/shield/hp").or(if s.shield == 0. { Some(0.) } else { None });
    let armor_max = number(ship, "/armor/health").or(if s.armor == 0. { Some(0.) } else { None });
    let (Some(total_shield_max), Some(armor_max)) = (total_shield_max, armor_max) else {
        return unknown("Shield or armor pool missing");
    };
    let faces = crate::shield_faces::Layout::new(ship, s);
    let face_share = faces.share();
    let face_fraction = faces.fraction();
    let shield_max = total_shield_max * face_share;
    let shield_regeneration = config["shield_regeneration"]
        .as_bool()
        .unwrap_or(s.shield > 0.);
    let mut shield = shield_max * face_fraction;
    let generators = ship.pointer("/shield/generators").and_then(Value::as_array);
    let mut system = generators.map(|gs| crate::shield_system::System::new(ship, s, &faces, gs));
    if let Some(sys) = &mut system {
        sys.sync(0., false, None);
        shield = sys.pools[faces.index].iter().sum();
    }
    let initial_shield = shield;
    let initial_total = system
        .as_ref()
        .map(|sys| sys.pools.iter().flatten().sum::<f64>())
        .unwrap_or(faces.initial_total());
    let mut previous_time: f64 = 0.;
    let mut distortion = crate::distortion::State::new(&config["component_distortion"]);
    let mut armor = armor_max * s.armor;
    let component_max = number(config, "/component_hp").filter(|x| *x > 0.);
    let disable_at = number(config, "/disable_at_hp")
        .filter(|x| *x >= 0. && component_max.is_some_and(|hp| *x < hp));
    let mut component = component_max;
    // A whole-ship sum is not the HP of the section being hit. Require explicit section HP.
    let structural_target = target_classification == "STRUCTURAL_PART";
    let mut structural_parts = crate::structure::parts(ship, &data.build, &data.refreshed);
    let impact_id = config["impact_part"].as_str().or_else(|| {
        if structural_target && s.path.is_some() {
            s.component_id.as_deref()
        } else {
            None
        }
    });
    let impact_index = structural_parts
        .iter()
        .position(|p| p["id"].as_str() == impact_id);
    let structural_target_id = if structural_target { s.component_id.as_deref().filter(|id| id.starts_with("structure:")).or(impact_id) } else { impact_id };
    let hull_max = impact_index
        .and_then(|i| structural_parts[i]["max_hp"].as_f64())
        .or_else(|| number(config, "/hull_hp").filter(|x| *x > 0.));
    let mut part_destroyed_projectiles = None;
    let mut part_destroyed_time = None;
    let mut softkill_projectiles = None;
    let mut softkill_time = None;
    if let Some(index) = impact_index {
        if config["impact_geometry"]["confidence"] == "DERIVED"
            && config["impact_geometry"]["mesh_id"].is_string()
            && config["impact_geometry"]["triangle_id"].is_number()
        {
            structural_parts[index]["geometry_confidence"] = json!("DERIVED");
            structural_parts[index]["mesh_reference"] = config["impact_geometry"].clone();
        }
    }
    let mut hull = hull_max;
    let component_multiplier = number(ship, "/penetration_multiplier/components");
    let mut resistance = [0.; 6];
    let mut absorption = [0.; 6];
    let mut threshold = [0.; 6];
    let mut armor_mult = [0.; 6];
    let mut hull_mult = [None; 6];
    let mut guns = vec![];
    for (gi, g) in s.groups.iter().enumerate() {
        let Some(w) = data.weapons.iter().find(|w| w["uuid"] == g.weapon_id) else {
            return unknown("Weapon missing");
        };
        let Ok((active_weapon, charge, charge_period)) = crate::weapons::charged(w, &g.mode) else {
            return unknown("Unsupported charge state or missing charge data");
        };
        let w = &active_weapon;
        let Some(rpm) = number(w, "/vehicle_weapon/rpm").filter(|r| *r > 0.) else {
            return unknown("RPM missing");
        };
        let Some(range) = number(w, "/vehicle_weapon/range").or_else(|| w["ordnance"].is_object().then_some(f64::MAX)) else {
            return unknown("Range missing");
        };
        let mut alpha = [0.; 6];
        for (i, k) in KINDS.iter().enumerate() {
            let Some(a) = number(w, &format!("/vehicle_weapon/damage/alpha/{k}")) else {
                return unknown("Projectile damage missing");
            };
            alpha[i] = a;
            if a == 0. {
                continue;
            }
            if shield > 0. {
                let (Some(r), Some(ab)) = (
                    shield_response(ship, &format!("/shield/resistance/{k}"), face_fraction),
                    shield_response(ship, &format!("/shield/absorption/{k}"), face_fraction),
                ) else {
                    return unknown("Shield channel response missing");
                };
                resistance[i] = r;
                absorption[i] = ab;
            }
            hull_mult[i] = number(ship, &format!("/armor/damage_multiplier/{k}"));
            if armor > 0. && *k != "distortion" {
                let (Some(t), Some(m)) = (
                    number(ship, &format!("/armor/deflection/{k}")),
                    number(ship, &format!("/armor/resistance_multiplier/{k}")),
                ) else {
                    return unknown("Armor channel response missing");
                };
                threshold[i] = t;
                armor_mult[i] = m;
            } else {
                armor_mult[i] = 1.;
            }
        }
        let left = g.ammo_limit.or_else(|| {
            number(w, "/vehicle_weapon/capacity")
                .filter(|x| *x > 0.)
                .map(|x| x as u32)
        });
        let left = if w["type"] == "WeaponPersonal" && !w["ordnance"].is_object() {
            left.map(|n| n.min(number(w, "/personal_weapon/capacity").unwrap_or(0.) as u32))
        } else {
            left
        };
        let base = number(w, "/ammunition/penetration/base_distance")
            .or_else(|| number(w, "/vehicle_weapon/ammunition/penetration/base_distance"));
        for gun in 0..g.quantity {
            guns.push(Gun {
                group: gi,
                gun,
                cycle: 0,
                pellet: 0,
                pellets: crate::weapons::pellets(w),
                next: if crate::weapons::is_beam(w) {charge.min(horizon)}else {charge},
                charge,
                cooldown: number(w, "/emp/cooldown_duration")
                    .map(|v| v + number(w, "/emp/unleash_duration").unwrap_or(0.))
                    .or_else(|| number(w, "/personal_weapon/charge/cooldown_time"))
                    .unwrap_or(0.),
                period: if charge_period > 0. {
                    charge_period
                } else {
                    60. / rpm
                },
                left,
                alpha,
                base,
                range,
                emp: w["type"] == "EMP",
                beam: crate::weapons::is_beam(w),
                ordnance: w["ordnance"].is_object(),
                sequence: w["ordnance"]["projectile_offsets"].as_array().map(|a| a.iter().filter_map(Value::as_f64).collect()),
                area_inner: number(w, "/emp/min_emp_radius")
                    .or_else(|| number(w, "/ammunition/explosion_radius/min"))
                    .or_else(|| number(w, "/vehicle_weapon/ammunition/explosion_radius/min")),
                area_outer: number(w, "/emp/emp_radius")
                    .or_else(|| number(w, "/ammunition/explosion_radius/max"))
                    .or_else(|| number(w, "/vehicle_weapon/ammunition/explosion_radius/max")),
            });
        }
    }
    let mut shots = vec![];
    let mut shield_down = None;
    let mut armor_down = None;
    let mut disabled = None;
    let mut destroyed = None;
    let mut disabled_projectiles = None;
    let mut disabled_cycles = None;
    let mut destroyed_projectiles = None;
    let mut destroyed_cycles = None;
    let mut first_reach_projectile = None;
    let mut first_reach_time = None;
    let mut cycles = 0;
    let mut previous = String::new();
    let mut reason = "Time horizon";
    loop {
        let next = guns
            .iter()
            .enumerate()
            .filter(|(_, g)| g.left != Some(0))
            .min_by(|(ia, a), (ib, b)| a.next.total_cmp(&b.next).then(ia.cmp(ib)))
            .map(|(i, _)| i);
        let Some(i) = next else {
            reason = "Ammunition exhausted";
            break;
        };
        if guns[i].next > horizon {
            break;
        }
        if shots.len() >= 20000 {
            reason = "20,000 projectile safety limit";
            break;
        }
        let gun = &mut guns[i];
        let time = gun.next;
        let integration_seconds = if gun.beam {
            let elapsed=(time - gun.cycle as f64 * gun.period).clamp(0.,gun.period);
            if (elapsed-gun.period).abs()<1e-9 {gun.period}else {elapsed}
        } else { gun.period };
        let raw_scale = if gun.beam { integration_seconds/gun.period } else { 1. };
        distortion.advance(time);
        if let (Some(sys), Some(gs)) = (&mut system, generators) {
            let offline = component == Some(0.)
                || component.zip(disable_at).is_some_and(|(hp, t)| hp <= t)
                || distortion.shutdown;
            let recovered = distortion
                .events
                .iter()
                .rev()
                .find(|e| e["event"] == "RECOVERED")
                .and_then(|e| e["time"].as_f64());
            sys.sync(time, offline, recovered);
            sys.regenerate(gs, &faces, previous_time, time, shield_regeneration);
            shield = sys.pools[faces.index].iter().sum();
        }
        previous_time = time;
        let sb = shield;
        let ab = armor;
        let cb = component;
        let hb = hull;
        let selected_structure_before = structural_parts.iter().find(|p|p["id"].as_str()==structural_target_id).and_then(|p|p["current_hp"].as_f64());
        let shield_fraction = if shield_max > 0. { sb / shield_max } else { 0. };
        let fraction = if armor_max > 0. {
            armor / armor_max
        } else {
            0.
        };
        let pen = if gun.ordnance { Some(0.) } else { gun.base.map(|b| b * (1. - fraction)) };
        let reach = if config["geometric_miss"] == true || config["path_obstructed"] == true {
            Some(false)
        } else if exterior_target {
            // Geometry supplies Some(path) only for a visible direct route.
            // Exterior targets bypass hull penetration, but never occlusion.
            s.path.map(|_| true)
        } else if gun.ordnance {
            Some(false) // Blast radius never grants penetration through hull.
        } else if fraction >= 1. {
            Some(false)
        } else {
            pen.zip(s.path).map(|(p, d)| p > 0. && p >= d)
        };
        let area_distance = if gun.emp {
            if config.get("emp_component_distance").is_some() {
                number(config, "/emp_component_distance")
            } else {
                s.path.map(|p| s.distance + p)
            }
        } else {
            if config.get("distortion_surface_distance").is_some() {
                number(config, "/distortion_surface_distance")
            } else {
                s.path
            }
        };
        let area_factor =
            crate::distortion::area_factor(area_distance, gun.area_inner, gun.area_outer);
        let ordnance_factor = if gun.ordnance { area_distance.and_then(|distance|crate::blast::falloff(distance,gun.area_inner,gun.area_outer)) } else {None};
        let reach = if gun.ordnance && exterior_target && reach == Some(true) { ordnance_factor.map(|f| f > 0.) } else { reach };
        if reach==Some(true) && first_reach_projectile.is_none() {first_reach_projectile=Some(shots.len()+1);first_reach_time=Some(time);}
        let mut distortion_hit = 0.;
        let mut damage_armor = 0.;
        let mut damage_component = 0.;
        let mut damage_hull = Some(0.);
        let mut armor_input = 0.;
        let mut shield_resisted = 0.;
        let mut pass = false;
        let mut maximum_threshold: f64 = 0.;
        let mut channels = vec![];
        for (k, kind) in KINDS.iter().enumerate() {
            let raw = gun.alpha[k]*raw_scale;
            if raw == 0. {
                continue;
            }
            let raw = if s.distance <= gun.range { raw } else { 0. };
            let emp_surface = if gun.emp {
                crate::distortion::area_factor(Some(s.distance), gun.area_inner, gun.area_outer)
                    .unwrap_or(0.)
            } else {
                1.
            };
            let raw = raw * emp_surface;
            // Channels share the shield pool; fixed channel order makes depletion deterministic.
            resistance[k] =
                shield_response(ship, &format!("/shield/resistance/{kind}"), shield_fraction)
                    .unwrap_or(0.);
            absorption[k] =
                shield_response(ship, &format!("/shield/absorption/{kind}"), shield_fraction)
                    .unwrap_or(0.);
            let mut delivered = if shield > 0. {
                raw * (1. - resistance[k])
            } else {
                raw
            };
            let mut absorb = if shield > 0. {
                (delivered * absorption[k]).min(shield)
            } else {
                0.
            };
            if let (Some(gs), Some(sys)) = (generators.filter(|_| shield_max > 0.), &mut system) {
                // Shared face, apportioned by installed capacity. Each generator keeps its
                // own HP, response curve, regeneration rate and damage/downed delay.
                delivered = 0.;
                absorb = 0.;
                let capacity = sys.capacity(gs, face_share);
                if capacity == 0. {
                    delivered = raw;
                }
                for (index, g) in gs.iter().enumerate() {
                    if !sys.enabled[index] {
                        continue;
                    }
                    let max = number(g, "/max_health").unwrap_or(0.) * face_share;
                    let part = if capacity > 0. {
                        raw * max / capacity
                    } else {
                        0.
                    };
                    let fraction = if max > 0. {
                        sys.pools[faces.index][index] / max
                    } else {
                        0.
                    };
                    let response = |key: &str| {
                        let low = number(g, &format!("/{key}/{kind}/min"))?;
                        let high = number(g, &format!("/{key}/{kind}/max"))?;
                        Some(low + (high - low) * fraction)
                    };
                    let (Some(r), Some(a)) = (response("resistance"), response("absorption"))
                    else {
                        return unknown("Installed shield response unavailable");
                    };
                    let remaining = if sys.pools[faces.index][index] > 0. {
                        part * (1. - r)
                    } else {
                        part
                    };
                    let blocked = if sys.pools[faces.index][index] > 0. {
                        (remaining * a).min(sys.pools[faces.index][index])
                    } else {
                        0.
                    };
                    if part > 0. {
                        sys.last_hit[faces.index][index] = time;
                    }
                    sys.pools[faces.index][index] =
                        (sys.pools[faces.index][index] - blocked).max(0.);
                    delivered += remaining;
                    absorb += blocked;
                }
                shield = sys.pools[faces.index].iter().sum();
            } else {
                shield = (shield - absorb).max(0.);
            }
            let leak = delivered - absorb;
            armor_input += leak;
            shield_resisted += raw - delivered;
            let required = if exterior_target || *kind == "distortion" || gun.beam {
                0.
            } else {
                threshold[k] * fraction
            };
            maximum_threshold = maximum_threshold.max(required);
            let gate = exterior_target || *kind == "distortion" || gun.beam || leak > required;
            pass |= gate;
            let hit = if exterior_target || *kind == "distortion" {
                0.
            } else if gate {
                leak * armor_mult[k]
            } else {
                0.
            };
            damage_armor += hit;
            // Armor wear and damage transmitted to hull are distinct branches of the same leaked shot.
            // Health interpolation is an explicit estimate; all branches use pre-shot armor state.
            let transmitted = if *kind == "distortion" || exterior_target {
                Some(0.)
            } else if !gate {
                Some(0.)
            } else {
                hull_mult[k].map(|m| leak * crate::combat::armor_transmission(m, fraction))
            };
            damage_hull = damage_hull.zip(transmitted).map(|(a, b)| a + b);
            if reach == Some(true) {
                let effective = if exterior_target {
                    leak
                } else {
                    transmitted.unwrap_or(0.) * component_multiplier.unwrap_or(0.)
                };
                let multiplier = number(config, &format!("/component_resistance/{kind}"))
                    .unwrap_or(1.)
                    .max(0.);
                // Distortion is electrical damage, not durability HP loss.
                if *kind != "distortion" {
                    damage_component += effective * multiplier * if gun.ordnance { ordnance_factor.unwrap_or(0.) } else { 1. };
                }
            }
            if *kind == "distortion" && !structural_target && shield <= 0. {
                distortion_hit =
                    leak * if gun.emp && emp_surface > 0. {
                        area_factor.unwrap_or(0.) / emp_surface
                    } else {
                        area_factor.unwrap_or(0.)
                    } * number(config, "/component_resistance/distortion")
                        .unwrap_or(1.)
                        .max(0.);
                distortion.hit(distortion_hit, time);
                if distortion_hit > 0. && first_reach_projectile.is_none() {
                    first_reach_projectile = Some(shots.len() + 1);
                    first_reach_time = Some(time);
                }
            }
            channels.push(json!({"type":kind,"raw":raw,"resistance":resistance[k],"absorption":absorption[k],"resisted":raw-delivered,"absorbed":absorb,"leak":leak,"threshold":required,"pass":gate,"armor_multiplier":armor_mult[k],"armor_damage":hit,"hull_multiplier":hull_mult[k],"hull_damage":transmitted}));
        }
        armor = (armor - damage_armor).max(0.);
        hull = hull.zip(damage_hull).map(|(hp, d)| (hp - d).max(0.));
        let primary_destroy_now = impact_index.is_some()
            && part_destroyed_projectiles.is_none()
            && hb.is_some_and(|hp| hp > 0.)
            && hull == Some(0.);
        if let Some(index) = impact_index {
            structural_parts[index]["current_hp"] = json!(hull);
            if primary_destroy_now {
                if !structural_target || structural_target_id == impact_id {part_destroyed_projectiles = Some(shots.len() + 1);part_destroyed_time = Some(time);}
                structural_parts[index]["damage_state"] =
                    json!(if structural_parts[index]["class"] == "DETACHABLE" {
                        "DETACHED"
                    } else {
                        "DESTROYED"
                    });
            }
        }
        let mut hull_impacts = vec![];
        if gun.ordnance {
            if let Some(index) = impact_index {
                if let (Some(before),Some(damage))=(hb,damage_hull) {hull_impacts.push(crate::blast::record(&structural_parts[index],before,damage,0.,1.));}
            }
            hull_impacts.extend(crate::blast::secondary(&mut structural_parts,&config["blast_hull_parts"],impact_id,ship,&channels,fraction,gun.area_inner,gun.area_outer));
        }
        let selected_structure_after = structural_parts.iter().find(|p|p["id"].as_str()==structural_target_id).and_then(|p|p["current_hp"].as_f64());
        let selected_destroy_now = structural_target && selected_structure_before.is_some_and(|hp|hp>0.) && selected_structure_after==Some(0.);
        if selected_destroy_now && part_destroyed_projectiles.is_none() {part_destroyed_projectiles=Some(shots.len()+1);part_destroyed_time=Some(time);}
        let part_destroy_now = if structural_target {selected_destroy_now} else {primary_destroy_now};
        let selected_structural_damage = hull_impacts.iter().find(|part|part["id"].as_str()==structural_target_id).and_then(|part|part["damage"].as_f64()).or(if structural_target_id==impact_id {damage_hull} else {Some(0.)});
        let critical_destroy_now = hull_impacts.iter().any(|part|part["class"]=="CRITICAL" && part["destroyed"]==true) || primary_destroy_now
            && impact_index.is_some_and(|i| structural_parts[i]["class"] == "CRITICAL");
        if critical_destroy_now {
            softkill_projectiles = Some(shots.len() + 1);
            softkill_time = Some(time);
        }
        if gun.alpha.iter().enumerate().any(|(k, d)| k != 2 && *d > 0.)
            && (reach.is_none()
                || (!exterior_target
                    && reach == Some(true)
                    && (component_multiplier.is_none() || damage_hull.is_none())))
        {
            component = None;
        }
        let target_damage = apply_target_damage(component, Some(damage_component));
        let actual_component = target_damage.applied;
        component = target_damage.after;
        let shield_absorbed = (sb - shield).max(0.);
        let mut shield_collapsed = 0.;
        if let Some(sys) = &mut system {
            let before = shield;
            sys.sync(
                time,
                component == Some(0.)
                    || component.zip(disable_at).is_some_and(|(hp, t)| hp <= t)
                    || distortion.shutdown,
                None,
            );
            shield = sys.pools[faces.index].iter().sum();
            shield_collapsed = (before - shield).max(0.);
        }
        if sb > 0. && shield == 0. {
            shield_down = Some(time)
        }
        if ab > 0. && armor == 0. {
            armor_down = Some(time)
        }
        let disable_now = disabled.is_none()
            && (component.zip(disable_at).is_some_and(|(hp, t)| hp <= t)
                || number(config, "/component_distortion/max")
                    .is_some_and(|max| max > 0. && distortion.charge >= max));
        if disable_now {
            disabled_projectiles = Some(shots.len() + 1);
            disabled_cycles = Some(gun.cycle as usize + 1);
            disabled = Some(time)
        }
        let destroy_now = destroyed.is_none() && target_damage.destroyed;
        if destroy_now {
            destroyed_projectiles = Some(shots.len() + 1);
            // gun.cycle is zero-based and shared synchronized guns retain the
            // same cycle. A gun later in the volley cannot inflate this value.
            destroyed_cycles = Some(gun.cycle as usize + 1);
            destroyed = Some(time)
        }
        if gun.gun == 0 && gun.pellet == 0 { cycles += 1; }
        let phase = format!(
            "{}:{}:{}:{}",
            shield > 0.,
            armor > 0.,
            pass,
            reach.unwrap_or(false)
        );
        let transition = shots.is_empty()
            || phase != previous
            || (sb > 0. && shield == 0.)
            || (ab > 0. && armor == 0.)
            || disable_now
            || destroy_now
            || part_destroy_now;
        previous = phase;
        let volley=gun.cycle+1;
        let pellet=gun.pellet+1;
        if let Some(left) = gun.left.as_mut() {
            *left -= 1;
        }
        shots.push(json!({"event_kind":if gun.beam {"BEAM"}else if gun.ordnance {"ORDNANCE"}else {"PROJECTILE"},"explosion_inner_radius":if gun.ordnance {gun.area_inner}else{None},"explosion_outer_radius":if gun.ordnance {gun.area_outer}else{None},"total_hull_damage":if gun.ordnance && !hull_impacts.is_empty(){Some(hull_impacts.iter().filter_map(|part|part["damage"].as_f64()).sum::<f64>())}else{damage_hull},"total_hull_applied":if gun.ordnance && !hull_impacts.is_empty(){Some(hull_impacts.iter().filter_map(|part|part["applied"].as_f64()).sum::<f64>())}else{hb.zip(hull).map(|(before,after)|before-after)},"hull_impacts":hull_impacts,"ordnance_area_factor":ordnance_factor,"blast_blocked_by_hull":gun.ordnance && !exterior_target && !structural_target,"integration_seconds":if gun.beam {Some(integration_seconds)}else {None},"shield_face":faces.names[faces.index],"shield_faces":system.as_ref().zip(generators).map(|(sys,gs)|sys.snapshot(gs,&faces)).unwrap_or_else(||faces.snapshot(ship,shield,time,shield_regeneration)),"shield_total_after":system.as_ref().zip(generators).map(|(sys,gs)|sys.snapshot(gs,&faces)).unwrap_or_else(||faces.snapshot(ship,shield,time,shield_regeneration)).as_array().map(|fs|fs.iter().filter_map(|f|f["current_hp"].as_f64()).sum::<f64>()),"impact_part":impact_id,"structural_hp_before":if impact_index.is_some(){hb}else{None},"structural_damage":if impact_index.is_some(){damage_hull}else{None},"structural_hp_after":if impact_index.is_some(){hull}else{None},"part_destroyed":part_destroy_now,"critical_part_destroyed":critical_destroy_now,"vehicle_softkill_triggered":critical_destroy_now,"charge_start":time-gun.charge,"charge_duration":gun.charge,"cooldown_complete":time+gun.cooldown,"firing_state":s.groups[gun.group].mode,"shot":shots.len()+1,"group":gun.group+1,"gun":gun.gun+1,"volley":volley,"pellet":pellet,"pellets_per_discharge":gun.pellets,"time":time,"raw":gun.alpha.iter().sum::<f64>()*raw_scale,"shield_fraction":shield_fraction,"shield_resisted":shield_resisted,"armor_input":armor_input,"armor_fraction":fraction,"hull_before":hb,"hull_damage":damage_hull,"hull_after":hull,"shield_before":sb,"shield_damage":shield_absorbed,"shield_collapsed_hp":shield_collapsed,"shield_powered":system.as_ref().map(|sys|sys.powered),"shield_generators":system.as_ref().map(|sys|sys.generators()),"shield_after":shield,"armor_before":ab,"armor_damage":ab-armor,"armor_after":armor,"threshold":maximum_threshold,"pass":pass,"base_penetration":gun.base,"penetration":pen,"reach":reach,"target_classification":target_classification,"component_before":cb,"in_range":s.distance <= gun.range,"weapon_range":gun.range,"impact_alpha":if s.distance <= gun.range {gun.alpha.iter().sum::<f64>()*raw_scale} else {0.},"selected_structural_part":if structural_target {structural_target_id}else{None},"selected_structural_hp_before":selected_structure_before,"selected_structural_hp_after":selected_structure_after,"selected_target_damage":if structural_target {selected_structural_damage} else {Some(damage_component)},"selected_target_overkill":if structural_target {selected_structural_damage.zip(selected_structure_before).map(|(d,hp)|(d-hp).max(0.))} else {target_damage.overkill},"selected_target_applied":if structural_target {selected_structure_before.zip(selected_structure_after).map(|(a,b)|a-b)} else {actual_component},"effective_target_damage":if structural_target {selected_structural_damage} else {Some(damage_component)},"component_damage":actual_component,"overkill_damage":target_damage.overkill,"component_after":component,"distortion_charge":distortion.charge,"distortion_damage":distortion_hit,"distortion_reach":area_factor.map(|f|f>0.),"distortion_data_complete":area_factor.is_some() && number(config,"/component_distortion/max").is_some(),"distortion_area_distance":area_distance,"distortion_area_factor":area_factor,"distortion_inner_radius":gun.area_inner,"distortion_outer_radius":gun.area_outer,"distortion_shutdown":distortion.shutdown,"distortion_state":if distortion.shutdown {"DISTORTION SHUTDOWN"} else if distortion.charge>0. {"DISTORTED"} else {"ACTIVE"},"distortion_threshold":config["component_distortion"]["max"],"target_destroyed":destroy_now,"target_state":if (structural_target && part_destroyed_projectiles.is_some()) || (!structural_target && destroyed.is_some()) {"DESTROYED"}else if distortion.shutdown {"DISTORTION SHUTDOWN"} else if distortion.charge>0. {"DISTORTED"} else {"ACTIVE"},"component_potential_damage":if reach==Some(false){Some(0.)}else if reach==Some(true)&&(exterior_target||(component_multiplier.is_some()&&damage_hull.is_some())){Some(damage_component)}else{None},"ammo_remaining":gun.left,"heat":null,"capacitor":null,"transition":transition,"channels":channels}));
        if gun.pellet+1 < gun.pellets { gun.pellet+=1; } else { gun.pellet=0; gun.cycle+=1; gun.next = gun.sequence.as_ref().map(|s| s.get(gun.cycle as usize).copied().unwrap_or(f64::MAX)).unwrap_or(gun.charge + gun.cycle as f64 * gun.period); }
        if gun.beam { gun.next = if time>=horizon { f64::MAX } else {gun.next.min(horizon)}; }
        if (destroy_now && impact_index.is_none())
            || (structural_target && part_destroy_now)
            || critical_destroy_now
            || (destroyed.is_some() && part_destroyed_projectiles.is_some())
        {
            reason = if critical_destroy_now {
                if !gun.beam && softkill_projectiles == Some(1) {
                    "ONE-SHOT STRUCTURAL SOFT KILL"
                } else {
                    "STRUCTURAL SOFT KILL"
                }
            } else if structural_target && part_destroy_now {
                "STRUCTURAL PART DESTROYED"
            } else if !gun.beam && destroyed_projectiles == Some(1) {
                "ONE-SHOT DESTRUCTION"
            } else {
                "Component destroyed"
            };
            break;
        }
    }
    let has_beam = guns.iter().any(|g|g.beam);
    let end_time = horizon.max(previous_time);
    distortion.advance(end_time);
    if let (Some(sys), Some(gs)) = (&mut system, generators) {
        let recovered = distortion
            .events
            .iter()
            .rev()
            .find(|e| e["event"] == "RECOVERED")
            .and_then(|e| e["time"].as_f64());
        sys.sync(
            end_time,
            component == Some(0.)
                || component.zip(disable_at).is_some_and(|(hp, t)| hp <= t)
                || distortion.shutdown,
            recovered,
        );
        sys.regenerate(gs, &faces, previous_time, end_time, shield_regeneration);
        shield = sys.pools[faces.index].iter().sum();
    }
    json!({"continuous_beam":has_beam,"integration_step":if has_beam {Some(crate::weapons::BEAM_STEP)}else {None},"shield_generators":system.as_ref().map(|sys|sys.generators()),"shield_powered":system.as_ref().map(|sys|sys.powered),"shield_events":system.as_ref().map(|sys|&sys.events),"shield_operational_max":system.as_ref().zip(generators).map(|(sys,gs)|sys.capacity(gs,1.)),"shield_layout":if faces.names.len()==4{"QUADRANT"}else{"BUBBLE"},"shield_face":faces.names[faces.index],"shield_face_selection":if faces.automatic{"BEARING-DERIVED · ESTIMATED SECTOR"}else{"EXPLICIT LAB FACE"},"shield_face_max":shield_max,"shield_total_max":total_shield_max,"shield_total_initial":initial_total,"shield_faces":system.as_ref().zip(generators).map(|(sys,gs)|sys.snapshot(gs,&faces)).unwrap_or_else(||faces.snapshot(ship,shield,previous_time,shield_regeneration)),"shield_regeneration_enabled":shield_regeneration,"distortion_events":distortion.events,"distortion_recovery_ratio":config["component_distortion"]["recovery_ratio"],"distortion_charge":distortion.charge,"distortion_shutdown":distortion.shutdown,"distortion_threshold":config["component_distortion"]["max"],"distortion_decay_rate":config["component_distortion"]["decay_rate"],"distortion_decay_delay":config["component_distortion"]["decay_delay"],"distortion_shutdown_time":config["component_distortion"]["shutdown_time"],"simulation_horizon":horizon,"structural_parts":structural_parts,"impact_part":impact_id,"structural_geometry_status":if impact_index.is_some(){"MAPPED OR EXPLICIT LAB TARGET"}else{"STRUCTURAL PART GEOMETRY UNAVAILABLE"},"shots_to_destroy_part":if has_beam {None}else {part_destroyed_projectiles},"time_to_destroy_part":part_destroyed_time,"shots_to_structural_softkill":if has_beam {None}else {softkill_projectiles},"time_to_structural_softkill":softkill_time,"vehicle_result":crate::structure::VehicleKillRuleset::result(&data.build,softkill_projectiles.is_some()),"status":"ESTIMATED","reason":reason,"target_classification":target_classification,"target_state":if (structural_target && part_destroyed_projectiles.is_some()) || (!structural_target && destroyed.is_some()) {"DESTROYED"}else if distortion.shutdown {"DISTORTION SHUTDOWN"} else if distortion.charge>0. {"DISTORTED"} else {"ACTIVE"},"projectiles":shots.len(),"trigger_cycles":cycles,"shots_required":if has_beam {None}else {destroyed_projectiles},"projectiles_to_destroy":if has_beam {None}else {destroyed_projectiles},"volleys_required":if has_beam {None}else {destroyed_cycles},"volleys_to_destroy":if has_beam {None}else {destroyed_cycles},"time_to_destroy":destroyed,"one_shot_destruction":!has_beam && destroyed_projectiles==Some(1),"first_reach_projectile":first_reach_projectile,"first_reach_time":first_reach_time,"penetration_path":s.path,"elapsed":shots.last().and_then(|x|x["time"].as_f64()).unwrap_or(0.),"shield_initial":initial_shield,"armor_initial":armor_max*s.armor,"component_initial":component_max,"hull_initial":hull_max,"shield_down":shield_down,"armor_down":armor_down,"disabled":disabled,"destroyed":destroyed,"disabled_projectiles":if has_beam {None}else {disabled_projectiles},"disabled_cycles":if has_beam {None}else {disabled_cycles},"destroyed_projectiles":if has_beam {None}else {destroyed_projectiles},"destroyed_cycles":if has_beam {None}else {destroyed_cycles},"component_hp_source":config["hp_source"].as_str().unwrap_or(if component_max.is_some(){"User supplied scenario HP"}else{"Unknown"}),"shots":shots,"assumptions":["Charged weapons begin at their sourced charge duration and repeat after charge plus cooldown, bounded by nominal RPM. Full alpha is already charge-modified. Independent nominal RPM for ordinary weapons; tie order: group, gun. Channel order: physical, energy, distortion, thermal, biochemical, stun.","Shots required stops at the first projectile that reduces target HP to zero. Synchronized guns later in that volley never inflate the required count.","Shield damage and regeneration apply to the selected face. Quadrants default to four equal capacity shares; custom allocations are normalized to conserve total capacity. Other faces cannot protect a depleted face. Bearing-derived face sectors use ship-local X/Z; vertical shots fall back to impact position. Sector boundaries and proportional regeneration sharing are estimates.","Estimated shield min/max interpolation by pre-shot shield HP fraction, with residual spillover; individual generator response comes from the active target loadout with capacity-proportional sharing (estimated). Armor threshold uses a strict greater-than gate; penetration reaches a component when adjusted depth equals or exceeds the measured hull-entry path.","Armor wear uses resistance_multiplier; transmitted hull damage uses 1 - (1 - damage_multiplier) times remaining armor fraction. This field mapping and linear attenuation are estimates, not verified runtime equations. Full armor retains sourced hull bleed-through once the deflection gate passes; depleted armor no longer mitigates. Internal ballistic component reach still requires armor-adjusted penetration depth. Ballistic hull damage affects the entry part. Ordnance also affects individually mapped, exposed hull parts within the blast radius, with per-part falloff applied before the armor gate. Component damage remains independent. Unmapped impacts never default to Body. Legacy section HP remains a scenario override. Critical-zero observations invoke the separate versioned, estimated intended soft-death ruleset.","Active loadout generators regenerate using sourced rate and damage/downed delays when enabled. A 0% initial shield setting keeps shields off unless regeneration is explicitly enabled. Face sharing is estimated. No spread, projectile-flight damage falloff, travel delay, heat or capacitor rules; distortion area falloff is applied separately. Burst/sustained mode does not fabricate event timing; ordinary events use nominal RPM; charged events include charge and cooldown. Scourge area damage is folded into its sourced effective alpha; area splash onto other parts is not simulated.","Distortion is recoverable electrical load. Shields block it while active; shield-break residual can reach the component within the sourced explosion radius. Hull and armor neither stop it nor lose HP. Source inner/outer radii use estimated linear falloff. EMP spheres are centered on the attacker; normal distortion spheres on hull impact. Shutdown uses source maximum, decay delay/rate, minimum shutdown time and recovery ratio; missing recovery inputs do not invent recovery. Only the selected component receives incoming component damage. A destroyed/disabled shield generator loses its contribution on all faces; the last active power plant going offline removes all shields. Distortion recovery permits sourced downed-delay regeneration from zero. Other component states default to active unless explicitly supplied; secondary area damage and power consumption allocation are not modeled.","Ordnance blast radius does not penetrate hull: internal components remain protected, including after local structural HP reaches zero. Only visible exterior targets can receive blast damage with sourced radius falloff. Distortion keeps its independent shield-gated hull/armor bypass.","Component damage is conditional on path reach; supplied HP/disable threshold are explicit scenario assumptions, not verified game values."]})
}
