//! Files and folders a prompt of a remote session attaches that are not images (spreadsheets, PDFs, logs, a folder of
//! exports): copied into `.hunt/attachments/` of the session's worktree, because the session's VM does not see this
//! Mac's disk. The file sync leaves `.hunt/` out, so the VM gets the attachments a prompt names just before the prompt
//! (`named_in`). A local session reads a dropped path where it is and copies nothing.

use std::path::{Path, PathBuf};

/// The worktree-relative folder that holds the attached files.
pub const ATTACHMENTS_DIR: &str = ".hunt/attachments";

/// The folders an attached folder is copied without, at any depth.
const SKIPPED_FOLDERS: [&str; 2] = [".git", "node_modules"];

/// Copies the regular files and the folders among `paths` (absolute) into `.hunt/attachments/` of `worktree` and
/// returns their worktree-relative paths, in order; missing paths and folders without a file are left out. A folder
/// is copied with the files below it (`files_below`); a file counts as the one file at the empty path below itself. A name taken by other content gets a number (`report-2.xlsx`);
/// a file or folder with the same content as the one there reuses it.
pub fn attach(worktree: &Path, paths: &[String]) -> Result<Vec<String>, String> {
    let folder = worktree.join(ATTACHMENTS_DIR);
    let mut attached = Vec::new();
    for path in paths {
        let source = Path::new(path);
        let Some(name) = source.file_name().and_then(|name| name.to_str()) else { continue };
        let files = if source.is_file() { vec![PathBuf::new()] } else { files_below(source) };
        if files.is_empty() {
            continue;
        }
        let target_name = free_name(&folder, name, |candidate| !exists(candidate) || has_same_files(source, candidate, &files));
        let target = folder.join(&target_name);
        if !exists(&target) {
            for file in &files {
                let (from, to) = (below(source, file), below(&target, file));
                let parent = to.parent().unwrap_or(&folder);
                std::fs::create_dir_all(parent).map_err(|error| format!("failed to create {}: {error}", parent.display()))?;
                std::fs::copy(&from, &to).map_err(|error| format!("failed to copy {} into the worktree: {error}", from.display()))?;
            }
        }
        attached.push(format!("{ATTACHMENTS_DIR}/{target_name}"));
    }
    Ok(attached)
}

/// The worktree-relative paths of the attached files of `worktree` that `text` names, those below an attached folder
/// it names included.
pub fn named_in(worktree: &Path, text: &str) -> Vec<String> {
    let Ok(entries) = std::fs::read_dir(worktree.join(ATTACHMENTS_DIR)) else { return Vec::new() };
    let mut named: Vec<String> = entries
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| Some((entry.path(), format!("{ATTACHMENTS_DIR}/{}", entry.file_name().to_str()?))))
        .filter(|(_, path)| text.contains(path.as_str()))
        .flat_map(|(entry, path)| {
            if entry.is_file() {
                return vec![path];
            }
            files_below(&entry).iter().filter_map(|file| Some(format!("{path}/{}", file.to_str()?))).collect()
        })
        .collect();
    named.sort();
    named
}

/// The regular files below `folder`, relative to it and sorted; symlinks and the `SKIPPED_FOLDERS` are left out.
fn files_below(folder: &Path) -> Vec<PathBuf> {
    fn collect(folder: &Path, relative: &Path, files: &mut Vec<PathBuf>) {
        let Ok(entries) = std::fs::read_dir(folder.join(relative)) else { return };
        for entry in entries.filter_map(|entry| entry.ok()) {
            let Ok(file_type) = entry.file_type() else { continue };
            let path = relative.join(entry.file_name());
            if file_type.is_file() {
                files.push(path);
            } else if file_type.is_dir() && !SKIPPED_FOLDERS.iter().any(|skipped| entry.file_name() == *skipped) {
                collect(folder, &path, files);
            }
        }
    }
    let mut files = Vec::new();
    collect(folder, Path::new(""), &mut files);
    files.sort();
    files
}

/// The path of `file` below `root`; `root` itself for the empty path an attached file has as its one file.
fn below(root: &Path, file: &Path) -> PathBuf {
    if file.as_os_str().is_empty() { root.to_path_buf() } else { root.join(file) }
}

/// Whether anything is at `path`, a dangling symlink included.
fn exists(path: &Path) -> bool {
    path.symlink_metadata().is_ok()
}

/// Whether `target` holds exactly the `files` of `source` (relative to both) with the same content.
fn has_same_files(source: &Path, target: &Path, files: &[PathBuf]) -> bool {
    let is_same_kind = if source.is_file() { target.is_file() } else { target.is_dir() && files_below(target) == files };
    is_same_kind && files.iter().all(|file| matches!((std::fs::read(below(source, file)), std::fs::read(below(target, file))), (Ok(from), Ok(to)) if from == to))
}

