//! Build-exact local catalogue activation. No network statistics or version relabeling.
use crate::{data, models::*};
use serde_json::{Value, json};
use std::{
    fs,
    io::{BufRead, BufReader, Write},
    path::Path,
    process::{Command, Stdio},
};
use tauri::Emitter;
pub fn refresh(app: &tauri::AppHandle, root: &Path, input: &str) -> Result<Dataset> {
    let _guard = crate::local_import::IMPORT_LOCK
        .try_lock()
        .map_err(|_| AppError::new("IMPORT_BUSY", "Another catalogue or ship import is running"))?;
    let archive = crate::installation_inputs::archive_path(input);
    let manifest = crate::installation_inputs::installation_manifest(&archive)
        .map_err(|e| AppError::new("INSTALLATION", e.to_string()))?;
    let build = crate::installation_inputs::source_build(&manifest, "");
    if build.is_empty()
        || !build
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-_".contains(&b))
    {
        return Err(AppError::new("INVALID_BUILD", "Invalid installed build"));
    }
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| AppError::new("TIME", e))?
        .as_nanos();
    let stage = root
        .join("cache")
        .join(&build)
        .join(format!("local-scan-{stamp}"));
    fs::create_dir_all(&stage)?;
    let exe = std::env::current_exe()?
        .parent()
        .ok_or_else(|| AppError::new("PATH", "Executable folder missing"))?
        .join("vector-importer.exe");
    if !exe.is_file() {
        return Err(AppError::new(
            "IMPORTER",
            "Keep the updated vector-importer.exe beside VECTOR.exe",
        ));
    }
    let mut cmd = Command::new(exe);
    cmd.arg("--catalogue")
        .arg(&archive)
        .arg(&stage)
        .stdout(Stdio::null())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    let mut log = fs::File::create(stage.join("catalogue.log"))?;
    let mut child = cmd.spawn()?;
    let pipe = child
        .stderr
        .take()
        .ok_or_else(|| AppError::new("IMPORTER", "Missing catalogue output"))?;
    let mut tail = String::new();
    for line in BufReader::new(pipe).lines() {
        let line = match line {
            Ok(l) => l,
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(AppError::new("LOCAL_CATALOGUE", e));
            }
        };
        let _ = writeln!(log, "{line}");
        tail.push_str(&line);
        tail.push('\n');
        if tail.len() > 32000 {
            tail = tail
                .chars()
                .rev()
                .take(16000)
                .collect::<String>()
                .chars()
                .rev()
                .collect();
        }
        let _ = app.emit("catalogue-progress", json!({"message":line}));
    }
    let status = child.wait()?;
    if !status.success() {
        return Err(AppError::new(
            "LOCAL_CATALOGUE",
            format!(
                "Local catalogue extraction failed ({status}). {tail} Log: {}",
                stage.join("catalogue.log").display()
            ),
        ));
    }
    let payload: Value = serde_json::from_slice(&fs::read(stage.join("catalogue.json"))?)?;
    let mut d: Dataset = serde_json::from_value(payload["dataset"].clone())?;
    if d.build != build
        || payload["manifest"] != manifest
        || payload["source_kind"] != "LOCAL_DATACORE"
    {
        return Err(AppError::new(
            "INVALID_BUILD",
            "Extracted catalogue identity mismatch; active data retained",
        ));
    }
    let latest = crate::installation_inputs::installation_manifest(&archive)
        .map_err(|e| AppError::new("INSTALLATION", e.to_string()))?;
    if latest != manifest {
        return Err(AppError::new(
            "INSTALLATION_CHANGED",
            "Game changed during extraction; active data retained",
        ));
    }
    for w in &mut d.weapons {
        crate::weapons::normalize(w);
    }
    data::validate_refresh(&data::load(root)?, &d)?;
    let components = payload["components"]
        .as_array()
        .ok_or_else(|| AppError::new("LOCAL_CATALOGUE", "Component catalogue missing"))?;
    if components.is_empty()
        || components
            .iter()
            .any(|c| c["version"] != build || !c["uuid"].is_string())
    {
        return Err(AppError::new(
            "LOCAL_CATALOGUE",
            "Invalid component identities; active data retained",
        ));
    }
    let report=crate::history::prepare(root,&d,components)?;
    data::activate_with_report(root, &d, Some(components),Some(&report))?;
    if let Err(error)=crate::history::export_pending(root) {
        let _=app.emit("catalogue-progress",json!({"message":format!("Statistics activated; change-report export will retry when history opens: {}",error.message)}));
    }
    fs::write(
        stage.join("complete.json"),
        serde_json::to_vec_pretty(
            &json!({"build":build,"source_kind":"LOCAL_DATACORE","weapons":d.weapons.len(),"ships":d.ships.len(),"components":components.len()}),
        )?,
    )?;
    data::load(root)
}
