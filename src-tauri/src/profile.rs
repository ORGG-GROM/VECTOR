use crate::models::*;
use serde_json::Value;
use std::{fs, path::{Path, PathBuf}};

fn copy_missing(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let name = entry.file_name();
        let name_text = name.to_string_lossy();
        if name_text.ends_with(".lock") || name_text == "LOCK" || name_text == "SingletonLock" { continue; }
        let destination = to.join(&name);
        if entry.file_type()?.is_symlink() { continue; }
        if entry.file_type()?.is_dir() { copy_missing(&entry.path(), &destination)?; }
        else if !destination.exists() { fs::copy(entry.path(), destination)?; }
    }
    Ok(())
}
pub fn migrate(legacy: &Path, root: &Path) -> Result<()> {
    fs::create_dir_all(root)?;
    if legacy != root && legacy.join("vector.sqlite").is_file() && !root.join("vector.sqlite").exists() {
        // Publish the database last, so an interrupted copy is retried on next launch.
        for entry in fs::read_dir(legacy)? {
            let entry = entry?;
            let name = entry.file_name();
            if name.to_string_lossy().starts_with("vector.sqlite") { continue; }
            let dest = root.join(name);
            if entry.file_type()?.is_symlink() { continue; }
            if entry.file_type()?.is_dir() { copy_missing(&entry.path(), &dest)?; }
            else if !dest.exists() { fs::copy(entry.path(), dest)?; }
        }
        let source = crate::data::connect(legacy)?;
        let temporary = root.join("migration.sqlite");
        if temporary.exists() { fs::remove_file(&temporary)?; }
        source.backup(rusqlite::DatabaseName::Main, &temporary, None)?;
        fs::rename(temporary, root.join("vector.sqlite"))?;
        fs::write(root.join("migration.txt"), format!("Migrated from {}\nThe original folder was retained.\n", legacy.display()))?;
    }
    Ok(())
}
pub fn root() -> Result<PathBuf> {
    if let Some(path) = std::env::var_os("VECTOR_DATA_DIR") {
        let root = PathBuf::from(path);
        fs::create_dir_all(&root)?;
        return Ok(root);
    }
    let root = PathBuf::from(std::env::var_os("LOCALAPPDATA").ok_or_else(|| AppError::new("PROFILE", "LOCALAPPDATA is unavailable"))?).join("VECTOR");
    let legacy = std::env::current_exe()?.parent().ok_or_else(|| AppError::new("PATH", "Executable directory unavailable"))?.join("data");
    migrate(&legacy, &root)?;
    Ok(root)
}
pub fn write_json(root: &Path, name: &str, value: &Value) -> Result<()> {
    static WRITE_LOCK:std::sync::Mutex<()>=std::sync::Mutex::new(());
    let _guard=WRITE_LOCK.lock().map_err(|_|AppError::new("PROFILE","Preference lock unavailable"))?;
    fs::create_dir_all(root)?;
    let target = root.join(name);
    let temp = root.join(format!("{name}.tmp"));
    fs::write(&temp, serde_json::to_vec_pretty(value)?)?;
    // Windows rename does not replace a destination. Keep the previous complete file
    // until the replacement is fully written and retain it as recovery material.
    let backup = root.join(format!("{name}.bak"));
    if target.exists() {
        if backup.exists() { fs::remove_file(&backup)?; }
        fs::rename(&target, &backup)?;
    }
    if let Err(e) = fs::rename(&temp, &target) {
        if backup.exists() { let _ = fs::rename(&backup, &target); }
        return Err(e.into());
    }
    Ok(())
}
pub fn read_json(root: &Path, name: &str) -> Result<Option<Value>> {
    for path in [root.join(name), root.join(format!("{name}.bak"))] {
        if path.is_file() { if let Ok(value) = serde_json::from_slice(&fs::read(path)?) { return Ok(Some(value)); } }
    }
    Ok(None)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migration_is_non_destructive_and_never_overwrites_an_existing_profile() {
        let base = std::env::temp_dir().join(format!("vector-profile-{}", std::process::id()));
        let legacy=base.join("legacy");let root=base.join("profile");
        let _=fs::remove_dir_all(&base);crate::data::seed(&legacy).unwrap();
        fs::create_dir_all(legacy.join("builds/test")).unwrap();fs::write(legacy.join("builds/test/model"),b"model").unwrap();
        fs::write(legacy.join("preferences.json"),b"{\"vector.test\":\"true\"}").unwrap();
        migrate(&legacy,&root).unwrap();assert_eq!(crate::data::load(&root).unwrap().build,crate::data::load(&legacy).unwrap().build);
        assert!(legacy.join("vector.sqlite").exists());assert!(root.join("builds/test/model").exists());
        fs::write(root.join("preferences.json"),b"{}").unwrap();migrate(&legacy,&root).unwrap();assert_eq!(fs::read(root.join("preferences.json")).unwrap(),b"{}");
        fs::remove_dir_all(base).unwrap();
    }
}
