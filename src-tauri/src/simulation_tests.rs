//! Behavioral regression tests for sequential projectile state and independent guns.
use crate::{models::*, simulation::simulate};
use serde_json::{json, Value};
fn scatter_fixture() -> (Dataset,Scenario) {
    let (mut d,mut s)=fixture();s.armor=0.;s.path=Some(0.);s.groups[0].quantity=1;s.groups[0].ammo_limit=Some(9);s.simulation=json!({"seconds":2.,"component_hp":100000.});
    d.weapons[0]["vehicle_weapon"]["alpha_basis"]=json!("SINGLE_PROJECTILE");
    d.weapons[0]["vehicle_weapon"]["pellets_per_shot"]=json!(8);
    d.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["physical"]=json!(100.);(d,s)
}
#[test]
fn scatter_pellets_are_individual_projectiles_in_one_firing_event() {
    let (d,s)=scatter_fixture();let r=simulate(&d,&s);let ss=shots(&r);
    assert_eq!(ss.len(),9);
    for (i,shot) in ss[..8].iter().enumerate(){assert_eq!(shot["raw"],100.);assert_eq!(shot["time"],0.);assert_eq!(shot["volley"],1);assert_eq!(shot["pellet"],i+1);}
    assert_eq!(ss[8]["time"],1.);assert_eq!(ss[8]["volley"],2);assert_eq!(ss[8]["pellet"],1);
}
#[test]
fn scatter_cannot_pool_pellets_for_the_armor_gate() {
    let (mut d,mut s)=scatter_fixture();s.armor=1.;s.groups[0].ammo_limit=Some(8);d.ships[0]["armor"]["deflection"]["physical"]=json!(150.);
    let r=simulate(&d,&s);assert!(shots(&r).iter().all(|p|p["pass"]==false));assert_eq!(shots(&r).last().unwrap()["component_after"],100000.);
}
#[test]
fn first_scatter_pellet_kill_does_not_round_to_eight() {
    let (d,mut s)=scatter_fixture();s.simulation["component_hp"]=json!(100.);let r=simulate(&d,&s);
    assert_eq!(shots(&r).len(),1);assert_eq!(r["shots_required"],1);assert_eq!(r["volleys_required"],1);assert_eq!(r["destroyed"],0.);
}
fn beam_fixture() -> (Dataset,Scenario) {
    let (mut d,mut s)=fixture();
    d.weapons[0]["vehicle_weapon"]["modes"]=json!([{"type":"beam","damage_per_second":15000.}]);
    d.weapons[0]["vehicle_weapon"]["damage"]["dps"]=json!({"physical":0.,"energy":15000.,"distortion":0.,"thermal":0.,"biochemical":0.,"stun":0.});
    d.weapons[0]["vehicle_weapon"]["rpm"]=Value::Null;
    s.groups[0].quantity=1;s.groups[0].ammo_limit=None;s.armor=0.;s.path=Some(0.);
    s.simulation=json!({"seconds":1.,"component_hp":100000.});(d,s)
}
#[test]
fn beam_integrates_sourced_dps_without_projectile_counts() {
    let (d,s)=beam_fixture();let r=simulate(&d,&s);
    assert_eq!(r["continuous_beam"],true);assert_eq!(shots(&r).len(),20);
    assert!((r["component_after"].as_f64().unwrap_or_else(||r["shots"][19]["component_after"].as_f64().unwrap())-85000.).abs()<1e-6);
    assert!(r["shots_required"].is_null());assert_eq!(r["one_shot_destruction"],false);
    assert_eq!(r["shots"][0]["event_kind"],"BEAM");
}
#[test]
fn beam_partial_final_interval_and_short_horizon_keep_exact_energy() {
    let (d,mut s)=beam_fixture();
    for time in [0.02,0.12,0.93] {s.simulation["seconds"]=json!(time);let r=simulate(&d,&s);let last=shots(&r).last().unwrap();assert!((last["component_after"].as_f64().unwrap()-(100000.-15000.*time)).abs()<1e-6);}
}
#[test]
fn beam_respects_shields_armor_penetration_and_range() {
    let (mut d,mut s)=beam_fixture();s.shield=1.;d.ships[0]["shield"]["hp"]=json!(15000.);s.simulation["shield_regeneration"]=json!(false);
    let r=simulate(&d,&s);assert_eq!(shots(&r).last().unwrap()["component_after"],100000.);
    s.shield=0.;s.armor=1.;let r=simulate(&d,&s);assert_eq!(shots(&r)[0]["component_damage"],0.);assert!(shots(&r).last().unwrap()["armor_after"].as_f64().unwrap()<10000.);
    s.armor=0.;s.path=Some(20.);let r=simulate(&d,&s);assert_eq!(shots(&r).last().unwrap()["component_after"],100000.);
    s.path=Some(0.);s.distance=2000.;let r=simulate(&d,&s);assert_eq!(shots(&r).last().unwrap()["component_after"],100000.);
}
#[test]
fn beam_destroy_time_is_not_a_one_shot_or_full_volley() {
    let (d,mut s)=beam_fixture();s.simulation["component_hp"]=json!(3000.);let r=simulate(&d,&s);
    assert!((r["destroyed"].as_f64().unwrap()-0.2).abs()<1e-6);assert!(r["shots_required"].is_null());assert!(r["volleys_required"].is_null());assert_eq!(r["one_shot_destruction"],false);
}
#[test]
fn animus_resolves_three_individual_missiles_on_sourced_sequence() {
    let (mut d,mut s)=fixture();let w=crate::weapons::bundled_ordnance("4.10.1-LIVE.12660092").into_iter().find(|w|w["uuid"]==crate::weapons::ANIMUS).unwrap();
    s.groups[0].weapon_id=crate::weapons::ANIMUS.into();s.groups[0].quantity=1;s.groups[0].ammo_limit=None;s.armor=0.;s.path=Some(1.);s.simulation=json!({"seconds":10.,"component_hp":10000.,"target_classification":"EXTERIOR_COMPONENT","distortion_surface_distance":1.});d.weapons=vec![w];
    let r=simulate(&d,&s);assert_eq!(shots(&r).len(),3);assert_eq!(shots(&r).iter().map(|p|p["time"].as_f64().unwrap()).collect::<Vec<_>>(),vec![1.,1.2,1.4]);assert_eq!(shots(&r)[2]["component_after"],6700.);
    s.simulation["component_hp"]=json!(1000.);let r=simulate(&d,&s);assert_eq!(r["shots_required"],1);assert_eq!(r["one_shot_destruction"],true);
    s.simulation["component_hp"]=json!(10000.);s.simulation["distortion_surface_distance"]=json!(2.5);let r=simulate(&d,&s);assert_eq!(shots(&r)[2]["component_after"],8350.);
}
#[test]
fn custom_hull_hit_miss_preserves_component_hp_but_damages_mapped_hull() {
    let (d,mut s)=structural_fixture("ORDINARY",10000.);s.armor=0.;s.path=None;s.simulation["geometric_miss"]=json!(true);
    let r=simulate(&d,&s);assert_eq!(shots(&r)[0]["reach"],false);assert_eq!(shots(&r)[0]["component_damage"],0.);assert!(shots(&r)[0]["structural_damage"].as_f64().unwrap()>0.);
}
#[test]
fn custom_miss_of_exterior_equipment_still_damages_the_hull() {
    let (d,mut s)=structural_fixture("ORDINARY",10000.);s.armor=0.;s.path=None;s.simulation["geometric_miss"]=json!(true);s.simulation["target_classification"]=json!("EXTERIOR_COMPONENT");
    let r=simulate(&d,&s);assert_eq!(shots(&r)[0]["component_damage"],0.);assert!(shots(&r)[0]["structural_damage"].as_f64().unwrap()>0.);
}
fn fixture() -> (Dataset, Scenario) {
    let mut def = json!({});
    let mut mult = json!({});
    let mut r = json!({});
    let mut a = json!({});
    let mut alpha = json!({});
    for k in [
        "physical",
        "energy",
        "distortion",
        "thermal",
        "biochemical",
        "stun",
    ] {
        def[k] = json!(4500.);
        mult[k] = json!(1.);
        r[k] = json!({"minimum":0.,"maximum":0.});
        a[k] = json!({"minimum":1.,"maximum":1.});
        alpha[k] = json!(if k == "physical" { 4000. } else { 0. });
    }
    let weapon = json!({"uuid":"w","vehicle_weapon":{"rpm":60.,"range":1000.,"damage":{"alpha":alpha}},"ammunition":{"penetration":{"base_distance":10.}}});
    let ship = json!({"uuid":"s","shield":{"hp":100.,"resistance":r,"absorption":a},"armor":{"health":10000.,"deflection":def,"damage_multiplier":mult,"resistance_multiplier":mult},"penetration_multiplier":{"components":1.}});
    (
        Dataset {
            build: "4.10.test".into(),
            channel: "test".into(),
            refreshed: "".into(),
            weapons: vec![weapon],
            ships: vec![ship],
        },
        Scenario {
            build: "4.10.test".into(),
            groups: vec![Group {
                weapon_id: "w".into(),
                quantity: 2,
                mode: "continuous".into(),
                ammo_limit: Some(1),
            }],
            ship_id: "s".into(),
            component_id: Some("c".into()),
            shield: 0.,
            armor: 1.,
            distance: 100.,
            path: Some(1.),
            simulation: json!({"seconds":10.}),
        },
    )
}
fn shots(r: &Value) -> &Vec<Value> {
    r["shots"].as_array().unwrap()
}
fn structural_fixture(class: &str, hp: f64) -> (Dataset, Scenario) {
    let (mut d, mut s) = fixture();
    s.armor = 0.;
    s.groups[0].quantity = 1;
    s.groups[0].ammo_limit = Some(5);
    d.ships[0]["parts"] = json!([{"name":"LeftWing","damage_max":hp,"children":[]},{"name":"RightWing","damage_max":hp,"children":[]}]);
    d.ships[0]["damage_limits"] = json!({"before_destruction":if class=="CRITICAL" {json!([{"Name":"LeftWing","HP":hp}])}else{json!([])},"before_detach":if class=="DETACHABLE"{json!([{"Name":"LeftWing","HP":hp}])}else{json!([])}});
    s.simulation = json!({"impact_part":"structure:LeftWing","component_hp":100000.,"seconds":30.});
    (d, s)
}
#[test]
fn structural_damage_only_changes_struck_part() {
    let (d, s) = structural_fixture("STRUCTURE", 20000.);
    let r = simulate(&d, &s);
    assert_eq!(r["structural_parts"][0]["current_hp"], 0.);
    assert_eq!(r["structural_parts"][1]["current_hp"], 20000.);
    assert_eq!(r["vehicle_result"]["vehicle_state"], "ACTIVE");
}
#[test]
fn detachable_destroyed_without_vehicle_softkill() {
    let (d, s) = structural_fixture("DETACHABLE", 3000.);
    let r = simulate(&d, &s);
    assert_eq!(r["structural_parts"][0]["damage_state"], "DETACHED");
    assert_eq!(r["shots_to_destroy_part"], 1);
    assert_eq!(r["shots_to_structural_softkill"], Value::Null);
}
#[test]
fn critical_one_projectile_not_rounded_to_volley() {
    let (mut d, mut s) = structural_fixture("CRITICAL", 4000.);
    d.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["physical"] = json!(6000.);
    s.groups[0].quantity = 2;
    let r = simulate(&d, &s);
    assert_eq!(r["structural_parts"][0]["current_hp"], 0.);
    assert_eq!(r["shots_to_destroy_part"], 1);
    assert_eq!(r["shots_to_structural_softkill"], 1);
    assert_eq!(r["projectiles"], 1);
    assert_eq!(r["vehicle_result"]["vehicle_state"], "SOFT KILL");
    assert_eq!(r["reason"], "ONE-SHOT STRUCTURAL SOFT KILL");
    assert_eq!(shots(&r)[0]["critical_part_destroyed"], true);
    s.simulation["target_classification"] = json!("STRUCTURAL_PART");
    s.simulation["component_hp"] = Value::Null;
    assert_eq!(simulate(&d, &s)["target_state"], "DESTROYED");
}
#[test]
fn structural_and_internal_component_pools_are_independent() {
    let (mut d, mut s) = structural_fixture("STRUCTURE", 5000.);
    d.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["physical"] = json!(2000.);
    d.ships[0]["penetration_multiplier"]["components"] = json!(0.4);
    s.groups[0].ammo_limit = Some(1);
    s.simulation["component_hp"] = json!(1500.);
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["structural_hp_after"], 3000.);
    assert_eq!(shots(&r)[0]["component_after"], 700.);
}
#[test]
fn unmapped_impact_never_defaults_to_body() {
    let (d, mut s) = structural_fixture("CRITICAL", 4000.);
    s.simulation["impact_part"] = Value::Null;
    let r = simulate(&d, &s);
    assert_eq!(r["structural_parts"][0]["current_hp"], 4000.);
    assert_eq!(r["shots_to_structural_softkill"], Value::Null);
}
#[test]
fn component_counts_stop_while_structural_comparison_continues() {
    let (d, mut s) = structural_fixture("CRITICAL", 12000.);
    s.simulation["component_hp"] = json!(3000.);
    let r = simulate(&d, &s);
    assert_eq!(r["shots_required"], 1);
    assert_eq!(r["shots_to_structural_softkill"], 3);
    assert_eq!(shots(&r)[2]["component_after"], 0.);
    assert_eq!(shots(&r)[2]["target_state"], "DESTROYED");
}
fn scourge_fixture() -> (Dataset, Scenario) {
    let (mut d, mut s) = fixture();
    let w = crate::weapons::bundled("4.10.1-LIVE.12660092").unwrap();
    s.groups[0].weapon_id = w["uuid"].as_str().unwrap().into();
    s.groups[0].mode = "full".into();
    s.groups[0].quantity = 1;
    s.groups[0].ammo_limit = None;
    s.armor = 0.;
    s.distance = 100.;
    s.path = Some(0.5);
    d.weapons = vec![w];
    s.simulation = json!({"seconds":30.});
    (d, s)
}
#[test]
fn scourge_source_platform_and_full_alpha() {
    let (d, _) = scourge_fixture();
    let (w, charge, period) = crate::weapons::charged(&d.weapons[0], "full").unwrap();
    assert_eq!(w["platform_class"], "PERSONAL / ANTI-VEHICLE");
    assert_eq!(w["vehicle_weapon"]["damage"]["alpha_total"], 24000.);
    assert_eq!(charge, 2.);
    assert_eq!(period, 2.5);
    assert_eq!(w["personal_weapon"]["pellets_per_shot"], 1);
    assert_eq!(w["ammunition"]["penetration"]["base_distance"], 1.2);
}
#[test]
fn scourge_magazine_and_charge_timeline() {
    let (d, mut s) = scourge_fixture();
    s.groups[0].ammo_limit = Some(100);
    let r = simulate(&d, &s);
    assert_eq!(r["projectiles"], 5);
    assert_eq!(shots(&r)[0]["time"], 2.);
    assert_eq!(shots(&r)[1]["time"], 4.5);
    assert_eq!(shots(&r)[0]["raw"], 24000.);
}
#[test]
fn scourge_charge_horizon_and_states() {
    let (d, mut s) = scourge_fixture();
    s.simulation["seconds"] = json!(1.9);
    assert_eq!(simulate(&d, &s)["projectiles"], 0);
    let (w, c, _) = crate::weapons::charged(&d.weapons[0], "minimum").unwrap();
    assert_eq!(w["vehicle_weapon"]["damage"]["alpha_total"], 80.);
    assert_eq!(c, 0.);
    assert!(crate::weapons::charged(&d.weapons[0], "partial").is_err());
    assert_eq!(
        crate::weapons::charged(&d.weapons[0], "overcharge")
            .unwrap()
            .1,
        3.
    );
}
#[test]
fn scourge_effective_one_shot_and_defense_false_positive() {
    let (d, mut s) = scourge_fixture();
    s.simulation["component_hp"] = json!(10000.);
    let r = simulate(&d, &s);
    assert_eq!(r["shots_required"], 1);
    assert_eq!(r["time_to_destroy"], 2.);
    s.armor = 1.;
    assert_ne!(simulate(&d, &s)["shots_required"], 1);
}
#[test]
fn installed_generators_regenerate_independently_between_projectiles() {
    let (mut data, mut s) = fixture();
    s.shield = 1.;
    s.armor = 0.;
    s.groups[0].quantity = 1;
    s.groups[0].ammo_limit = Some(2);
    let generator = |rate: f64| json!({"max_health":5000.,"regen_rate":rate,"regen_delay":{"damage":0.,"downed":0.},"resistance":{"physical":{"min":0.,"max":0.}},"absorption":{"physical":{"min":1.,"max":1.}}});
    data.ships[0]["shield"]["hp"] = json!(10000.);
    data.ships[0]["shield"]["generators"] = json!([generator(100.), generator(500.)]);
    let result = simulate(&data, &s);
    assert_eq!(shots(&result)[0]["shield_after"], 6000.);
    assert_eq!(shots(&result)[1]["shield_before"], 6600.);
}
#[test]
fn active_component_damage_taken_multiplier_changes_shots_required() {
    let (data, mut s) = fixture();
    s.armor = 0.;
    s.groups[0].quantity = 1;
    s.groups[0].ammo_limit = Some(2);
    s.simulation = json!({"component_hp":3000.,"component_resistance":{"physical":0.5}});
    let result = simulate(&data, &s);
    assert_eq!(shots(&result)[0]["effective_target_damage"], 2000.);
    assert_eq!(result["shots_required"], 2);
}
#[test]
fn active_component_distortion_threshold_disables_without_destroying_hp() {
    let (mut data, mut s) = fixture();
    data.weapons[0]["ammunition"]["explosion_radius"] = json!({"min":20.,"max":25.});
    s.armor = 0.;
    s.groups[0].quantity = 1;
    data.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["physical"] = json!(0.);
    data.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["distortion"] = json!(4000.);
    s.simulation = json!({"component_hp":3000.,"component_distortion":{"max":3000.,"decay_rate":100.,"decay_delay":1.}});
    let result = simulate(&data, &s);
    assert_eq!(result["disabled_projectiles"], 1);
    assert_eq!(shots(&result)[0]["component_after"], 3000.);
    assert!(result["destroyed"].is_null());
}
#[test]
fn two_4000_projectiles_do_not_combine_against_4500() {
    let (d, s) = fixture();
    let r = simulate(&d, &s);
    assert_eq!(r["projectiles"], 2);
    for p in shots(&r) {
        assert_eq!(p["pass"], false);
        assert_eq!(p["armor_after"], 10000.);
    }
}
#[test]
fn shield_breaks_mid_volley() {
    let (mut d, mut s) = fixture();
    s.shield = 1.;
    d.ships[0]["shield"]["hp"] = json!(4000.);
    d.ships[0]["armor"]["deflection"]["physical"] = json!(100.);
    let r = simulate(&d, &s);
    let p = shots(&r);
    assert_eq!(p[0]["shield_after"], 0.);
    assert_eq!(p[0]["pass"], false);
    assert_eq!(p[1]["shield_before"], 0.);
    assert_eq!(p[1]["pass"], true);
    assert_eq!(p[1]["time"], 0.);
}
#[test]
fn residual_shield_spills_only_remaining_damage() {
    let (mut d, mut s) = fixture();
    s.shield = 1.;
    d.ships[0]["shield"]["hp"] = json!(1000.);
    d.ships[0]["armor"]["deflection"]["physical"] = json!(0.);
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["shield_damage"], 1000.);
    assert_eq!(shots(&r)[0]["armor_damage"], 3000.);
}
#[test]
fn armor_updates_between_simultaneous_guns() {
    let (mut d, s) = fixture();
    d.ships[0]["armor"]["deflection"]["physical"] = json!(3500.);
    let r = simulate(&d, &s);
    let p = shots(&r);
    assert_eq!(p[0]["threshold"], 3500.);
    assert_eq!(p[1]["threshold"], 2100.);
    assert_eq!(p[1]["armor_before"], 6000.);
}
#[test]
fn lower_alpha_can_pass_after_another_gun_degrades_armor() {
    let (mut d, mut s) = fixture();
    let mut second = d.weapons[0].clone();
    second["uuid"] = json!("weak");
    second["vehicle_weapon"]["damage"]["alpha"]["physical"] = json!(3000.);
    d.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["physical"] = json!(5000.);
    d.weapons.push(second);
    s.groups[0].quantity = 1;
    s.groups.push(Group {
        weapon_id: "weak".into(),
        quantity: 1,
        mode: "continuous".into(),
        ammo_limit: Some(1),
    });
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[1]["threshold"], 2250.);
    assert_eq!(shots(&r)[1]["pass"], true);
}
#[test]
fn independent_mixed_rpm_has_deterministic_ties() {
    let (mut d, mut s) = fixture();
    let mut w = d.weapons[0].clone();
    w["uuid"] = json!("fast");
    w["vehicle_weapon"]["rpm"] = json!(120.);
    d.weapons.push(w);
    s.groups[0].quantity = 1;
    s.groups[0].ammo_limit = Some(2);
    s.groups.push(Group {
        weapon_id: "fast".into(),
        quantity: 1,
        mode: "continuous".into(),
        ammo_limit: Some(3),
    });
    let r = simulate(&d, &s);
    let p = shots(&r);
    assert_eq!(
        p.iter()
            .map(|p| p["time"].as_f64().unwrap())
            .collect::<Vec<_>>(),
        vec![0., 0., 0.5, 1., 1.]
    );
    assert_eq!(p[3]["group"], 1);
    assert_eq!(r["reason"], "Ammunition exhausted");
}
#[test]
fn zero_ammo_never_fires() {
    let (d, mut s) = fixture();
    s.groups[0].ammo_limit = Some(0);
    assert_eq!(simulate(&d, &s)["projectiles"], 0);
}
#[test]
fn penetration_insufficient_and_sufficient() {
    let (mut d, mut s) = fixture();
    s.armor = 0.;
    s.simulation["component_hp"] = json!(10000.);
    s.path = Some(11.);
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["component_damage"], 0.);
    s.path = Some(10.);
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["component_damage"], 4000.);
    d.weapons[0]["ammunition"] = Value::Null;
    assert_eq!(shots(&simulate(&d, &s))[0]["reach"], Value::Null);
}
#[test]
fn measured_path_begins_component_damage_on_first_projectile_with_enough_reach() {
    let (mut d, mut s) = fixture();
    d.ships[0]["armor"]["deflection"]["physical"] = json!(0.);
    s.groups[0].quantity = 1;
    s.groups[0].ammo_limit = Some(4);
    s.path = Some(7.);
    s.simulation = json!({"component_hp":10000.});
    let r = simulate(&d, &s);
    let p = shots(&r);
    assert_eq!(p[0]["penetration"], 0.);
    assert_eq!(p[0]["reach"], false);
    assert_eq!(p[1]["penetration"], 4.);
    assert_eq!(p[1]["reach"], false);
    assert_eq!(p[2]["penetration"], 8.);
    assert_eq!(p[2]["reach"], true);
    assert_eq!(r["first_reach_projectile"], 3);
    assert_eq!(r["first_reach_time"], 2.);
    assert!(p[2]["component_damage"].as_f64().unwrap() > 0.);
}
#[test]
fn disable_then_destruction_mid_volley_stops_remaining_guns() {
    let (d, mut s) = fixture();
    s.groups[0].quantity = 4;
    s.armor = 0.;
    s.simulation = json!({"component_hp":7000.,"disable_at_hp":3500.});
    let r = simulate(&d, &s);
    assert_eq!(r["disabled"], 0.);
    assert_eq!(r["destroyed"], 0.);
    assert_eq!(r["projectiles"], 2);
    assert_eq!(shots(&r)[1]["component_damage"], 3000.);
}
#[test]
fn unknown_disable_threshold_is_not_invented() {
    let (d, mut s) = fixture();
    s.armor = 0.;
    s.simulation = json!({"component_hp":1000.});
    let r = simulate(&d, &s);
    assert_eq!(r["disabled"], Value::Null);
    assert_eq!(r["destroyed"], 0.);
}
#[test]
fn no_path_means_unknown_component_potential() {
    let (d, mut s) = fixture();
    s.armor = 0.5;
    s.path = None;
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["component_potential_damage"], Value::Null);
}

