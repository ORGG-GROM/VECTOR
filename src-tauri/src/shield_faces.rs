use crate::models::*;
use serde_json::{json, Value};
pub const FACES: [&str; 4] = ["FRONT", "AFT", "PORT", "STARBOARD"];
pub fn bearing(direction: [f64; 3], impact: Option<[f64; 3]>) -> &'static str {
    let mut x = direction[0];
    let mut z = direction[2];
    if x.abs() + z.abs() < 1e-8 {
        if let Some(p) = impact {
            x = p[0];
            z = p[2];
        }
    }
    if z.abs() >= x.abs() {
        if z > 0. {
            "AFT"
        } else {
            "FRONT"
        }
    } else if x > 0. {
        "STARBOARD"
    } else {
        "PORT"
    }
}
fn vector(v: &Value) -> Option<[f64; 3]> {
    let a = v.as_array()?;
    if a.len() != 3 {
        return None;
    }
    Some([a[0].as_f64()?, a[1].as_f64()?, a[2].as_f64()?])
}
pub struct Layout {
    pub names: Vec<&'static str>,
    pub shares: Vec<f64>,
    pub health: Vec<f64>,
    pub index: usize,
    pub total: f64,
    pub automatic: bool,
}
impl Layout {
    pub fn new(ship: &Value, s: &Scenario) -> Self {
        let config = &s.simulation;
        let quad = match config["shield_layout"].as_str() {
            Some("QUADRANT") => true,
            Some("BUBBLE") => false,
            _ => ship["shield"]["face_type"] == "Quadrant",
        };
        let names = if quad { FACES.to_vec() } else { vec!["BUBBLE"] };
        let mut shares: Vec<f64> = names
            .iter()
            .map(|n| {
                number(config, &format!("/shield_allocations/{n}"))
                    .unwrap_or(1. / names.len() as f64)
                    .max(0.)
            })
            .collect();
        let sum: f64 = shares.iter().sum();
        if sum > 0. {
            for x in &mut shares {
                *x /= sum;
            }
        } else {
            shares.fill(1. / names.len() as f64);
        }
        let health = names
            .iter()
            .map(|n| {
                number(config, &format!("/shield_face_health/{n}"))
                    .unwrap_or(s.shield)
                    .clamp(0., 1.)
            })
            .collect();
        let direction = vector(&config["shield_direction"]);
        let automatic = direction.is_some();
        let face = direction
            .map(|d| bearing(d, vector(&config["shield_impact"])))
            .unwrap_or(config["shield_face"].as_str().unwrap_or("FRONT"));
        let index = names.iter().position(|n| *n == face).unwrap_or(0);
        Self {
            names,
            shares,
            health,
            index,
            total: number(ship, "/shield/hp").unwrap_or(0.),
            automatic,
        }
    }
    pub fn share(&self) -> f64 {
        self.shares[self.index]
    }
    pub fn fraction(&self) -> f64 {
        self.health[self.index]
    }
    pub fn initial_total(&self) -> f64 {
        self.total
            * self
                .shares
                .iter()
                .zip(&self.health)
                .map(|(w, h)| w * h)
                .sum::<f64>()
    }
    pub fn snapshot(&self, ship: &Value, active: f64, time: f64, regen: bool) -> Value {
        json!(self.names.iter().enumerate().map(|(i,name)|{
   let max=self.total*self.shares[i];
   let mut hp=max*self.health[i];
   if i==self.index {hp=active;}else if regen {
    if let Some(gs)=ship["shield"]["generators"].as_array(){ hp=gs.iter().map(|g|{
     let cap=number(g,"/max_health").unwrap_or(0.)*self.shares[i];
     let initial=cap*self.health[i];
     let delay=number(g,if initial==0.{"/regen_delay/downed"}else{"/regen_delay/damage"});
     delay.zip(number(g,"/regen_rate")).map(|(d,r)|(initial+(time-d).max(0.)*r*self.shares[i]).min(cap)).unwrap_or(initial)
    }).sum();}
   }
   json!({"face":name,"allocation":self.shares[i],"max_hp":max,"current_hp":hp,"initial_hp":max*self.health[i],"selected":i==self.index})
  }).collect::<Vec<_>>())
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ship_local_bearing_resolves_four_faces_and_vertical_impact() {
        assert_eq!(bearing([0., 0., -1.], None), "FRONT");
        assert_eq!(bearing([0., 0., 1.], None), "AFT");
        assert_eq!(bearing([-1., 0., 0.], None), "PORT");
        assert_eq!(bearing([1., 0., 0.], None), "STARBOARD");
        assert_eq!(bearing([0., 1., 0.], Some([0., 0., 5.])), "AFT");
    }
}
