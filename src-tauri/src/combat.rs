//! Deliberately separates sourced values, arithmetic and unverified runtime mechanics.
//! See docs/COMBAT.md for equations, assumptions, evidence and limitations.
use crate::models::*;
pub trait CombatRuleset {
    fn calculate(&self, data: &Dataset, s: &Scenario) -> Result<Calculation>;
}
pub struct Ruleset410;
pub fn weapon_output(alpha: f64, rpm: f64, quantity: u32) -> f64 {
    alpha * rpm / 60.0 * quantity as f64
}
pub fn shield_resistance(d: f64, r: f64) -> f64 {
    d * (1.0 - r)
}
pub fn shield_absorption(d: f64, a: f64) -> (f64, f64) {
    (d * a, d * (1.0 - a))
}
pub fn depletion(hp: f64, dps: f64) -> Option<f64> {
    if hp == 0.0 {
        Some(0.0)
    } else if dps > 0.0 {
        Some(hp / dps)
    } else {
        None
    }
}
pub fn armor_deflection(alpha: f64, threshold: f64) -> bool {
    alpha > threshold
}
pub fn armor_damage(d: f64, m: f64) -> f64 {
    d * m
}
pub fn armor_transmission(multiplier: f64, fraction: f64) -> f64 {
    1. - (1. - multiplier.clamp(0., 1.)) * fraction.clamp(0., 1.)
}
pub fn penetration(base: f64, armor: f64) -> f64 {
    base * (1.0 - armor)
}
pub fn component_damage(d: f64, m: f64, reach: bool) -> f64 {
    if reach {
        d * m
    } else {
        0.0
    }
}
fn sum(gs: &[GroupResult], f: impl Fn(&GroupResult) -> &Metric) -> Option<f64> {
    gs.iter().try_fold(0.0, |a, g| Some(a + f(g).value?))
}
impl CombatRuleset for Ruleset410 {
    fn calculate(&self, data: &Dataset, s: &Scenario) -> Result<Calculation> {
        let mut active_s = s.clone();
        if let Some(id) = s
            .component_id
            .as_deref()
            .filter(|id| id.starts_with("structure:"))
        {
            let ship = data
                .ships
                .iter()
                .find(|v| v["uuid"] == s.ship_id)
                .ok_or_else(|| AppError::new("STRUCTURE", "Ship missing"))?;
            if !crate::structure::parts(ship, &data.build, &data.refreshed)
                .iter()
                .any(|p| p["id"] == id)
            {
                return Err(AppError::new("STRUCTURE", "Structural target unavailable"));
            }
            if !active_s.simulation.is_object() {
                active_s.simulation = serde_json::json!({});
            }
            active_s.simulation["target_classification"] = serde_json::json!("STRUCTURAL_PART");
            active_s.simulation["component_hp"] = serde_json::Value::Null;
            active_s.simulation["disable_at_hp"] = serde_json::Value::Null;
        }
        if let Some(id) = active_s.simulation["impact_part"].as_str() {
            let ship = data
                .ships
                .iter()
                .find(|v| v["uuid"] == s.ship_id)
                .ok_or_else(|| AppError::new("STRUCTURE", "Ship missing"))?;
            if !crate::structure::parts(ship, &data.build, &data.refreshed)
                .iter()
                .any(|p| p["id"] == id)
            {
                return Err(AppError::new("STRUCTURE", "Impact part unavailable"));
            }
        }
        let s = &active_s;
        if data.build != s.build {
            return Err(AppError::new(
                "VERSION_MISMATCH",
                "Scenario and active dataset differ",
            ));
        }
        if ![s.shield, s.armor]
            .iter()
            .all(|v| v.is_finite() && *v >= 0.0 && *v <= 1.0)
            || !s.distance.is_finite()
            || s.distance < 0.0
            || s.path.is_some_and(|p| !p.is_finite() || p < 0.0)
            || (!s.simulation.is_null() && !s.simulation.is_object())
            || s.groups.is_empty()
            || s.groups.len() > 16
        {
            return Err(AppError::new("INVALID_INPUT", "Invalid scenario"));
        }
        let ship = data
            .ships
            .iter()
            .find(|v| v["uuid"] == s.ship_id)
            .ok_or_else(|| AppError::new("NOT_FOUND", "Ship unavailable"))?;
        let mut reference_ship = ship.clone();
        if let Some(gs) = ship["shield"]["generators"].as_array() {
            let initial_faces = crate::shield_faces::Layout::new(ship, s);
            let mut system = crate::shield_system::System::new(ship, s, &initial_faces, gs);
            system.sync(0., false, None);
            reference_ship["shield"]["hp"] = serde_json::json!(system.capacity(gs, 1.));
            reference_ship["shield"]["generators"] = serde_json::json!(gs
                .iter()
                .enumerate()
                .filter(|(i, _)| system.enabled[*i])
                .map(|(_, g)| g.clone())
                .collect::<Vec<_>>());
        }
        let ship = &reference_ship;
        let supported = data.build.starts_with("4.10.");
        let faces = crate::shield_faces::Layout::new(ship, s);
        let face_fraction = if number(ship, "/shield/hp") == Some(0.) {
            0.
        } else {
            faces.fraction()
        };
        let mut groups = vec![];
        for g in &s.groups {
            if g.quantity == 0
                || g.quantity > 100
                || ![
                    "continuous",
                    "burst",
                    "sustained",
                    "full",
                    "minimum",
                    "partial",
                    "overcharge",
                ]
                .contains(&g.mode.as_str())
            {
                return Err(AppError::new(
                    "INVALID_INPUT",
                    "Weapon quantity or mode is invalid",
                ));
            }
            let w = data
                .weapons
                .iter()
                .find(|v| v["uuid"] == g.weapon_id)
                .ok_or_else(|| AppError::new("NOT_FOUND", "Weapon unavailable"))?;
            let (charged_weapon, _, _) = crate::weapons::charged(w, &g.mode)?;
            let w = &charged_weapon;
            let rpm = number(w, "/vehicle_weapon/rpm");
            let mut alpha = Some(0.0);
            let mut sd = Some(0.0);
            let mut leak = Some(0.0);
            let mut ad = Some(0.0);
            let mut cd = Some(0.0);
            let mut required: Option<f64> = Some(0.0);
            let mut passes = false;
            let capability = number(w, "/ammunition/penetration/base_distance")
                .or_else(|| number(w, "/vehicle_weapon/ammunition/penetration/base_distance"));
            let pen = if supported {
                capability.map(|b| penetration(b, s.armor))
            } else {
                None
            };
            let range = number(w, "/vehicle_weapon/range");
            let in_range = range.map(|r| s.distance <= r);
            let mut raw_dps = Some(0.0);
            for kind in [
                "physical",
                "energy",
                "distortion",
                "thermal",
                "biochemical",
                "stun",
            ] {
                let a = number(w, &format!("/vehicle_weapon/damage/alpha/{kind}"));
                alpha = alpha.zip(a).map(|(x, y)| x + y);
                let mut d = a.zip(rpm).map(|(a, r)| weapon_output(a, r, g.quantity)*crate::weapons::pellets(w) as f64);
                if g.mode == "sustained" && !crate::weapons::is_beam(w) {
                    let burst = number(w, "/vehicle_weapon/damage/burst");
                    let sustained = number(w, "/vehicle_weapon/damage/sustained_60s");
                    d = d.zip(burst.zip(sustained)).and_then(|(d, (b, t))| {
                        if b > 0.0 {
                            Some(d * t / b)
                        } else {
                            None
                        }
                    });
                }
                raw_dps = raw_dps.zip(d).map(|(x, y)| x + y);
                d = d.zip(in_range).map(|(d, ok)| if ok { d } else { 0.0 });
                if a == Some(0.0) {
                    continue;
                }
                let resistance = crate::simulation::shield_response(
                    ship,
                    &format!("/shield/resistance/{kind}"),
                    face_fraction,
                );
                let absorption = crate::simulation::shield_response(
                    ship,
                    &format!("/shield/absorption/{kind}"),
                    face_fraction,
                );
                let split = if face_fraction == 0.0 {
                    d.map(|d| (0.0, d))
                } else {
                    d.zip(resistance.zip(absorption))
                        .map(|(d, (r, a))| shield_absorption(shield_resistance(d, r), a))
                };
                sd = sd.zip(split).map(|(v, (a, _))| v + a);
                leak = leak.zip(split).map(|(v, (_, a))| v + a);
                let threshold = if kind == "distortion" {
                    Some(0.)
                } else {
                    number(ship, &format!("/armor/deflection/{kind}")).map(|x| x * s.armor)
                };
                required = required.zip(threshold).map(|(a, b)| a.max(b));
                let shot =
                    split.zip(d).zip(a).and_then(
                        |(((_, l), d), a)| if d > 0.0 { Some(a * l / d) } else { Some(0.0) },
                    );
                let pass = shot.zip(threshold).map(|(a, t)| crate::weapons::is_beam(w) || armor_deflection(a, t));
                passes |= pass == Some(true);
                let armor = if kind == "distortion" {
                    Some(0.)
                } else {
                    split
                        .zip(number(
                            ship,
                            &format!("/armor/resistance_multiplier/{kind}"),
                        ))
                        .zip(pass)
                        .map(|(((_, l), m), pass)| if pass { armor_damage(l, m) } else { 0.0 })
                };
                ad = ad.zip(armor).map(|(a, b)| a + b);
                // Distortion needs a separate disruption pool; it is never treated as physical HP loss.
                let comp = if kind == "distortion" {
                    Some(0.0)
                } else {
                    split
                        .zip(pass)
                        .zip(number(ship, &format!("/armor/damage_multiplier/{kind}")))
                        .map(
                            |(((_, leak), pass), m)| {
                                if pass {
                                    leak * armor_transmission(m, s.armor)
                                } else {
                                    0.
                                }
                            },
                        )
                        .zip(number(ship, "/penetration_multiplier/components"))
                        .zip(pen.zip(s.path))
                        .map(|((d, m), (p, path))| component_damage(d, m, p > 0. && p >= path))
                };
                let r = number(&s.simulation, &format!("/component_resistance/{kind}"))
                    .unwrap_or(1.)
                    .max(0.);
                cd = cd.zip(comp).map(|(a, b)| a + b * r);
            }
            let est = |v, n: &str| Metric::new(if supported { v } else { None }, "ESTIMATED", n);
            let hit = cd.zip(rpm).and_then(|(d, r)| {
                if r > 0.0 {
                    Some(d / (r / 60.0 * g.quantity as f64))
                } else {
                    None
                }
            });
            let ammo = g
                .ammo_limit
                .map(f64::from)
                .or_else(|| number(w, "/vehicle_weapon/capacity").filter(|x| *x > 0.0));
            if crate::weapons::is_beam(w) { alpha=None; required=None; }
            groups.push(GroupResult{weapon_id:g.weapon_id.clone(),quantity:g.quantity,alpha:Metric::new(alpha,"DERIVED","Per projectile; never multiplied for deflection"),dps:Metric::new(raw_dps,"DERIVED","Nominal alpha × RPM / 60 × quantity; sustained mode uses source 60s duty ratio"),shield_dps:est(sd,"Health-dependent resistance then absorption; no regeneration"),leakage:est(leak,"Remainder after absorption; health interpolation assumption"),armor_dps:est(ad,"Leaked DPS × armor damage multiplier, after estimated threshold gate"),threshold:est(required,"Largest active damage-type threshold × armor fraction; each type checked independently"),deflection:if !supported||required.is_none(){"UNKNOWN"}else if passes{"PASS (estimated)"}else{"FAIL (estimated)"}.into(),penetration:est(pen,"Illustrative linear depth: base distance × (1 − armor fraction); resistance relationship unknown"),component_dps:est(cd,"Conditional on approximate geometry; no falloff or intermediate material model"),component_hit:est(hit,"Estimated physical HP damage per projectile; excludes distortion"),ammunition_seconds:Metric::new(ammo.zip(rpm).and_then(|(a,r)|if r>0.0{Some(a*60.0/r)}else{None}),"DERIVED","Per weapon ammunition / nominal rate; capacitor not assumed")});
        }
        for group in &mut groups {
            let source=data.weapons.iter().find(|w|w["uuid"]==group.weapon_id).unwrap();
            if crate::weapons::is_beam(source) {
                group.alpha=Metric::new(None,"UNKNOWN","Continuous beam has no projectile alpha");
                group.component_hit=Metric::new(None,"UNKNOWN","Continuous damage; use the time-based simulation");
                group.ammunition_seconds=Metric::new(None,"UNKNOWN","Beam heat and capacitor endurance are unavailable");
                group.deflection="CONTINUOUS (estimated)".into();
                group.dps.note="Sourced channel DPS × quantity; no invented rate of fire".into();
            } else if source["ordnance"].is_object() {
                group.penetration=Metric::new(Some(0.),"DERIVED","Ordnance does not penetrate hull; blast radius is not penetration depth");
                if s.simulation["target_classification"] != "EXTERIOR_COMPONENT" {group.component_hit=Metric::new(Some(0.),"DERIVED","Hull blocks ordnance blast from internal components");}
                group.dps=Metric::new(None,"UNKNOWN","Finite payload sequence; launcher repetition/reload is not modeled");
                group.shield_dps=group.dps.clone();group.leakage=group.dps.clone();group.armor_dps=group.dps.clone();group.component_dps=group.dps.clone();
            }
        }
        let dps = sum(&groups, |g| &g.dps);
        let sd = sum(&groups, |g| &g.shield_dps);
        let ld = sum(&groups, |g| &g.leakage);
        let ad = sum(&groups, |g| &g.armor_dps);
        let cd = sum(&groups, |g| &g.component_dps);
        let metric = |v, n: &str| Metric::new(v, "ESTIMATED", n);
        Ok(Calculation{simulation:crate::simulation::simulate(data,s),dps:Metric::new(dps,"DERIVED","Combined nominal output"),shield_dps:metric(sd,"Combined current shield state"),leakage:metric(ld,"Combined shield leakage"),shield_seconds:metric(number(ship,"/shield/hp").zip(sd).and_then(|(hp,d)|depletion(hp*faces.share()*face_fraction,d)),"Static-rate estimate; no regeneration, ammunition or capacitor simulation"),armor_dps:metric(ad,"Current-state armor damage"),armor_seconds:metric(number(ship,"/armor/health").zip(ad).and_then(|(hp,d)|depletion(hp*s.armor,d)),"Static-rate estimate only; threshold changes are not integrated"),component_dps:metric(cd,"Current-state physical HP damage; geometry conditional"),disable_seconds:metric(None,"Component health and damage progression are not sufficiently verified; not ship TTK"),groups,warnings:vec!["Defense calculations are estimates, not verified game equations. Shield min/max health interpolation and linear armor scaling are assumptions.".into(),"Penetration resistance, spread, projectile-flight falloff, heat and capacitor allocation are not simulated. Shield faces use sourced layouts and estimated bearing sectors. Static rates exclude regeneration; the active-loadout projectile timeline applies generator rates and delays.".into(),"Geometry provenance is shown separately. A geometric path is not a confirmed in-game component hit.".into()]})
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn alpha_dps_and_group_quantity() {
        assert_eq!(weapon_output(40., 750., 4), 2000.);
    }
    #[test]
    fn resistance_stage() {
        assert_eq!(shield_resistance(100., 0.25), 75.);
    }
    #[test]
    fn absorption_and_leakage() {
        assert_eq!(shield_absorption(80., 0.25), (20., 60.));
    }
    #[test]
    fn depletion_handles_zero() {
        assert_eq!(depletion(100., 20.), Some(5.));
        assert_eq!(depletion(10., 0.), None);
        assert_eq!(depletion(0., 0.), Some(0.));
    }
    #[test]
    fn per_shot_deflection_boundary() {
        assert!(!armor_deflection(10., 10.));
        assert!(armor_deflection(10.1, 10.));
    }
    #[test]
    fn modifiers() {
        assert_eq!(armor_damage(100., 0.6), 60.);
    }
    #[test]
    fn penetration_endpoints() {
        assert_eq!(penetration(2., 1.), 0.);
        assert_eq!(penetration(2., 0.), 2.);
        assert_eq!(penetration(2., 0.5), 1.);
    }
    #[test]
    fn component_requires_reach() {
        assert_eq!(component_damage(100., 0.4, false), 0.);
        assert_eq!(component_damage(100., 0.4, true), 40.);
    }
    #[test]
    fn version_isolation() {
        let d = Dataset {
            build: "a".into(),
            channel: "live".into(),
            refreshed: "".into(),
            weapons: vec![],
            ships: vec![],
        };
        let s = Scenario {
            simulation: serde_json::Value::Null,
            build: "b".into(),
            groups: vec![],
            ship_id: "".into(),
            component_id: None,
            shield: 1.,
            armor: 1.,
            distance: 100.,
            path: None,
        };
        assert_eq!(
            Ruleset410.calculate(&d, &s).unwrap_err().code,
            "VERSION_MISMATCH"
        );
    }
    #[test]
    fn absent_is_not_zero() {
        assert_eq!(number(&serde_json::json!({}), "/armor/health"), None);
    }
    fn fixture() -> (Dataset, Scenario) {
        let mut alpha = serde_json::json!({"physical":20.,"energy":10.,"distortion":0.,"thermal":0.,"biochemical":0.,"stun":0.});
        let w = serde_json::json!({"uuid":"w","name":"test","version":"4.10.test","vehicle_weapon":{"rpm":60.,"range":1000.,"capacity":30,"damage":{"alpha":alpha,"burst":30.,"sustained_60s":15.}},"ammunition":{"penetration":{"base_distance":2.}}});
        let mut resistance = serde_json::Map::new();
        let mut absorption = serde_json::Map::new();
        let mut deflect = serde_json::Map::new();
        let mut modifiers = serde_json::Map::new();
        for k in [
            "physical",
            "energy",
            "distortion",
            "thermal",
            "biochemical",
            "stun",
        ] {
            resistance.insert(k.into(), serde_json::json!({"minimum":0.,"maximum":0.}));
            absorption.insert(k.into(), serde_json::json!({"minimum":0.5,"maximum":0.5}));
            deflect.insert(k.into(), serde_json::json!(1.));
            modifiers.insert(k.into(), serde_json::json!(1.));
        }
        let s = serde_json::json!({"uuid":"s","version":"4.10.test","name":"target","shield":{"hp":100.,"resistance":resistance,"absorption":absorption},"armor":{"health":100.,"deflection":deflect,"damage_multiplier":modifiers,"resistance_multiplier":modifiers},"penetration_multiplier":{"components":0.4}});
        alpha["physical"] = serde_json::json!(0.); // fixture data above owns its own value
        (
            Dataset {
                build: "4.10.test".into(),
                channel: "live".into(),
                refreshed: "test".into(),
                weapons: vec![w],
                ships: vec![s],
            },
            Scenario {
                simulation: serde_json::Value::Null,
                build: "4.10.test".into(),
                groups: vec![Group {
                    weapon_id: "w".into(),
                    quantity: 2,
                    mode: "continuous".into(),
                    ammo_limit: None,
                }],
                ship_id: "s".into(),
                component_id: None,
                shield: 1.,
                armor: 0.5,
                distance: 100.,
                path: Some(0.5),
            },
        )
    }
    #[test]
    fn mixed_channels_and_groups() {
        let (d, mut s) = fixture();
        s.groups.push(s.groups[0].clone());
        let r = Ruleset410.calculate(&d, &s).unwrap();
        assert_eq!(r.dps.value, Some(120.));
        assert_eq!(r.shield_dps.value, Some(60.));
        assert_eq!(r.leakage.value, Some(60.));
        assert_eq!(r.component_dps.value, Some(24.));
        assert_eq!(r.groups[0].alpha.value, Some(30.));
    }
    #[test]
    fn missing_shield_propagates() {
        let (mut d, s) = fixture();
        d.ships[0]["shield"] = serde_json::Value::Null;
        let r = Ruleset410.calculate(&d, &s).unwrap();
        assert_eq!(r.shield_dps.value, None);
        assert_eq!(r.leakage.value, None);
        assert_eq!(r.dps.value, Some(60.));
    }
    #[test]
    fn range_blocks_effective_damage() {
        let (d, mut s) = fixture();
        s.distance = 2000.;
        let r = Ruleset410.calculate(&d, &s).unwrap();
        assert_eq!(r.shield_dps.value, Some(0.));
        assert_eq!(r.component_dps.value, Some(0.));
    }
    #[test]
    fn sustained_ratio_and_ammo() {
        let (d, mut s) = fixture();
        s.groups[0].mode = "sustained".into();
        let r = Ruleset410.calculate(&d, &s).unwrap();
        assert_eq!(r.dps.value, Some(30.));
        assert_eq!(r.groups[0].ammunition_seconds.value, Some(30.));
    }
    #[test]
    fn distortion_not_hp() {
        let (mut d, mut s) = fixture();
        d.weapons[0]["vehicle_weapon"]["damage"]["alpha"] = serde_json::json!({"physical":0.,"energy":0.,"distortion":30.,"thermal":0.,"biochemical":0.,"stun":0.});
        s.shield = 0.;
        let r = Ruleset410.calculate(&d, &s).unwrap();
        assert_eq!(r.component_dps.value, Some(0.));
        assert_eq!(r.dps.value, Some(60.));
    }
    #[test]
    fn invalid_quantity_rejected() {
        let (d, mut s) = fixture();
        s.groups[0].quantity = 0;
        assert_eq!(
            Ruleset410.calculate(&d, &s).unwrap_err().code,
            "INVALID_INPUT"
        );
    }
}
