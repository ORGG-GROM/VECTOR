//! Shield energy belongs to an operational generator and requires an active power plant.
use crate::{models::*, shield_faces::Layout};
use serde_json::{json, Value};
pub struct System {
    pub pools: Vec<Vec<f64>>,
    pub last_hit: Vec<Vec<f64>>,
    pub enabled: Vec<bool>,
    pub events: Vec<Value>,
    pub powered: bool,
    ports: Vec<String>,
    plants: Vec<String>,
    selected: Option<String>,
    states: Value,
}
impl System {
    pub fn new(ship: &Value, scenario: &Scenario, faces: &Layout, generators: &[Value]) -> Self {
        let slots = crate::loadout::slots(ship);
        let shield_ports: Vec<_> = slots
            .iter()
            .filter(|(_, p)| p["type"] == "Shield")
            .map(|(id, _)| id.clone())
            .collect();
        let ports = generators
            .iter()
            .enumerate()
            .map(|(i, g)| {
                g["port_id"]
                    .as_str()
                    .map(str::to_owned)
                    .or_else(|| shield_ports.get(i).cloned())
                    .unwrap_or(format!("generator:{i}"))
            })
            .collect();
        Self {
            pools: faces
                .shares
                .iter()
                .zip(&faces.health)
                .map(|(a, h)| {
                    generators
                        .iter()
                        .map(|g| number(g, "/max_health").unwrap_or(0.) * a * h)
                        .collect()
                })
                .collect(),
            last_hit: vec![vec![0.; generators.len()]; faces.names.len()],
            enabled: vec![true; generators.len()],
            events: vec![],
            powered: true,
            ports,
            plants: slots
                .iter()
                .filter(|(_, p)| p["type"] == "PowerPlant")
                .map(|(id, _)| id.clone())
                .collect(),
            selected: scenario.component_id.clone(),
            states: scenario.simulation["component_states"].clone(),
        }
    }
    fn offline(&self, port: &str, selected_off: bool) -> bool {
        (selected_off
            && self
                .selected
                .as_deref()
                .is_some_and(|id| id.eq_ignore_ascii_case(port)))
            || self.states[port]
                .as_str()
                .is_some_and(|s| matches!(s, "DESTROYED" | "SHUTDOWN" | "DISABLED"))
    }
    pub fn sync(&mut self, time: f64, selected_off: bool, recovered_at: Option<f64>) -> f64 {
        self.powered =
            self.plants.is_empty() || self.plants.iter().any(|p| !self.offline(p, selected_off));
        let mut lost = 0.;
        for i in 0..self.ports.len() {
            let online = self.powered && !self.offline(&self.ports[i], selected_off);
            if online != self.enabled[i] {
                for face in 0..self.pools.len() {
                    lost += self.pools[face][i];
                    self.pools[face][i] = 0.;
                    self.last_hit[face][i] = if online {
                        recovered_at.unwrap_or(time)
                    } else {
                        time
                    };
                }
                self.events.push(json!({"time":if online {recovered_at.unwrap_or(time)}else{time},"port_id":self.ports[i],"state":if online {"ONLINE"}else{"OFFLINE"},"reason":if !self.powered {"ALL POWER PLANTS OFFLINE"}else if online {"COMPONENT RECOVERED"}else{"GENERATOR OFFLINE"}}));
                self.enabled[i] = online;
            }
        }
        lost
    }
    pub fn regenerate(
        &mut self,
        generators: &[Value],
        faces: &Layout,
        previous: f64,
        time: f64,
        enabled: bool,
    ) {
        if !enabled {
            return;
        }
        for face in 0..faces.names.len() {
            for (i, g) in generators.iter().enumerate() {
                if !self.enabled[i] {
                    continue;
                }
                let hp = &mut self.pools[face][i];
                let delay = number(
                    g,
                    if *hp == 0. {
                        "/regen_delay/downed"
                    } else {
                        "/regen_delay/damage"
                    },
                );
                if let (Some(delay), Some(rate)) = (delay, number(g, "/regen_rate")) {
                    let duration = (time - previous.max(self.last_hit[face][i] + delay)).max(0.);
                    *hp = (*hp + duration * rate * faces.shares[face])
                        .min(number(g, "/max_health").unwrap_or(0.) * faces.shares[face]);
                }
            }
        }
    }
    pub fn capacity(&self, generators: &[Value], share: f64) -> f64 {
        generators
            .iter()
            .enumerate()
            .filter(|(i, _)| self.enabled[*i])
            .map(|(_, g)| number(g, "/max_health").unwrap_or(0.) * share)
            .fold(0., |total, hp| total + hp)
    }
    pub fn snapshot(&self, generators: &[Value], faces: &Layout) -> Value {
        json!(faces.names.iter().enumerate().map(|(i,name)|json!({"face":name,"allocation":faces.shares[i],"max_hp":self.capacity(generators,faces.shares[i]),"installed_max_hp":faces.total*faces.shares[i],"current_hp":self.pools[i].iter().sum::<f64>(),"initial_hp":faces.total*faces.shares[i]*faces.health[i],"selected":i==faces.index})).collect::<Vec<_>>())
    }
    pub fn generators(&self) -> Value {
        json!(self.ports.iter().enumerate().map(|(i,p)|json!({"port_id":p,"online":self.enabled[i],"current_hp":self.pools.iter().map(|f|f[i]).sum::<f64>()})).collect::<Vec<_>>())
    }
}