#[test]
fn full_armor_blocks_internal_depth_but_bleeds_hull_damage_on_first_hit() {
    let (mut d, mut s) = fixture();
    d.ships[0]["armor"]["deflection"]["physical"] = json!(0.);
    s.path = Some(0.);
    s.simulation = json!({"component_hp":10000.,"hull_hp":20000.});
    let r = simulate(&d, &s);
    let p = shots(&r);
    assert_eq!(p[0]["armor_damage"], 4000.);
    assert_eq!(p[0]["component_damage"], 0.);
    assert_eq!(p[0]["hull_damage"], 4000.);
    assert_eq!(p[0]["reach"], false);
    assert_eq!(p[1]["armor_before"], 6000.);
    assert_eq!(p[1]["component_damage"], 4000.);
    assert_eq!(p[1]["hull_after"], 12000.);
}

#[test]
fn shield_health_changes_leakage_before_armor_gate() {
    let (mut d, mut s) = fixture();
    s.shield = 1.;
    d.ships[0]["shield"]["hp"] = json!(10000.);
    d.ships[0]["shield"]["absorption"]["physical"] = json!({"minimum":0.,"maximum":0.5});
    d.ships[0]["armor"]["deflection"]["physical"] = json!(2200.);
    let r = simulate(&d, &s);
    let p = shots(&r);
    assert_eq!(p[0]["armor_input"], 2000.);
    assert_eq!(p[0]["pass"], false);
    assert_eq!(p[1]["armor_input"], 2400.);
    assert_eq!(p[1]["pass"], true);
    assert_eq!(p[1]["component_potential_damage"], 0.);
}

