//! Distortion is a recoverable electrical load, never durability damage.
use crate::models::number;
use serde_json::{json, Value};
pub fn area_factor(distance: Option<f64>, inner: Option<f64>, outer: Option<f64>) -> Option<f64> {
    let (d, r) = (distance?, outer?);
    if d < 0. || r < 0. {
        return None;
    }
    let inner = inner.unwrap_or(r).clamp(0., r);
    Some(if d > r {
        0.
    } else if d <= inner {
        1.
    } else if r > inner {
        (r - d) / (r - inner)
    } else {
        1.
    })
}
pub struct State {
    pub charge: f64,
    pub shutdown: bool,
    pub last_hit: f64,
    pub events: Vec<Value>,
    time: f64,
    max: Option<f64>,
    rate: Option<f64>,
    delay: Option<f64>,
    hold: Option<f64>,
    ratio: Option<f64>,
    until: Option<f64>,
}
impl State {
    pub fn new(source: &Value) -> Self {
        Self {
            charge: 0.,
            shutdown: false,
            last_hit: 0.,
            time: 0.,
            max: number(source, "/max").or_else(|| number(source, "/maximum")),
            rate: number(source, "/decay_rate"),
            delay: number(source, "/decay_delay"),
            hold: number(source, "/shutdown_time"),
            ratio: number(source, "/recovery_ratio"),
            until: None,
            events: vec![json!({"time":0.,"charge":0.,"shutdown":false,"event":"INITIAL"})],
        }
    }
    fn record(&mut self, time: f64, event: &str) {
        self.events
            .push(json!({"time":time,"charge":self.charge,"shutdown":self.shutdown,"event":event}));
    }
    pub fn advance(&mut self, time: f64) {
        let start = self
            .time
            .max(self.last_hit + self.delay.unwrap_or(f64::INFINITY));
        let charge = self.charge;
        let rate = self.rate.filter(|r| *r > 0.);
        let zero = rate.filter(|_| charge > 0.).map(|r| start + charge / r);
        let recovery = if self.shutdown {
            self.max
                .zip(self.ratio)
                .zip(self.until)
                .and_then(|((max, ratio), until)| {
                    let target = max * ratio.clamp(0., 1.);
                    if charge <= target {
                        Some(self.time.max(until))
                    } else {
                        rate.map(|r| (start + (charge - target) / r).max(until))
                    }
                })
        } else {
            None
        };
        if charge > 0. && rate.is_some() && start < time {
            self.record(start, "COOL_OFF_START");
        }
        let mut milestones = Vec::new();
        if let Some(t) = zero.filter(|t| *t <= time) {
            milestones.push((t, "COOLED_OFF"));
        }
        if let Some(t) = recovery.filter(|t| *t <= time) {
            milestones.push((t, "RECOVERED"));
        }
        milestones.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (t, event) in milestones {
            self.charge = rate
                .map(|r| (charge - r * (t - start).max(0.)).max(0.))
                .unwrap_or(charge);
            if event == "RECOVERED" {
                self.shutdown = false;
            }
            self.record(t, event);
        }
        self.charge = rate
            .map(|r| (charge - r * (time - start).max(0.)).max(0.))
            .unwrap_or(charge);
        self.time = time;
        self.record(time, "STATE");
    }
    pub fn hit(&mut self, damage: f64, time: f64) {
        if damage <= 0. {
            return;
        }
        self.charge += damage;
        self.last_hit = time;
        if !self.shutdown && self.max.is_some_and(|m| m > 0. && self.charge >= m) {
            self.shutdown = true;
            self.until = self.hold.map(|h| time + h.max(0.));
            self.record(time, "SHUTDOWN");
        }
        self.record(time, "HIT");
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cooloff_waits_for_last_hit_delay_and_decay() {
        let mut s = State::new(
            &json!({"max":1000.,"decay_rate":100.,"decay_delay":3.,"shutdown_time":8.,"recovery_ratio":0.}),
        );
        s.hit(400., 0.);
        s.advance(2.);
        assert_eq!(s.charge, 400.);
        s.hit(400., 2.);
        s.advance(6.);
        assert_eq!(s.charge, 700.);
    }
    #[test]
    fn exact_threshold_shutdown_and_recovery_ratio() {
        let mut s = State::new(
            &json!({"max":1000.,"decay_rate":100.,"decay_delay":1.,"shutdown_time":2.,"recovery_ratio":0.5}),
        );
        s.hit(1000., 0.);
        assert!(s.shutdown);
        s.advance(5.);
        assert!(s.shutdown);
        s.advance(6.);
        assert!(!s.shutdown);
        assert_eq!(s.charge, 500.);
    }
    #[test]
    fn incomplete_recovery_source_does_not_invent_reactivation() {
        let mut s = State::new(&json!({"max":1000.,"decay_rate":100.,"decay_delay":0.}));
        s.hit(1000., 0.);
        s.advance(20.);
        assert_eq!(s.charge, 0.);
        assert!(s.shutdown);
    }
    #[test]
    fn area_boundary_and_estimated_outer_falloff() {
        assert_eq!(area_factor(Some(20.), Some(20.), Some(25.)), Some(1.));
        assert_eq!(area_factor(Some(22.5), Some(20.), Some(25.)), Some(0.5));
        assert_eq!(area_factor(Some(26.), Some(20.), Some(25.)), Some(0.));
        assert_eq!(area_factor(None, None, Some(25.)), None);
    }
}
