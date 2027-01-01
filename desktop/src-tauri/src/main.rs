#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

// Street Brawl Maker desktop shell. Beyond showing the game, this native
// backend exports the current project as a standalone Windows game: it writes
// the project document next to a copy of this executable, and when a copy is
// launched with that `game-data.json` beside it, the game boots straight into
// the brawl with the exported project loaded.

use std::fs;
use std::path::{Path, PathBuf};
use tauri::State;

/// The exported project document found beside this executable, if any.
struct ExportedGame(Option<String>);

/// A safe file name for the exported game: no path separators or characters
/// Windows forbids in file names, never empty.
fn sanitize_name(name: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Type a name for the exported game.".to_string());
    }
    if trimmed.chars().count() > 48 {
        return Err("That name is too long (48 characters at most).".to_string());
    }
    let cleaned: String = trimmed
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let cleaned = cleaned.trim().trim_matches('.').to_string();
    if cleaned.is_empty() {
        return Err("Type a name for the exported game.".to_string());
    }
    Ok(cleaned)
}

/// Where exported games are written: Documents\Street Brawl Maker Exports
/// when a documents folder exists, otherwise beside this app.
fn exports_root() -> PathBuf {
    if let Ok(profile) = std::env::var("USERPROFILE") {
        let docs = Path::new(&profile).join("Documents");
        if docs.is_dir() {
            return docs.join("Street Brawl Maker Exports");
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        let docs = Path::new(&home).join("Documents");
        if docs.is_dir() {
            return docs.join("Street Brawl Maker Exports");
        }
        return Path::new(&home).join("Street Brawl Maker Exports");
    }
    std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("Street Brawl Maker Exports")
}

/// First export step: check the name and create the game's own folder.
#[tauri::command]
fn export_game_prepare(name: String) -> Result<String, String> {
    let safe = sanitize_name(&name)?;
    let dir = exports_root().join(&safe);
    fs::create_dir_all(&dir).map_err(|e| format!("Could not create the export folder: {e}"))?;
    Ok(dir.to_string_lossy().to_string())
}

/// Second export step: write the exported project document beside the exe.
#[tauri::command]
fn export_game_write_data(dir: String, data: String) -> Result<(), String> {
    let dir = PathBuf::from(dir);
    if !dir.is_dir() {
        return Err("The export folder is missing.".to_string());
    }
    fs::write(dir.join("game-data.json"), data.as_bytes())
        .map_err(|e| format!("Could not write the game data: {e}"))
}

/// Final export step: copy this application to `<name>.exe` in the export
/// folder so the exported game runs offline with the same engine and code.
#[tauri::command]
fn export_game_finish(dir: String, name: String) -> Result<String, String> {
    let safe = sanitize_name(&name)?;
    let dir = PathBuf::from(dir);
    if !dir.is_dir() {
        return Err("The export folder is missing.".to_string());
    }
    let exe = std::env::current_exe()
        .map_err(|e| format!("Could not find the running application: {e}"))?;
    let out = dir.join(format!("{safe}.exe"));
    fs::copy(&exe, &out).map_err(|e| format!("Could not copy the game executable: {e}"))?;
    Ok(out.to_string_lossy().to_string())
}

/// The exported project this copy was launched with, or null in the editor app.
#[tauri::command]
fn get_exported_game(state: State<ExportedGame>) -> Option<String> {
    state.0.clone()
}

fn read_exported_game() -> Option<String> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    let data = dir.join("game-data.json");
    if !data.is_file() {
        return None;
    }
    fs::read_to_string(&data).ok()
}

fn main() {
    let exported = read_exported_game();
    tauri::Builder::default()
        .manage(ExportedGame(exported))
        .invoke_handler(tauri::generate_handler![
            get_exported_game,
            export_game_prepare,
            export_game_write_data,
            export_game_finish
        ])
        .run(tauri::generate_context!())
        .expect("error while running Street Brawl Maker");
}