#[test]
fn shield_armor_hull_and_component_use_one_reduced_projectile() {
    let (mut d, mut s) = fixture();
    s.shield = 1.;
    s.armor = 0.5;
    s.path = Some(0.);
    s.groups[0].quantity = 1;
    s.simulation = json!({"component_hp":10000.,"hull_hp":10000.});
    d.ships[0]["shield"]["hp"] = json!(10000.);
    d.ships[0]["shield"]["resistance"]["physical"] = json!({"minimum":0.25,"maximum":0.25});
    d.ships[0]["shield"]["absorption"]["physical"] = json!({"minimum":0.5,"maximum":0.5});
    d.ships[0]["armor"]["deflection"]["physical"] = json!(0.);
    d.ships[0]["armor"]["resistance_multiplier"]["physical"] = json!(0.8);
    d.ships[0]["armor"]["damage_multiplier"]["physical"] = json!(0.6);
    d.ships[0]["penetration_multiplier"]["components"] = json!(0.4);
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(p["shield_resisted"], 1000.);
    assert_eq!(p["shield_damage"], 1500.);
    assert_eq!(p["armor_input"], 1500.);
    assert_eq!(p["armor_damage"], 1200.);
    assert_eq!(p["hull_damage"], 1200.);
    assert_eq!(p["component_damage"], 480.);
}

