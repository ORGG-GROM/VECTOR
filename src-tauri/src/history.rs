use crate::{data, models::*};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{collections::{BTreeMap, BTreeSet}, fs, path::Path};

#[derive(Clone, Serialize, Deserialize)]
pub struct Change {
    pub category: String, pub component_type: String, pub record: String,
    pub name: String, pub field: String, pub kind: String,
    pub before: Option<Value>, pub after: Option<Value>,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Report {
    pub id: String, pub created: String, pub from_build: String, pub to_build: String,
    pub note: String, pub changes: Vec<Change>,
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

fn ignored(key: &str, component: bool) -> bool {
    let k=key.to_ascii_lowercase();
    (component && k.contains("mass")) || matches!(k.as_str(),
        "uuid"|"version"|"source"|"source_kind"|"source_file"|"source_record"|"source_values"|
        "name"|"full_name"|"class_name"|"selection_name"|"description"|"manufacturer"|"tags"|"required_tags"|
        "port_tags"|"editable"|"flags"|"is_ai_only"|"is_npc_variant"|"is_base_variant"|"_type_"|
        "shutdown_time_source"|"alpha_basis")
}
fn flatten(value: &Value, path: &str, component: bool, out: &mut BTreeMap<String, Value>) {
    match value {
        Value::Object(map) => for (key,v) in map { if !ignored(key,component) {
            let equipment=component || matches!(key.as_str(),"ports"|"components"|"equipped_item"|"armor"|"shield");
            flatten(v,&format!("{path}/{key}"),equipment,out);
        }},
        Value::Array(values) => {
            let names:Vec<_>=values.iter().filter_map(|v|v["name"].as_str()).collect();
            let unique:BTreeSet<_>=names.iter().copied().collect();
            let named=names.len()==values.len() && unique.len()==values.len();
            for (i,v) in values.iter().enumerate() {
                let label=if named {v["name"].as_str().unwrap().to_string()} else {i.to_string()};
                flatten(v,&format!("{path}[{label}]"),component,out);
            }
        },
        Value::Null => {},
        _ => {out.insert(path.trim_start_matches('/').to_string(),value.clone());},
    }
}
fn identity(value: &Value) -> Option<String> {
    value["class_name"].as_str().filter(|s|!s.is_empty()).or_else(||value["uuid"].as_str()).map(str::to_string)
}
fn component_rows(root:&Path, build:&str) -> Result<Vec<Value>> {
    let c=data::connect(root)?;
    c.execute_batch("CREATE TABLE IF NOT EXISTS component_catalogue(build TEXT,id TEXT,json TEXT,PRIMARY KEY(build,id));")?;
    let mut q=c.prepare("SELECT json FROM component_catalogue WHERE build=?1")?;
    let rows=q.query_map([build],|r|r.get::<_,String>(0))?;
    rows.map(|r|Ok(serde_json::from_str(&r?)?)).collect()
}
fn rows(weapons:&[Value], ships:&[Value], components:&[Value]) -> BTreeMap<(String,String), Value> {
    let weapon_ids:BTreeSet<_>=weapons.iter().filter_map(identity).collect();
    let mut out=BTreeMap::new();
    for (category,list) in [("Weapon",weapons),("Vehicle",ships),("Component",components)] {
        for record in list {
            if let Some(id)=identity(record) {
                if category=="Component" && weapon_ids.contains(&id) {continue;}
                out.insert((category.to_string(),id),record.clone());
            }
        }
    }
    out
}
pub fn compare(old:&Dataset, old_components:&[Value], new:&Dataset, new_components:&[Value]) -> Report {
    let before=rows(&old.weapons,&old.ships,old_components);
    let after=rows(&new.weapons,&new.ships,new_components);
    let keys:BTreeSet<_>=before.keys().chain(after.keys()).cloned().collect();
    let mut changes=vec![];
    for (category,id) in keys {
        let key=(category.clone(),id.clone());let a=before.get(&key);let b=after.get(&key);
        let record=b.or(a).unwrap();let name=record["name"].as_str().unwrap_or(&id).to_string();
        let kind=record["type"].as_str().unwrap_or(&category).to_string();
        let mut aa=BTreeMap::new();let mut bb=BTreeMap::new();
        if let Some(v)=a {flatten(v,"",category!="Vehicle",&mut aa);}
        if let Some(v)=b {flatten(v,"",category!="Vehicle",&mut bb);}
        let fields:BTreeSet<_>=aa.keys().chain(bb.keys()).cloned().collect();
        for field in fields {
            if aa.get(&field)==bb.get(&field) {continue;}
            changes.push(Change{category:category.clone(),component_type:kind.clone(),record:id.clone(),name:name.clone(),field:field.clone(),kind:if a.is_none(){"Added"}else if b.is_none(){"Removed"}else{"Changed"}.into(),before:aa.get(&field).cloned(),after:bb.get(&field).cloned()});
        }
    }
    let time=std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default();
    Report{id:format!("{}-{}",time.as_secs(),time.subsec_nanos()),created:utc_time(time.as_secs()),from_build:old.build.clone(),to_build:new.build.clone(),note:if old.weapons.first().and_then(|w|w["source_kind"].as_str())!=new.weapons.first().and_then(|w|w["source_kind"].as_str()) {"Source changed: fields absent from the previous source are newly available, not necessarily game balance changes."} else {"Compared with the previous active snapshot. Component mass and source metadata are excluded."}.into(),changes}
}
pub fn prepare(root:&Path, new:&Dataset, components:&[Value]) -> Result<Report> {
    let old=data::load(root)?;
    if old.build.is_empty() {let mut report=compare(&old,&[],&old,&[]);report.from_build="No previous dataset".into();report.to_build=new.build.clone();report.note="First local scan established the baseline. No previous statistics exist to compare.".into();return Ok(report);}
    Ok(compare(&old,&component_rows(root,&old.build)?,new,components))
}
fn summary(root:&Path,r:&Report)->Value {
    let categories:BTreeSet<_>=r.changes.iter().map(|c|c.category.clone()).collect();
    let types:BTreeSet<_>=r.changes.iter().map(|c|c.component_type.clone()).collect();
    json!({"id":r.id,"created":r.created,"from_build":r.from_build,"to_build":r.to_build,"note":r.note,"count":r.changes.len(),"categories":categories,"types":types,"text_file":root.join("changes").join(format!("{}.txt",r.id)).display().to_string()})
}
pub fn export_pending(root:&Path) -> Result<()> {
    static EXPORT_LOCK:std::sync::Mutex<()>=std::sync::Mutex::new(());
    let _guard=EXPORT_LOCK.lock().map_err(|_|AppError::new("HISTORY","History lock unavailable"))?;
    let c=data::connect(root)?;
    let mut q=c.prepare("SELECT id FROM stat_change_reports ORDER BY id")?;
    let ids=q.query_map([],|r|r.get::<_,String>(0))?.collect::<std::result::Result<Vec<_>,_>>()?;
    let dir=root.join("changes");fs::create_dir_all(&dir)?;
    for id in ids {
        let json_path=dir.join(format!("{id}.json"));
        let txt_path=dir.join(format!("{id}.txt"));
        let summary_path=dir.join(format!("{id}.summary.json"));
        if json_path.exists() && txt_path.exists() && summary_path.exists() {continue;}
        let payload:String=c.query_row("SELECT json FROM stat_change_reports WHERE id=?1",[&id],|r|r.get(0))?;
        let report:Report=serde_json::from_str(&payload)?;
        if !txt_path.exists() {
            let mut text=format!("VECTOR STAT CHANGES\nCreated: {}\n{} -> {}\n{}\n{} changes\n\n",report.created,report.from_build,report.to_build,report.note,report.changes.len());
            for change in &report.changes {
                text.push_str(&format!("[{} / {}] {} ({})\n{}: {}\n{} -> {}\n\n",change.category,change.component_type,change.name,change.record,change.kind,change.field,change.before.as_ref().map(Value::to_string).unwrap_or("(absent)".into()),change.after.as_ref().map(Value::to_string).unwrap_or("(absent)".into())));
            }
            fs::write(txt_path.with_extension("txt.pending"),text)?;
            fs::rename(txt_path.with_extension("txt.pending"),txt_path)?;
        }
        if !json_path.exists() {fs::write(json_path.with_extension("json.pending"),payload)?;fs::rename(json_path.with_extension("json.pending"),json_path)?;}
        if !summary_path.exists() {fs::write(summary_path.with_extension("json.pending"),serde_json::to_vec(&summary(root,&report))?)?;fs::rename(summary_path.with_extension("json.pending"),summary_path)?;}
    }
    Ok(())
}
fn list_reports(root:&Path)->Result<Value> {
    export_pending(root)?;
    let mut reports=vec![];
    for entry in fs::read_dir(root.join("changes"))? {
        let path=entry?.path();if path.file_name().is_some_and(|x|x.to_string_lossy().ends_with(".summary.json")) {
            reports.push(serde_json::from_slice::<Value>(&fs::read(path)?)?);
        }
    }
    reports.sort_by(|a,b|b["id"].as_str().cmp(&a["id"].as_str()));
    Ok(json!({"cache_path":root.display().to_string(),"reports":reports}))
}
#[tauri::command]
pub async fn change_history(app:tauri::AppHandle) -> Result<Value> {
    use tauri::Manager;
    let root=app.state::<crate::State>().root.clone();
    tauri::async_runtime::spawn_blocking(move||list_reports(&root)).await.map_err(|e|AppError::new("HISTORY",e))?
}
fn filter_report(root:&Path,id:&str,category:&str,component_type:&str,search:&str,offset:usize)->Result<Value> {
    if id.is_empty() || !id.bytes().all(|b|b.is_ascii_digit()||b==b'-') {return Err(AppError::new("REPORT","Invalid report ID"));}
    let r:Report=serde_json::from_slice(&fs::read(root.join("changes").join(format!("{id}.json")))?)?;
    let search=search.to_lowercase();
    let filtered:Vec<_>=r.changes.iter().filter(|c|(category.is_empty()||c.category==category)&&(component_type.is_empty()||c.component_type==component_type)&&(search.is_empty()||format!("{} {} {}",c.name,c.record,c.field).to_lowercase().contains(&search))).collect();
    Ok(json!({"total":filtered.len(),"changes":filtered.into_iter().skip(offset).take(150).collect::<Vec<_>>()}))
}
#[tauri::command]
pub async fn stat_changes(app:tauri::AppHandle,id:String,category:String,component_type:String,search:String,offset:usize)->Result<Value> {
    use tauri::Manager;
    let root=app.state::<crate::State>().root.clone();
    tauri::async_runtime::spawn_blocking(move||filter_report(&root,&id,&category,&component_type,&search,offset)).await.map_err(|e|AppError::new("HISTORY",e))?
}
#[cfg(test)]
mod tests {
    use super::*;
    fn dataset(build:&str, hp:f64, mass:f64)->Dataset {Dataset{build:build.into(),channel:"live".into(),refreshed:"now".into(),weapons:vec![json!({"uuid":build,"class_name":"Gun","name":"Gun","version":build,"damage":hp})],ships:vec![json!({"uuid":build,"class_name":"Ship","name":"Ship","version":build,"mass":mass})]}}
    #[test]
    fn matches_classes_across_builds_and_excludes_only_component_mass() {
        let mut a=dataset("old",10.,100.);let mut b=dataset("new",20.,200.);
        a.weapons[0]["mass"]=json!(1.);b.weapons[0]["mass"]=json!(2.);
        a.ships[0]["ports"]=json!([{"name":"plant","equipped_item":{"mass":1.}}]);
        b.ships[0]["ports"]=json!([{"name":"plant","equipped_item":{"mass":2.}}]);
        let old=json!({"uuid":"old","class_name":"Plant","name":"Plant","type":"PowerPlant","mass":10.,"dimension":{"mass":5.},"durability":{"health":100.}});
        let mut new=old.clone();new["uuid"]=json!("new");new["mass"]=json!(20.);new["dimension"]["mass"]=json!(9.);new["durability"]["health"]=json!(200.);
        let r=compare(&a,&[old],&b,&[new]);
        assert_eq!(r.changes.len(),3);assert!(r.changes.iter().any(|c|c.category=="Vehicle"&&c.field=="mass"));assert!(!r.changes.iter().any(|c|c.category=="Component"&&c.field.contains("mass")));
    }
    #[test]
    fn reports_export_and_remain_readable_after_rollback() {
        let root=std::env::temp_dir().join(format!("vector-history-{}",std::process::id()));let _=fs::remove_dir_all(&root);
        let a=dataset("old",10.,100.);let b=dataset("new",20.,200.);data::activate(&root,&a).unwrap();
        let report=compare(&a,&[],&b,&[]);data::activate_with_report(&root,&b,None,Some(&report)).unwrap();export_pending(&root).unwrap();
        let text=fs::read_to_string(root.join("changes").join(format!("{}.txt",report.id))).unwrap();assert!(text.contains("10.0 -> 20.0"));
        assert_eq!(filter_report(&root,&report.id,"Weapon","","",0).unwrap()["total"],1);
        data::rollback(&root).unwrap();assert_eq!(list_reports(&root).unwrap()["reports"].as_array().unwrap().len(),1);
        assert!(filter_report(&root,"../bad","","","",0).is_err());fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn reordered_ports_do_not_look_like_stat_changes() {
        let mut a=dataset("old",10.,100.);a.ships[0]["ports"]=json!([{"name":"left","hp":10},{"name":"right","hp":20}]);let mut b=a.clone();b.ships[0]["ports"]=json!([{"name":"right","hp":20},{"name":"left","hp":10}]);assert!(compare(&a,&[],&b,&[]).changes.is_empty());
    }
}
