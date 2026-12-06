use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Serialize)]
pub struct AppError {
    pub code: String,
    pub message: String,
}
impl AppError {
    pub fn new(code: &str, msg: impl ToString) -> Self {
        Self {
            code: code.into(),
            message: msg.to_string(),
        }
    }
}
impl<E: std::error::Error> From<E> for AppError {
    fn from(e: E) -> Self {
        Self::new("IO_OR_DATA", e)
    }
}
pub type Result<T> = std::result::Result<T, AppError>;
#[derive(Clone, Serialize, Deserialize)]
pub struct Dataset {
    pub build: String,
    pub channel: String,
    pub refreshed: String,
    pub weapons: Vec<Value>,
    pub ships: Vec<Value>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Group {
    pub weapon_id: String,
    pub quantity: u32,
    pub mode: String,
    pub ammo_limit: Option<u32>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Scenario {
    #[serde(default)]
    pub simulation: Value,
    pub build: String,
    pub groups: Vec<Group>,
    pub ship_id: String,
    pub component_id: Option<String>,
    pub shield: f64,
    pub armor: f64,
    pub distance: f64,
    pub path: Option<f64>,
}
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Metric {
    pub value: Option<f64>,
    pub status: String,
    pub note: String,
}
impl Metric {
    pub fn new(v: Option<f64>, status: &str, note: &str) -> Self {
        Self {
            value: v.filter(|x| x.is_finite()),
            status: if v.is_some() {
                status
            } else {
                "DATA INCOMPLETE"
            }
            .into(),
            note: note.into(),
        }
    }
}
#[derive(Serialize, Debug, Clone)]
pub struct GroupResult {
    pub weapon_id: String,
    pub quantity: u32,
    pub alpha: Metric,
    pub dps: Metric,
    pub shield_dps: Metric,
    pub leakage: Metric,
    pub armor_dps: Metric,
    pub threshold: Metric,
    pub deflection: String,
    pub penetration: Metric,
    pub component_dps: Metric,
    pub component_hit: Metric,
    pub ammunition_seconds: Metric,
}
#[derive(Serialize, Debug, Clone)]
pub struct Calculation {
    pub simulation: Value,
    pub groups: Vec<GroupResult>,
    pub dps: Metric,
    pub shield_dps: Metric,
    pub leakage: Metric,
    pub shield_seconds: Metric,
    pub armor_dps: Metric,
    pub armor_seconds: Metric,
    pub component_dps: Metric,
    pub disable_seconds: Metric,
    pub warnings: Vec<String>,
}
pub fn number(v: &Value, p: &str) -> Option<f64> {
    v.pointer(p)
        .and_then(Value::as_f64)
        .filter(|x| x.is_finite())
}