#[test]
fn first_projectile_exactly_equal_to_remaining_hp_destroys_in_one() {
    let (d, mut s) = fixture();
    s.armor = 0.;
    s.groups[0].quantity = 1;
    s.simulation = json!({"component_hp":4000.});
    let r = simulate(&d, &s);
    assert_eq!(r["shots_required"], 1);
    assert_eq!(r["projectiles_to_destroy"], 1);
    assert_eq!(r["volleys_required"], 1);
    assert_eq!(r["volleys_to_destroy"], 1);
    assert_eq!(r["destroyed"], 0.);
    assert_eq!(r["time_to_destroy"], 0.);
    assert_eq!(r["target_state"], "DESTROYED");
    assert_eq!(r["one_shot_destruction"], true);
    assert_eq!(r["reason"], "ONE-SHOT DESTRUCTION");
    assert_eq!(shots(&r)[0]["component_after"], 0.);
    assert_eq!(shots(&r)[0]["overkill_damage"], 0.);
}

#[test]
fn first_projectile_overkill_destroys_in_one_and_clamps_hp() {
    let (d, mut s) = fixture();
    s.armor = 0.;
    s.groups[0].quantity = 1;
    s.simulation = json!({"component_hp":3000.});
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(r["shots_required"], 1);
    assert_eq!(p["effective_target_damage"], 4000.);
    assert_eq!(p["component_damage"], 3000.);
    assert_eq!(p["overkill_damage"], 1000.);
    assert_eq!(p["component_after"], 0.);
    assert_eq!(p["target_state"], "DESTROYED");
}

#[test]
fn second_projectile_finishes_a_near_kill() {
    let (d, mut s) = fixture();
    s.armor = 0.;
    s.simulation = json!({"component_hp":7000.});
    let r = simulate(&d, &s);
    assert_eq!(r["shots_required"], 2);
    assert_eq!(r["volleys_required"], 1);
    assert_eq!(r["one_shot_destruction"], false);
    assert_eq!(shots(&r)[0]["component_after"], 3000.);
    assert_eq!(shots(&r)[1]["component_after"], 0.);
}

#[test]
fn synchronized_second_gun_does_not_inflate_first_gun_kill() {
    let (d, mut s) = fixture();
    s.armor = 0.;
    s.groups[0].quantity = 2;
    s.simulation = json!({"component_hp":3000.});
    let r = simulate(&d, &s);
    assert_eq!(r["projectiles"], 1);
    assert_eq!(r["shots_required"], 1);
    assert_eq!(r["volleys_required"], 1);
    assert_eq!(shots(&r).len(), 1);
}

#[test]
fn raw_alpha_above_hp_is_not_one_shot_when_shield_reduces_effective_damage() {
    let (mut d, mut s) = fixture();
    s.armor = 0.;
    s.shield = 1.;
    s.simulation = json!({"component_hp":3500.});
    d.ships[0]["shield"]["hp"] = json!(1000.);
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["raw"], 4000.);
    assert_eq!(shots(&r)[0]["effective_target_damage"], 3000.);
    assert_eq!(shots(&r)[0]["target_destroyed"], false);
    assert_eq!(r["one_shot_destruction"], false);
    assert_eq!(r["shots_required"], 2);
}

#[test]
fn penetrating_internal_component_can_be_destroyed_by_one_projectile() {
    let (d, mut s) = fixture();
    s.armor = 0.;
    s.path = Some(9.);
    s.groups[0].quantity = 1;
    s.simulation = json!({"component_hp":3000.,"target_classification":"INTERNAL_COMPONENT"});
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["reach"], true);
    assert_eq!(shots(&r)[0]["effective_target_damage"], 4000.);
    assert_eq!(r["shots_required"], 1);
}

#[test]
fn directly_hit_exterior_component_bypasses_hull_armor_and_dies_in_one() {
    let (d, mut s) = fixture();
    s.armor = 1.;
    s.path = Some(0.);
    s.groups[0].quantity = 1;
    s.simulation = json!({"component_hp":3000.,"target_classification":"EXTERIOR_COMPONENT"});
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(p["target_classification"], "EXTERIOR_COMPONENT");
    assert_eq!(p["armor_damage"], 0.);
    assert_eq!(p["effective_target_damage"], 4000.);
    assert_eq!(p["overkill_damage"], 1000.);
    assert_eq!(r["shots_required"], 1);
}

#[test]
fn equality_fails_and_unknown_supply_is_explicit() {
    let (mut d, mut s) = fixture();
    d.ships[0]["armor"]["deflection"]["physical"] = json!(4000.);
    s.groups[0].ammo_limit = None;
    s.simulation = json!({"seconds":0.1});
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["pass"], false);
    assert_eq!(shots(&r)[0]["ammo_remaining"], Value::Null);
    assert_eq!(shots(&r)[0]["heat"], Value::Null);
}

