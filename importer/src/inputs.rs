use serde_json::Value;
use std::{
    fs,
    path::{Path, PathBuf},
};

pub fn archive_path(input: &str) -> PathBuf {
    let text = input.trim();
    let text = text
        .strip_prefix('"')
        .and_then(|s| s.strip_suffix('"'))
        .unwrap_or(text);
    let path = PathBuf::from(text);
    if path.is_dir() {
        path.join("Data.p4k")
    } else {
        path
    }
}

pub fn read_manifest(archive: &Path, build: &str) -> Result<Value, Box<dyn std::error::Error>> {
    let manifest = installation_manifest(archive)?;
    compatibility_mode(&manifest, build)?;
    Ok(manifest)
}

pub fn compatibility_mode(manifest: &Value, build: &str) -> Result<&'static str, Box<dyn std::error::Error>> {
    let change = manifest["Data"]["RequestedP4ChangeNum"].as_str().ok_or("Manifest changelist missing")?;
    if manifest["Data"]["Branch"].as_str().and_then(|b|b.strip_prefix("sc-alpha-")).is_some_and(|p|Some(p)!=build.split('-').next()) {
        return Err(format!("Installation patch differs from catalogue {build}. Update data for the selected installation; existing cached ships are retained.").into());
    }
    if manifest["Data"]["Tag"]=="public" && !build.contains("-LIVE.") {
        return Err("Installation is LIVE but catalogue channel differs".into());
    }
    if manifest["Data"]["Tag"].as_str().is_some_and(|t|t.eq_ignore_ascii_case("ptu") || t.eq_ignore_ascii_case("eptu")) && build.contains("-LIVE.") {
        return Err("Test-channel installation cannot use LIVE catalogue".into());
    }
    if build.rsplit('.').next() == Some(change) { return Ok("EXACT"); }
    Err(format!("Installation changelist {change} does not match catalogue {build}. Select this installation in DATA, check for updates, then read its local combat data. This rebuilds current statistics from Data.p4k; no older statistics are relabeled. Existing cached ships are retained.").into())
}

pub fn source_build(manifest: &Value, catalogue: &str) -> String {
    let change=manifest["Data"]["RequestedP4ChangeNum"].as_str().unwrap_or("unknown");
    let patch=manifest["Data"]["Branch"].as_str().and_then(|b|b.strip_prefix("sc-alpha-"));
    let tag=manifest["Data"]["Tag"].as_str().unwrap_or("");
    let channel=if tag=="public" {"LIVE"} else if tag.eq_ignore_ascii_case("ptu") {"PTU"} else if tag.eq_ignore_ascii_case("eptu") {"EPTU"} else {catalogue.split('-').nth(1).and_then(|s|s.split('.').next()).unwrap_or("UNKNOWN")};
    if let Some(patch)=patch { format!("{patch}-{channel}.{change}") }
    else { catalogue.to_string() }
}