/// The name in `folder` for an attachment `name`: `name` itself while the path there `fits` (it is free or holds the
/// same content), else the first fitting `<stem>-<n>.<extension>` from 2 on.
fn free_name(folder: &Path, name: &str, fits: impl Fn(&Path) -> bool) -> String {
    if fits(&folder.join(name)) {
        return name.to_string();
    }
    let path = Path::new(name);
    let stem = path.file_stem().and_then(|stem| stem.to_str()).unwrap_or(name);
    let extension = path.extension().and_then(|extension| extension.to_str()).map(|extension| format!(".{extension}")).unwrap_or_default();
    let mut number = 2;
    loop {
        let candidate = format!("{stem}-{number}{extension}");
        if fits(&folder.join(&candidate)) {
            return candidate;
        }
        number += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn attach_copies_files_and_skips_empty_folders_and_missing_ones() {
        let source = tempfile::tempdir().unwrap();
        let worktree = tempfile::tempdir().unwrap();
        let sheet = source.path().join("Nacht 0126.xlsx");
        std::fs::write(&sheet, [1u8, 2, 3]).unwrap();
        let empty = source.path().join("empty");
        std::fs::create_dir_all(empty.join("nested")).unwrap();
        let paths: Vec<String> = [empty, source.path().join("gone.csv"), sheet.clone()].iter().map(|path| path.to_string_lossy().into_owned()).collect();

        let attached = attach(worktree.path(), &paths).unwrap();

        assert_eq!(attached, vec![".hunt/attachments/Nacht 0126.xlsx".to_string()]);
        assert_eq!(std::fs::read(worktree.path().join(&attached[0])).unwrap(), vec![1u8, 2, 3]);
    }

    #[test]
    fn attach_reuses_equal_content_and_numbers_other_content() {
        let source = tempfile::tempdir().unwrap();
        let worktree = tempfile::tempdir().unwrap();
        let first = source.path().join("a").join("report.csv");
        let second = source.path().join("b").join("report.csv");
        std::fs::create_dir_all(first.parent().unwrap()).unwrap();
        std::fs::create_dir_all(second.parent().unwrap()).unwrap();
        std::fs::write(&first, "1").unwrap();
        std::fs::write(&second, "2").unwrap();
        let paths = |path: &Path| vec![path.to_string_lossy().into_owned()];

        assert_eq!(attach(worktree.path(), &paths(&first)).unwrap(), vec![".hunt/attachments/report.csv".to_string()]);
        assert_eq!(attach(worktree.path(), &paths(&second)).unwrap(), vec![".hunt/attachments/report-2.csv".to_string()]);
        assert_eq!(attach(worktree.path(), &paths(&first)).unwrap(), vec![".hunt/attachments/report.csv".to_string()]);
        assert_eq!(std::fs::read_to_string(worktree.path().join(".hunt/attachments/report-2.csv")).unwrap(), "2");
    }

    #[test]
    fn attach_copies_a_folder_with_its_files_and_numbers_other_content() {
        let source = tempfile::tempdir().unwrap();
        let worktree = tempfile::tempdir().unwrap();
        let exports = source.path().join("exports");
        for file in ["a.csv", "2026/b.csv", "node_modules/pkg/index.js", ".git/HEAD"] {
            std::fs::create_dir_all(exports.join(file).parent().unwrap()).unwrap();
            std::fs::write(exports.join(file), file).unwrap();
        }
        let paths = vec![exports.to_string_lossy().into_owned()];

        assert_eq!(attach(worktree.path(), &paths).unwrap(), vec![".hunt/attachments/exports".to_string()]);
        let copy = worktree.path().join(".hunt/attachments/exports");
        assert_eq!(files_below(&copy), vec![PathBuf::from("2026/b.csv"), PathBuf::from("a.csv")]);
        assert_eq!(std::fs::read_to_string(copy.join("2026/b.csv")).unwrap(), "2026/b.csv");
        assert!(!copy.join("node_modules").exists() && !copy.join(".git").exists());

        assert_eq!(attach(worktree.path(), &paths).unwrap(), vec![".hunt/attachments/exports".to_string()]);
        std::fs::write(exports.join("a.csv"), "changed").unwrap();
        assert_eq!(attach(worktree.path(), &paths).unwrap(), vec![".hunt/attachments/exports-2".to_string()]);
        assert_eq!(std::fs::read_to_string(worktree.path().join(".hunt/attachments/exports-2/a.csv")).unwrap(), "changed");
    }

    #[test]
    fn named_in_lists_the_files_of_a_folder_a_text_mentions() {
        let worktree = tempfile::tempdir().unwrap();
        let folder = worktree.path().join(ATTACHMENTS_DIR);
        std::fs::create_dir_all(folder.join("exports/2026")).unwrap();
        std::fs::create_dir_all(folder.join("other")).unwrap();
        for name in ["exports/a.csv", "exports/2026/b.csv", "other/c.csv"] {
            std::fs::write(folder.join(name), "x").unwrap();
        }

        let named = named_in(worktree.path(), "see `/home/agent/app/.hunt/attachments/exports`");

        assert_eq!(named, vec![".hunt/attachments/exports/2026/b.csv".to_string(), ".hunt/attachments/exports/a.csv".to_string()]);
    }

    #[test]
    fn named_in_finds_the_attachments_a_text_mentions() {
        let worktree = tempfile::tempdir().unwrap();
        let folder = worktree.path().join(ATTACHMENTS_DIR);
        std::fs::create_dir_all(&folder).unwrap();
        for name in ["costs.xlsx", "night.xlsx", "old.pdf"] {
            std::fs::write(folder.join(name), "x").unwrap();
        }

        let named = named_in(worktree.path(), "compare `/home/agent/app/.hunt/attachments/night.xlsx` and .hunt/attachments/costs.xlsx");

        assert_eq!(named, vec![".hunt/attachments/costs.xlsx".to_string(), ".hunt/attachments/night.xlsx".to_string()]);
        assert!(named_in(&worktree.path().join("missing"), "anything").is_empty());
    }
}