#[test]
fn scourge_out_of_range_is_explicit_and_cannot_damage_ship() {
    let (d, mut s) = scourge_fixture();
    s.distance = 201.;
    s.simulation = json!({"component_hp":3000.,"hull_hp":10000.});
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(p["raw"], 24000.);
    assert_eq!(p["impact_alpha"], 0.);
    assert_eq!(p["in_range"], false);
    assert_eq!(p["hull_after"], 10000.);
    assert_eq!(p["component_after"], 3000.);
}
#[test]
fn scourge_damages_mapped_hull_when_component_is_beyond_penetration() {
    let (mut d, mut s) = structural_fixture("STRUCTURE", 50000.);
    let w = crate::weapons::bundled("4.10.1-LIVE.12660092").unwrap();
    s.groups[0].weapon_id = w["uuid"].as_str().unwrap().into();
    s.groups[0].quantity = 1;
    s.groups[0].mode = "full".into();
    d.weapons = vec![w];
    s.distance = 100.;
    s.path = Some(2.);
    s.component_id = Some("c".into());
    s.simulation["target_classification"] = json!("INTERNAL_COMPONENT");
    s.simulation["component_hp"] = json!(3000.);
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(p["impact_alpha"], 24000.);
    assert_eq!(p["reach"], false);
    assert_eq!(p["structural_damage"], 24000.);
    assert_eq!(p["component_after"], 3000.);
    assert_eq!(p["structural_hp_after"], 26000.);
}
#[test]
fn vendetta_uses_continuous_projectiles_and_cannot_invent_penetration() {
    let (mut d, mut s) = fixture();
    let w = crate::weapons::bundled_personal("4.10.1-LIVE.12660092")
        .into_iter()
        .find(|w| w["uuid"] == crate::weapons::VENDETTA)
        .unwrap();
    assert_eq!(w["weapon_type"], "HMG / GATLING");
    s.groups[0].weapon_id = w["uuid"].as_str().unwrap().into();
    s.groups[0].quantity = 1;
    s.groups[0].mode = "continuous".into();
    s.groups[0].ammo_limit = Some(2);
    s.armor = 0.;
    s.path = Some(0.1);
    s.simulation = json!({"component_hp":1000.,"hull_hp":1000.});
    d.weapons = vec![w];
    let r = simulate(&d, &s);
    assert_eq!(r["projectiles"], 2);
    assert_eq!(shots(&r)[0]["time"], 0.);
    assert_eq!(shots(&r)[1]["time"], 0.06);
    assert_eq!(shots(&r)[0]["raw"], 18.5);
    assert_eq!(shots(&r)[0]["hull_damage"], 18.5);
    assert_eq!(shots(&r)[0]["reach"], false);
    assert_eq!(shots(&r)[0]["component_damage"], 0.);
    s.simulation["target_classification"] = json!("EXTERIOR_COMPONENT");
    s.path = Some(0.);
    assert_eq!(shots(&simulate(&d, &s))[0]["component_damage"], 18.5);
}

#[test]
fn depleted_armor_stops_mitigating_and_component_modifier_remains_separate() {
    use crate::combat::{CombatRuleset, Ruleset410};
    let (mut d, mut s) = fixture();
    s.armor = 0.;
    s.groups[0].quantity = 1;
    s.simulation = json!({"component_hp":100000.,"hull_hp":100000.});
    d.ships[0]["armor"]["damage_multiplier"]["physical"] = json!(0.75);
    d.ships[0]["penetration_multiplier"]["components"] = json!(0.4);
    let result = Ruleset410.calculate(&d, &s).unwrap();
    let p = &shots(&result.simulation)[0];
    assert_eq!(p["armor_input"], 4000.);
    assert_eq!(p["hull_damage"], 4000.);
    assert_eq!(p["effective_target_damage"], 1600.);
    assert_eq!(p["component_after"], 98400.);
    assert_eq!(result.groups[0].component_hit.value, Some(1600.));
    // Armor reduction interpolates to no mitigation as armor depletes.
    s.armor = 0.5;
    let result = Ruleset410.calculate(&d, &s).unwrap();
    let p = &shots(&result.simulation)[0];
    assert_eq!(p["channels"][0]["hull_multiplier"], 0.75);
    assert_eq!(p["hull_damage"], 3500.);
    assert_eq!(p["effective_target_damage"], 1400.);
    assert_eq!(result.groups[0].component_hit.value, Some(1400.));
}
#[test]
fn target_ship_modifiers_are_selected_independently_and_not_applied_twice() {
    use crate::combat::{CombatRuleset, Ruleset410};
    let (mut d, mut s) = fixture();
    s.armor = 0.;
    s.groups[0].quantity = 1;
    s.simulation = json!({"component_hp":100000.,"hull_hp":100000.});
    d.ships[0]["armor"]["damage_multiplier"]["physical"] = json!(0.75);
    d.ships[0]["penetration_multiplier"]["components"] = json!(0.4);
    let mut second = d.ships[0].clone();
    second["uuid"] = json!("second");
    second["armor"]["damage_multiplier"]["physical"] = json!(0.5);
    second["penetration_multiplier"]["components"] = json!(0.2);
    d.ships.push(second);
    for (id, hull, component) in [("s", 4000., 1600.), ("second", 4000., 800.)] {
        s.ship_id = id.into();
        let r = Ruleset410.calculate(&d, &s).unwrap();
        let p = &shots(&r.simulation)[0];
        assert_eq!(p["hull_damage"], hull);
        assert_eq!(p["effective_target_damage"], component);
        assert_eq!(r.groups[0].component_hit.value, Some(component));
    }
    d.ships[1]["penetration_multiplier"]["components"] = json!(0.);
    let r = Ruleset410.calculate(&d, &s).unwrap();
    assert_eq!(shots(&r.simulation)[0]["hull_damage"], 4000.);
    assert_eq!(shots(&r.simulation)[0]["effective_target_damage"], 0.);
}

fn distortion_fixture() -> (Dataset, Scenario) {
    let (mut d, mut s) = fixture();
    d.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["physical"] = json!(0.);
    d.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["distortion"] = json!(4000.);
    d.weapons[0]["ammunition"]["penetration"]["base_distance"] = json!(0.);
    d.weapons[0]["ammunition"]["explosion_radius"] = json!({"min":20.,"max":25.});
    s.groups[0].quantity = 1;
    s.simulation = json!({"seconds":60.,"component_hp":3000.,"hull_hp":9000.,"component_distortion":{"max":3000.,"decay_rate":1000.,"decay_delay":3.,"shutdown_time":18.,"recovery_ratio":0.}});
    (d, s)
}
#[test]
fn distortion_bypasses_full_armor_zero_penetration_without_hp_damage_and_recovers() {
    let (d, s) = distortion_fixture();
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(p["distortion_damage"], 4000.);
    assert_eq!(p["distortion_shutdown"], true);
    assert_eq!(p["component_after"], 3000.);
    assert_eq!(p["armor_damage"], 0.);
    assert_eq!(p["hull_damage"], 0.);
    assert_eq!(r["distortion_charge"], 0.);
    assert_eq!(r["distortion_shutdown"], false);
    let events = r["distortion_events"].as_array().unwrap();
    assert!(events
        .windows(2)
        .all(|w| w[0]["time"].as_f64() <= w[1]["time"].as_f64()));
    assert!(events
        .iter()
        .any(|e| e["event"] == "RECOVERED" && e["time"] == 18.));
}
#[test]
fn distortion_shield_blocks_and_only_break_residual_reaches_area() {
    let (mut d, mut s) = distortion_fixture();
    s.shield = 1.;
    d.ships[0]["shield"]["hp"] = json!(5000.);
    s.groups[0].ammo_limit = Some(2);
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["distortion_damage"], 0.);
    assert_eq!(shots(&r)[1]["distortion_damage"], 3000.);
    assert_eq!(r["disabled_projectiles"], 2);
}
#[test]
fn distortion_outside_area_does_not_charge_component() {
    let (d, mut s) = distortion_fixture();
    s.path = Some(26.);
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["distortion_damage"], 0.);
    assert!(r["disabled"].is_null());
}
#[test]
fn distortion_missing_area_is_unknown_not_a_fabricated_hit() {
    let (mut d, s) = distortion_fixture();
    d.weapons[0]["ammunition"]["explosion_radius"] = Value::Null;
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["distortion_data_complete"], false);
    assert_eq!(shots(&r)[0]["distortion_damage"], 0.);
}
#[test]
fn distortion_source_resistance_changes_electrical_load_only() {
    let (d, mut s) = distortion_fixture();
    s.simulation["component_resistance"] = json!({"distortion":0.5});
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["distortion_damage"], 2000.);
    assert!(r["disabled"].is_null());
    assert_eq!(shots(&r)[0]["component_after"], 3000.);
}
#[test]
fn emp_uses_attacker_sphere_charge_cooldown_and_range() {
    let (mut d, mut s) = distortion_fixture();
    d.weapons[0]["type"] = json!("EMP");
    d.weapons[0]["emp"] = json!({"charge_duration":2.,"unleash_duration":1.,"cooldown_duration":3.,"distortion_damage":4000.,"min_emp_radius":150.,"emp_radius":200.});
    s.groups[0].ammo_limit = Some(2);
    s.simulation["emp_component_distance"] = json!(175.);
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["time"], 2.);
    assert_eq!(shots(&r)[1]["time"], 8.);
    assert_eq!(shots(&r)[0]["distortion_damage"], 2000.);
    s.distance = 175.;
    s.simulation["emp_component_distance"] = json!(100.);
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["distortion_damage"], 4000.);
    s.distance = 201.;
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["distortion_damage"], 0.);
}