pub fn installation_manifest(archive: &Path) -> Result<Value, Box<dyn std::error::Error>> {
    let info = fs::metadata(archive).map_err(|e| {
        format!(
            "Cannot access game archive '{}': {e}. Select the installed game's Data.p4k in Data.",
            archive.display()
        )
    })?;
    if !info.is_file() || info.len() == 0 {
        return Err(format!(
            "Game archive '{}' is not a non-empty file",
            archive.display()
        )
        .into());
    }
    let path = archive
        .parent()
        .ok_or("Archive parent missing")?
        .join("build_manifest.id");
    let bytes = fs::read(&path).map_err(|e| format!(
        "Cannot read game build manifest '{}': {e}. Select Data.p4k from a complete game installation containing build_manifest.id; repair that installation with the RSI Launcher if the manifest is missing. Import was stopped because its game build cannot be verified.", path.display()))?;
    let manifest: Value = serde_json::from_slice(&bytes)
        .map_err(|e| format!("Invalid game build manifest '{}': {e}", path.display()))?;
    let change = manifest["Data"]["RequestedP4ChangeNum"]
        .as_str()
        .ok_or_else(|| {
            format!(
                "Game build manifest '{}' has no RequestedP4ChangeNum",
                path.display()
            )
        })?;
    if change.is_empty() || !change.bytes().all(|c| c.is_ascii_digit()) {
        return Err("Game build manifest has an invalid changelist".into());
    }
    Ok(manifest)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn fixture(name: &str) -> PathBuf {
        let root =
            std::env::temp_dir().join(format!("vector-inputs-{}-{name}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        root
    }
    #[test]
    fn windows_copy_as_path_and_install_folder_resolve() {
        let root = fixture("quoted path");
        let archive = root.join("Data.p4k");
        fs::write(&archive, b"archive").unwrap();
        assert_eq!(
            archive_path(&format!("  \"{}\"  ", archive.display())),
            archive
        );
        assert_eq!(archive_path(root.to_str().unwrap()), archive);
    }
    #[test]
    fn missing_archive_error_names_the_input() {
        let archive = fixture("missing-archive").join("absent.p4k");
        let error = read_manifest(&archive, "4.10.1-LIVE.12660092")
            .unwrap_err()
            .to_string();
        assert!(error.contains("absent.p4k") && error.contains("Cannot access game archive"));
    }
    #[test]
    fn patch_mismatch_is_actionable_and_invalid_changelists_are_rejected() {
        let root = fixture("new-patch");
        let archive = root.join("Data.p4k");
        fs::write(&archive, b"archive").unwrap();
        fs::write(root.join("build_manifest.id"), br#"{"Data":{"RequestedP4ChangeNum":"12913470"}}"#).unwrap();
        let error = read_manifest(&archive, "4.10.2-LIVE.12881860").unwrap_err().to_string();
        assert!(error.contains("12913470") && error.contains("local combat data") && error.contains("cached ships"));
        assert!(read_manifest(&archive, "4.10.2-LIVE.12913470").is_ok());
        fs::write(root.join("build_manifest.id"), br#"{"Data":{"RequestedP4ChangeNum":"12913470bad"}}"#).unwrap();
        assert!(installation_manifest(&archive).is_err());
    }
    #[test]
    fn missing_manifest_is_actionable_and_never_bypasses_verification() {
        let archive = fixture("missing-manifest").join("Data.p4k");
        fs::write(&archive, b"archive").unwrap();
        let error = read_manifest(&archive, "4.10.1-LIVE.12660092")
            .unwrap_err()
            .to_string();
        assert!(error.contains("build_manifest.id") && error.contains("cannot be verified"));
    }
    #[test]
    fn valid_manifest_passes_but_suffix_collision_is_rejected() {
        let root = fixture("manifest");
        let archive = root.join("Data.p4k");
        fs::write(&archive, b"archive").unwrap();
        fs::write(
            root.join("build_manifest.id"),
            br#"{"Data":{"RequestedP4ChangeNum":"12660092"}}"#,
        )
        .unwrap();
        assert!(read_manifest(&archive, "4.10.1-LIVE.12660092").is_ok());
        assert!(read_manifest(&archive, "4.10.1-LIVE.112660092").is_err());
        fs::write(root.join("build_manifest.id"), b"broken").unwrap();
        assert!(
            read_manifest(&archive, "4.10.1-LIVE.12660092")
                .unwrap_err()
                .to_string()
                .contains("Invalid game build manifest")
        );
    }
    #[test]
    fn same_patch_hotfix_is_explicit_but_cross_patch_channel_and_reverse_are_blocked() {
        let mut m=serde_json::json!({"Data":{"RequestedP4ChangeNum":"12913470","Branch":"sc-alpha-4.10.2","Tag":"public","Config":"shipping"}});
        assert!(compatibility_mode(&m,"4.10.2-LIVE.12881860").is_err());
        assert_eq!(compatibility_mode(&m,"4.10.2-LIVE.12913470").unwrap(),"EXACT");
        assert_eq!(source_build(&m,"4.10.2-LIVE.12881860"),"4.10.2-LIVE.12913470");
        for build in ["4.10.1-LIVE.12660092","4.10.3-LIVE.12881860","4.10.2-LIVE.13000000","4.10.2-PTU.12881860","4.10.2-PTU.12913470"] {
            assert!(compatibility_mode(&m,build).is_err(),"{build}");
        }
        m["Data"]["Tag"]=serde_json::json!("ptu");
        assert!(compatibility_mode(&m,"4.10.2-LIVE.12881860").is_err());
        assert!(compatibility_mode(&m,"4.10.2-LIVE.12913470").is_err());
        m["Data"]["Tag"]=serde_json::json!("public");
        m["Data"]["Config"]=serde_json::json!("development");
        assert!(compatibility_mode(&m,"4.10.2-LIVE.12881860").is_err());
    }
}
