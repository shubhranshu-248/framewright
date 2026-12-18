//! Organisation policy: a `policy.json` that IT places on the machine. The
//! editor reads it once at start (`read_policy`) and locks the settings it
//! sets. The file is checked and trimmed in the editor; here it is only
//! found and read, with a size cap.

use std::path::{Path, PathBuf};

/// Larger files are ignored: a policy is a handful of keys.
const MAX_BYTES: u64 = 64 * 1024;

/// Where a policy may live, first match wins: the machine-wide folder
/// (`%ProgramData%\Framewright`), then beside the app's executable.
pub fn candidates(program_data: Option<&Path>, exe: Option<&Path>) -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(dir) = program_data {
        out.push(dir.join("Framewright").join("policy.json"));
    }
    if let Some(dir) = exe.and_then(Path::parent) {
        out.push(dir.join("policy.json"));
    }
    out
}

/// The first readable policy file's text, or an empty string when there is none.
pub fn read_first(paths: &[PathBuf]) -> String {
    for p in paths {
        let Ok(meta) = std::fs::metadata(p) else {
            continue;
        };
        if !meta.is_file() || meta.len() > MAX_BYTES {
            continue;
        }
        if let Ok(text) = std::fs::read_to_string(p) {
            return text;
        }
    }
    String::new()
}

#[tauri::command]
pub fn read_policy() -> String {
    let program_data = std::env::var_os("ProgramData").map(PathBuf::from);
    let exe = std::env::current_exe().ok();
    read_first(&candidates(program_data.as_deref(), exe.as_deref()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn machine_folder_comes_before_the_app_folder() {
        let c = candidates(
            Some(Path::new("/pd")),
            Some(Path::new("/apps/fw/Framewright.exe")),
        );
        assert_eq!(
            c,
            vec![
                PathBuf::from("/pd/Framewright/policy.json"),
                PathBuf::from("/apps/fw/policy.json")
            ]
        );
        assert!(candidates(None, None).is_empty());
    }

    #[test]
    fn reads_the_first_file_that_exists_and_skips_large_ones() {
        let dir = std::env::temp_dir().join(format!("fw-policy-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let big = dir.join("big.json");
        let small = dir.join("small.json");
        std::fs::write(&big, vec![b' '; (MAX_BYTES + 1) as usize]).unwrap();
        std::fs::write(&small, r#"{"crashReports":"off"}"#).unwrap();
        let missing = dir.join("missing.json");
        assert_eq!(
            read_first(&[missing.clone(), big, small]),
            r#"{"crashReports":"off"}"#
        );
        assert_eq!(read_first(&[missing]), "");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