#[test]
fn zero_shield_setting_stays_off_during_emp_charge_and_repeated_pulses() {
    let (mut d, mut s) = distortion_fixture();
    d.ships[0]["shield"] = json!({"hp":10000.,"generators":[{"max_health":10000.,"regen_rate":1000.,"regen_delay":{"damage":0.,"downed":0.},"resistance":{"distortion":{"min":0.,"max":0.}},"absorption":{"distortion":{"min":1.,"max":1.}}}]});
    d.weapons[0]["type"] = json!("EMP");
    d.weapons[0]["emp"] = json!({"charge_duration":26.,"unleash_duration":1.5,"cooldown_duration":40.,"distortion_damage":3300.,"min_emp_radius":250.,"emp_radius":900.});
    s.groups[0].ammo_limit = Some(2);
    s.simulation["seconds"] = json!(120.);
    s.simulation["emp_component_distance"] = json!(300.);
    let r = simulate(&d, &s);
    assert_eq!(r["shield_regeneration_enabled"], false);
    for p in shots(&r) {
        assert_eq!(p["shield_before"], 0.);
        assert_eq!(p["shield_after"], 0.);
        assert!((p["distortion_damage"].as_f64().unwrap() - 3300. * 600. / 650.).abs() < 1e-8);
    }
    assert_eq!(shots(&r).len(), 2);
    s.simulation["shield_regeneration"] = json!(true);
    let r = simulate(&d, &s);
    assert_eq!(r["shield_regeneration_enabled"], true);
    assert_eq!(shots(&r)[0]["shield_before"], 10000.);
    assert_eq!(shots(&r)[0]["distortion_damage"], 0.);
}
#[test]
fn distortion_area_damage_falls_between_inner_and_outer_radius_independent_of_firing_range() {
    let (mut d, mut s) = distortion_fixture();
    d.weapons[0]["ammunition"]["explosion_radius"] = json!({"min":20.,"max":30.});
    for (distance, factor) in [
        (0., 1.),
        (20., 1.),
        (25., 0.5),
        (29., 0.1),
        (30., 0.),
        (31., 0.),
    ] {
        s.simulation["distortion_surface_distance"] = json!(distance);
        for range in [100., 900.] {
            s.distance = range;
            let r = simulate(&d, &s);
            let p = &shots(&r)[0];
            assert!((p["distortion_damage"].as_f64().unwrap() - 4000. * factor).abs() < 1e-8);
            assert!((p["distortion_area_factor"].as_f64().unwrap() - factor).abs() < 1e-8);
            assert_eq!(p["armor_damage"], 0.);
        }
    }
    s.distance = 1001.;
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["distortion_damage"], 0.);
}

fn quadrant_fixture() -> (Dataset, Scenario) {
    let (mut d, mut s) = fixture();
    d.ships[0]["shield"]["face_type"] = json!("Quadrant");
    d.ships[0]["shield"]["hp"] = json!(10000.);
    s.shield = 1.;
    s.armor = 0.;
    s.groups[0].quantity = 1;
    s.simulation =
        json!({"component_hp":100000.,"shield_regeneration":false,"shield_direction":[0.,0.,1.]});
    (d, s)
}
#[test]
fn quadrant_hit_exhausts_only_rear_quarter_and_spills_residual() {
    let (d, s) = quadrant_fixture();
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(r["shield_face"], "AFT");
    assert_eq!(r["shield_initial"], 2500.);
    assert_eq!(p["shield_damage"], 2500.);
    assert_eq!(p["component_damage"], 1500.);
    assert_eq!(p["shield_total_after"], 7500.);
    assert_eq!(p["shield_faces"][0]["current_hp"], 2500.);
}
#[test]
fn empty_rear_face_is_not_protected_by_three_full_faces() {
    let (d, mut s) = quadrant_fixture();
    s.simulation["shield_face_health"] = json!({"AFT":0.});
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["shield_before"], 0.);
    assert_eq!(shots(&r)[0]["component_damage"], 4000.);
    assert_eq!(shots(&r)[0]["shield_total_after"], 7500.);
}
#[test]
fn allocations_conserve_capacity_and_zero_allocation_does_not_swallow_damage() {
    let (mut d, mut s) = quadrant_fixture();
    s.simulation["shield_allocations"] = json!({"FRONT":0.5,"AFT":0.,"PORT":0.25,"STARBOARD":0.25});
    d.ships[0]["shield"]["generators"] = json!([{"max_health":10000.,"resistance":{"physical":{"min":0.,"max":0.}},"absorption":{"physical":{"min":1.,"max":1.}}}]);
    let r = simulate(&d, &s);
    assert_eq!(r["shield_face_max"], 0.);
    assert_eq!(shots(&r)[0]["component_damage"], 4000.);
    assert_eq!(shots(&r)[0]["shield_total_after"], 10000.);
}
#[test]
fn active_face_regeneration_is_proportional_and_independent() {
    let (mut d, mut s) = quadrant_fixture();
    s.simulation["shield_regeneration"] = json!(true);
    s.groups[0].ammo_limit = Some(2);
    d.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["physical"] = json!(2000.);
    d.ships[0]["shield"]["generators"] = json!([{"max_health":10000.,"regen_rate":100.,"regen_delay":{"damage":0.,"downed":0.},"resistance":{"physical":{"min":0.,"max":0.}},"absorption":{"physical":{"min":1.,"max":1.}}}]);
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[1]["shield_before"], 525.);
    assert_eq!(shots(&r)[1]["shield_faces"][0]["current_hp"], 2500.);
}
#[test]
fn sourced_bubble_and_quadrant_override_remain_distinct() {
    let (mut d, mut s) = quadrant_fixture();
    d.ships[0]["shield"]["face_type"] = json!("Bubble");
    let r = simulate(&d, &s);
    assert_eq!(r["shield_initial"], 10000.);
    assert_eq!(r["shield_face"], "BUBBLE");
    s.simulation["shield_layout"] = json!("QUADRANT");
    let r = simulate(&d, &s);
    assert_eq!(r["shield_initial"], 2500.);
}
#[test]
fn face_health_fraction_controls_resistance_and_reference_depletion() {
    use crate::combat::{CombatRuleset, Ruleset410};
    let (mut d, mut s) = quadrant_fixture();
    s.simulation["shield_face_health"] = json!({"AFT":0.5});
    d.ships[0]["shield"]["resistance"]["physical"] = json!({"minimum":0.,"maximum":0.5});
    let r = Ruleset410.calculate(&d, &s).unwrap();
    assert_eq!(shots(&r.simulation)[0]["shield_before"], 1250.);
    assert_eq!(shots(&r.simulation)[0]["shield_resisted"], 1000.);
    assert!((r.shield_seconds.value.unwrap() - 1250. / 3000.).abs() < 1e-8);
}

fn shield_lifecycle_fixture(plants: usize, shields: usize) -> (Dataset, Scenario) {
    let (mut d, mut s) = fixture();
    let gs:Vec<_>=(0..shields).map(|i|json!({"port_id":format!("shield{i}"),"max_health":10000./shields as f64,"regen_rate":100.,"regen_delay":{"damage":0.,"downed":2.},"resistance":{"physical":{"min":0.,"max":0.},"distortion":{"min":0.,"max":0.}},"absorption":{"physical":{"min":0.5,"max":0.5},"distortion":{"min":1.,"max":1.}}})).collect();
    let mut ports: Vec<_> = (0..plants)
        .map(|i| json!({"name":format!("plant{i}"),"type":"PowerPlant"}))
        .collect();
    ports.extend((0..shields).map(|i| json!({"name":format!("shield{i}"),"type":"Shield"})));
    d.ships[0]["ports"] = json!(ports);
    d.ships[0]["shield"]["hp"] = json!(10000.);
    d.ships[0]["shield"]["generators"] = json!(gs);
    s.shield = 1.;
    s.armor = 0.;
    s.groups[0].quantity = 1;
    s.groups[0].ammo_limit = Some(1);
    s.simulation = json!({"component_hp":100.,"seconds":10.,"shield_regeneration":true});
    (d, s)
}
#[test]
fn destroyed_generator_removes_its_remaining_shields_on_every_face() {
    let (mut d, mut s) = shield_lifecycle_fixture(1, 2);
    s.component_id = Some("shield0".into());
    d.ships[0]["shield"]["face_type"] = json!("Quadrant");
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(p["component_after"], 0.);
    assert_eq!(p["shield_after"], 250.);
    assert_eq!(p["shield_collapsed_hp"], 250.);
    assert_eq!(p["shield_damage"], 2000.);
    assert_eq!(p["shield_faces"][1]["current_hp"], 1250.);
    assert_eq!(p["shield_generators"][0]["online"], false);
    assert_eq!(p["shield_generators"][1]["online"], true);
    assert_eq!(r["shield_generators"][0]["current_hp"], 0.);
    assert_eq!(r["shield_operational_max"], 5000.);
}
#[test]
fn last_power_plant_destruction_collapses_all_faces_and_never_regenerates() {
    let (mut d, mut s) = shield_lifecycle_fixture(1, 2);
    s.component_id = Some("plant0".into());
    d.ships[0]["shield"]["face_type"] = json!("Quadrant");
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(p["shield_powered"], false);
    assert_eq!(p["shield_total_after"], 0.);
    assert!(r["shield_faces"]
        .as_array()
        .unwrap()
        .iter()
        .all(|f| f["current_hp"] == 0.));
    assert_eq!(r["shield_operational_max"], 0.);
    assert!(r["shield_operational_max"].as_f64().unwrap().is_sign_positive());
    assert_eq!(r["shield_generators"][0]["online"], false);
}
#[test]
fn another_active_power_plant_preserves_shields() {
    let (d, mut s) = shield_lifecycle_fixture(2, 1);
    s.component_id = Some("plant0".into());
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(p["component_after"], 0.);
    assert_eq!(p["shield_powered"], true);
    assert_eq!(p["shield_after"], 8000.);
    assert_eq!(p["shield_collapsed_hp"], 0.);
    assert_eq!(r["shield_operational_max"], 10000.);
}
#[test]
fn last_plant_shuts_shields_when_other_plants_already_offline() {
    let (d, mut s) = shield_lifecycle_fixture(2, 1);
    s.component_id = Some("plant0".into());
    s.simulation["component_states"] = json!({"plant1":"SHUTDOWN"});
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["shield_powered"], false);
    assert_eq!(shots(&r)[0]["shield_after"], 0.);
}
#[test]
fn offline_generators_do_not_swallow_or_resist_incoming_damage() {
    let (d, mut s) = shield_lifecycle_fixture(1, 2);
    s.component_id = Some("unrelated".into());
    s.simulation["component_states"] = json!({"shield0":"DESTROYED","shield1":"SHUTDOWN"});
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(p["shield_before"], 0.);
    assert_eq!(p["channels"][0]["leak"], 4000.);
    assert_eq!(p["shield_damage"], 0.);
}
fn distortion_system_fixture(target: &str) -> (Dataset, Scenario) {
    let (mut d, mut s) = shield_lifecycle_fixture(1, 1);
    s.component_id = Some(target.into());
    s.shield = 0.;
    d.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["physical"] = json!(0.);
    d.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["distortion"] = json!(200.);
    d.weapons[0]["ammunition"]["explosion_radius"] = json!({"min":20.,"max":30.});
    s.simulation["distortion_surface_distance"] = json!(1.);
    s.simulation["component_distortion"] = json!({"max":100.,"decay_rate":100.,"decay_delay":0.,"shutdown_time":2.,"recovery_ratio":0.});
    s.simulation["shield_regeneration"] = json!(true);
    (d, s)
}
#[test]
fn distortion_generator_shutdown_removes_other_faces_and_recovers_from_zero() {
    let (mut d, mut s) = distortion_system_fixture("shield0");
    d.ships[0]["shield"]["face_type"] = json!("Quadrant");
    s.simulation["shield_face_health"] = json!({"FRONT":0.,"AFT":1.,"PORT":1.,"STARBOARD":1.});
    let r = simulate(&d, &s);
    let p = &shots(&r)[0];
    assert_eq!(p["distortion_shutdown"], true);
    assert_eq!(p["component_after"], 100.);
    assert_eq!(p["shield_total_after"], 0.);
    assert_eq!(r["shield_generators"][0]["online"], true);
    // Recovers at t=2, downed delay=2, six seconds of 100 HP/s whole-system regen.
    assert_eq!(r["shield_generators"][0]["current_hp"], 600.);
}
#[test]
fn distortion_last_plant_shutdown_collapses_shields_until_recovery() {
    let (d, s) = distortion_system_fixture("plant0");
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["shield_powered"], false);
    assert_eq!(r["shield_powered"], true);
    assert_eq!(r["shield_generators"][0]["current_hp"], 600.);
}
#[test]
fn physical_disable_threshold_also_stops_last_power_plant() {
    let (d, mut s) = shield_lifecycle_fixture(1, 1);
    s.component_id = Some("plant0".into());
    s.simulation["component_hp"] = json!(3000.);
    s.simulation["disable_at_hp"] = json!(1000.);
    let r = simulate(&d, &s);
    assert_eq!(shots(&r)[0]["component_after"], 1000.);
    assert_eq!(shots(&r)[0]["shield_after"], 0.);
    assert_eq!(r["shield_operational_max"], 0.);
}

#[test]
fn destroyed_generator_stays_off_on_following_shots_and_reference_respects_initial_states() {
    let (mut d, mut s) = shield_lifecycle_fixture(1, 2);
    s.component_id = Some("shield0".into());
    s.groups[0].quantity = 2;
    d.ships[0]["parts"] = json!([{"name":"Body","damage_max":100000.,"children":[]}]);
    s.simulation["impact_part"] = json!("structure:Body");
    let r = simulate(&d, &s);
    assert_eq!(shots(&r).len(), 2);
    assert_eq!(r["shots_required"], 1);
    assert_eq!(shots(&r)[1]["shield_before"], 4000.);
    assert_eq!(shots(&r)[1]["shield_after"], 2000.);
    assert_eq!(shots(&r)[1]["channels"][0]["absorbed"], 2000.);
    assert_eq!(shots(&r)[1]["shield_generators"][0]["online"], false);
    s.simulation["component_states"] = json!({"plant0":"SHUTDOWN"});
    use crate::combat::{CombatRuleset, Ruleset410};
    let reference = Ruleset410.calculate(&d, &s).unwrap();
    assert_eq!(reference.shield_seconds.value, Some(0.));
    assert_eq!(reference.leakage.value, Some(8000.));
    assert_eq!(reference.simulation["shield_initial"], 0.);
}

#[test]
fn size_nine_torpedo_can_softkill_fully_armored_hull_on_first_hit() {
    let (mut d, mut s) = structural_fixture("CRITICAL", 10000.);
    s.armor = 1.; s.groups[0].quantity=1;
    d.ships[0]["armor"]["damage_multiplier"]["physical"]=json!(0.75);
    let w=crate::weapons::bundled_ordnance("4.10.1-LIVE.12660092").into_iter().find(|w|w["class_name"]=="MISL_S09_CS_TALN_Argos").unwrap();
    s.groups[0].weapon_id=w["uuid"].as_str().unwrap().into();s.groups[0].ammo_limit=None;
    s.simulation["distortion_surface_distance"]=json!(0.);d.weapons=vec![w];
    let r=simulate(&d,&s);let first=&shots(&r)[0];
    assert!(first["hull_damage"].as_f64().unwrap()>=10000.);
    assert_eq!(first["structural_hp_after"],0.);assert_eq!(r["shots_to_structural_softkill"],1);
}
#[test]
fn boomtube_has_one_sourced_explosive_round_and_no_fabricated_reload() {
    let (mut d,mut s)=fixture();let w=crate::weapons::bundled_ordnance("4.10.1-LIVE.12660092").into_iter().find(|w|w["class_name"]=="none_special_ballistic_01").unwrap();
    s.groups[0].weapon_id=w["uuid"].as_str().unwrap().into();s.groups[0].quantity=1;s.groups[0].ammo_limit=None;s.armor=0.;s.simulation=json!({"seconds":60.,"component_hp":10000.,"target_classification":"EXTERIOR_COMPONENT","distortion_surface_distance":0.});d.weapons=vec![w];
    assert_eq!(d.weapons[0]["ordnance"]["explosion_radius"]["max"],1.5);assert_eq!(d.weapons[0]["ordnance"]["range"],2160.);
    let r=simulate(&d,&s);assert_eq!(shots(&r).len(),1);assert_eq!(shots(&r)[0]["raw"],41000.);assert_eq!(shots(&r)[0]["component_after"],0.);assert_eq!(r["shots_required"],1);
}

#[test]
fn gate_overview_shield_first_and_armor_health_change_results() {
    let (mut data,_) = fixture();
    data.ships[0]["armor"]["deflection"]["physical"] = json!(3000.);
    data.ships[0]["shield"]["hp"] = json!(10000.);
    let row = |shield,armor| crate::armor_gate::overview(&data,"s",shield,armor,"FRONT").unwrap()["rows"][0].clone();
    assert_eq!(row(0.,1.)["status"],"PASS");
    assert_eq!(row(1.,1.)["status"],"SHIELD_BLOCKED");
    assert_eq!(row(0.2,1.)["status"],"ARMOR_BLOCKED");
    assert_eq!(row(0.2,0.5)["status"],"PASS");
}
#[test]
fn gate_overview_exact_threshold_and_independent_weapon_state() {
    let (mut data,_) = fixture();
    data.ships[0]["armor"]["deflection"]["physical"] = json!(4000.);
    let mut other = data.weapons[0].clone(); other["uuid"]=json!("other"); data.weapons.push(other);
    let result=crate::armor_gate::overview(&data,"s",0.,1.,"FRONT").unwrap();
    assert_eq!(result["rows"][0]["status"],"ARMOR_BLOCKED");
    assert_eq!(result["rows"][1]["status"],"ARMOR_BLOCKED");
    let worn=crate::armor_gate::overview(&data,"s",0.,0.99,"FRONT").unwrap();
    assert_eq!(worn["rows"][0]["status"],"PASS");
}
#[test]
fn gate_overview_distortion_and_unknown_are_not_false_passes() {
    let (mut data,_) = fixture();
    data.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["physical"] = json!(0.);
    data.weapons[0]["vehicle_weapon"]["damage"]["alpha"]["distortion"] = json!(4000.);
    assert_eq!(crate::armor_gate::overview(&data,"s",0.,1.,"FRONT").unwrap()["rows"][0]["status"],"BYPASS");
    data.ships[0]["shield"]["hp"]=json!(10000.);
    assert_eq!(crate::armor_gate::overview(&data,"s",1.,1.,"FRONT").unwrap()["rows"][0]["status"],"SHIELD_BLOCKED");
    data.weapons[0]["vehicle_weapon"]["rpm"]=Value::Null;
    assert_eq!(crate::armor_gate::overview(&data,"s",0.,1.,"FRONT").unwrap()["rows"][0]["status"],"UNKNOWN");
}
#[test]
fn gate_overview_keeps_sourced_quadrants_and_beams_distinct() {
    let (mut data,_) = beam_fixture();data.ships[0]["shield"]["face_type"]=json!("Quadrant");data.ships[0]["shield"]["hp"]=json!(10000.);
    let result=crate::armor_gate::overview(&data,"s",0.5,1.,"AFT").unwrap();
    assert_eq!(result["shield_max"],2500.);assert_eq!(result["shield_hp"],1250.);assert_eq!(result["shield_face"],"AFT");assert_eq!(result["rows"][0]["status"],"CONTINUOUS");
    assert!(crate::armor_gate::overview(&data,"s",f64::NAN,1.,"AFT").is_err());
}

#[test]
fn ordnance_radius_never_grants_internal_component_penetration() {
    let (mut d,mut s)=structural_fixture("ORDINARY",100.);
    let w=crate::weapons::bundled_ordnance("4.10.1-LIVE.12660092").into_iter().find(|w|w["class_name"]=="none_special_ballistic_01").unwrap();
    s.groups[0].weapon_id=w["uuid"].as_str().unwrap().into(); s.groups[0].ammo_limit=None;
    s.path=Some(0.1);s.armor=0.;s.shield=0.;s.simulation["distortion_surface_distance"]=json!(0.1);d.weapons=vec![w];
    let r=simulate(&d,&s);let p=&shots(&r)[0];
    assert_eq!(p["reach"],false);assert_eq!(p["penetration"],0.);assert_eq!(p["component_damage"],0.);assert_eq!(p["component_after"],100000.);
    assert_eq!(p["structural_hp_after"],0.);assert!(p["structural_damage"].as_f64().unwrap()>0.);
    assert_eq!(p["blast_blocked_by_hull"],true);assert!(r["first_reach_projectile"].is_null());assert!(r["shots_required"].is_null());
}
#[test]
fn ordnance_exterior_damage_still_requires_an_unobstructed_in_radius_path() {
    let (mut d,mut s)=fixture();let w=crate::weapons::bundled_ordnance("4.10.1-LIVE.12660092").into_iter().find(|w|w["uuid"]==crate::weapons::ANIMUS).unwrap();
    s.groups[0].weapon_id=w["uuid"].as_str().unwrap().into();s.groups[0].quantity=1;s.groups[0].ammo_limit=Some(1);s.armor=0.;s.path=Some(0.);
    s.simulation=json!({"seconds":10.,"component_hp":10000.,"target_classification":"EXTERIOR_COMPONENT","distortion_surface_distance":0.});d.weapons=vec![w];
    let good=simulate(&d,&s);assert!(shots(&good)[0]["component_damage"].as_f64().unwrap()>0.);
    for key in ["path_obstructed","geometric_miss"] {s.simulation[key]=json!(true);let r=simulate(&d,&s);assert_eq!(shots(&r)[0]["component_damage"],0.);s.simulation[key]=json!(false);}
    s.simulation["distortion_surface_distance"]=json!(100.);assert_eq!(shots(&simulate(&d,&s))[0]["component_damage"],0.);
}

fn blast_fixture(critical:bool)->(Dataset,Scenario) {
 let (mut d,mut s)=structural_fixture("STRUCTURE",10000.);
 d.ships[0]["parts"][1]["damage_max"]=json!(1000.);
 if critical {d.ships[0]["damage_limits"]["before_destruction"]=json!([{"Name":"RightWing","HP":1000.}]);}
 let alpha=d.weapons[0]["vehicle_weapon"]["damage"]["alpha"].clone();
 d.weapons[0]["ordnance"]=json!({"kind":"Missile","range":1000.,"capacity":1,"projectile_offsets":[0.],"damage":{"alpha":alpha,"alpha_total":4000.},"explosion_radius":{"min":0.,"max":10.}});
 s.groups[0].quantity=2;s.groups[0].ammo_limit=Some(1);
 s.simulation["blast_hull_parts"]=json!([{"id":"structure:LeftWing","distance":0.,"visible":true},{"id":"structure:RightWing","distance":5.,"visible":true}]);(d,s)
}
#[test]
fn ordnance_records_all_hull_impacts_and_counts_the_selected_secondary_part_once() {
 let (d,mut s)=blast_fixture(false);s.component_id=Some("structure:RightWing".into());s.simulation["target_classification"]=json!("STRUCTURAL_PART");
 let r=simulate(&d,&s);let p=&shots(&r)[0];assert_eq!(p["hull_impacts"].as_array().unwrap().len(),2);
 assert_eq!(r["structural_parts"][0]["current_hp"],6000.);assert_eq!(r["structural_parts"][1]["current_hp"],0.);
 assert_eq!(r["shots_to_destroy_part"],1);assert_eq!(r["projectiles"],1);assert_eq!(r["target_state"],"DESTROYED");
 assert_eq!(p["selected_target_applied"],1000.);assert_eq!(p["effective_target_damage"],2000.);assert_eq!(p["total_hull_damage"],6000.);assert_eq!(p["total_hull_applied"],5000.);
}
#[test]
fn secondary_critical_hull_destruction_softkills_without_internal_component_damage() {
 let (d,s)=blast_fixture(true);let r=simulate(&d,&s);assert_eq!(r["shots_to_structural_softkill"],1);assert_eq!(r["projectiles"],1);
 assert_eq!(shots(&r)[0]["component_damage"],0.);assert_eq!(shots(&r)[0]["component_after"],100000.);
 assert_eq!(shots(&r)[0]["critical_part_destroyed"],true);
}
