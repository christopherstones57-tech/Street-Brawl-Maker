# Street Brawl Maker

Version 0.2.0

A 2D side-scrolling beat 'em up with a built-in character animation editor. Play as Rex against a wave of street punks on a scrolling city block, or open the character editor to redraw both fighters, recolour their palettes and move their hitboxes and hurtboxes, then jump back in and play with the changes.

Everything runs client-side with no build step: plain HTML, CSS, ES modules and a vendored Phaser 4 runtime.

## Features

- **Playable street brawl** — a Final Fight-style street stage with one built-in fighter (Rex) and one built-in enemy type (the street punks). Move left and right, jump, punch, kick, flying kick and fire three limited special moves; clear all five punks to win or get knocked out and retry.
- **Hitboxes and hurtboxes** — attacks connect through editable hitbox and hurtbox rectangles; hits reduce health, cause knockback and can KO. The HUD shows health, special stocks, score and enemies remaining.
- **Controls** — on a touch screen, use the on-screen joystick and symbol buttons. On a keyboard: A/D or left/right to move, Space to jump, J to punch, K to kick, L for a flying kick, E for the special, P or Esc to pause.
- **Character animation editor** — open **Character Editor** from the title screen or the end screen (or press C). Both built-in characters are fully editable.
- **Indexed sheets** — each character uses a 256×512 sheet arranged as a 4×4 grid of 64×128 cells, with ten animation frames: Idle A/B, Step A/B, Jump, Punch, Kick, Flying Kick, Special and Hurt.
- **Pixel canvas** — paint, erase, flood fill and pick colours with 1px, 2px or 4px brushes. The canvas automatically zooms to fit portrait phones, tablets and desktop windows.
- **256-entry palettes** — every character has its own 256-slot indexed palette (slot 0 is transparent, the remaining 255 slots hold colours). Select any palette slot, then use the RGB sliders to swap its colour: every pixel using that index recolours immediately, and the result carries into play mode. New colours can be added up to the 256-entry limit.
- **Preview loop with onion skinning** — the preview panel loops the character's frames and can show a translucent ghost of the previous frame (Onion On/Off) to line up animation poses.
- **Draggable attack shapes** — the Punch, Kick, Flying Kick and Special frames have editable hitbox and hurtbox rectangles. Switch to Shapes mode, choose Hitbox or Hurtbox, drag a box to move it and drag its corner handle to resize it. Play mode reads the current shapes on every hit.
- **Edits carry into play** — returning from the editor relaunches the brawl with the edited frames, palettes and shapes. Edits stay in memory for the current session; persistent saving and project sharing are planned for a later milestone.

## Project layout

```
index.html                     App shell (Phaser is loaded from vendor/)
game.json                      Game metadata and version
styles/main.css                Page styling
src/main.js                    Phaser game configuration and scene list
src/combat.js                  Combat timing, damage and character-shape hit testing
src/characters/characterStore.js     Editable sheets, palettes, shapes and frame mapping
src/characters/characterRenderer.js  Indexed sheet rendering and runtime frame textures
src/art/characterArt.js        Code-drawn pixel art for the built-in fighters
src/art/stageArt.js            Code-drawn street, storefronts, sky and effects
src/entities/                  Fighter, Player and Enemy physics and state machines
src/scenes/BootScene.js        Builds textures and character sheets
src/scenes/BrawlScene.js       Side-scrolling brawl
src/scenes/HudScene.js         HUD, touch controls, title/end/pause overlays
src/scenes/EditorScene.js      Character animation editor
src/layout.js                  Responsive playfield and touch-band layout
scripts/check-syntax.mjs       Module syntax check used by CI
desktop/                       Tauri Windows wrapper (src-tauri: Rust shell and config)
.github/workflows/             CI: Windows exe, HTML5 zip, dist branch and GitHub release
vendor/                        Phaser 4 runtime and icon symbols (with licenses)
assets/icon.png                App icon
```

## Builds

- **Browser / HTML5:** zip `index.html`, `game.json`, `src/`, `styles/`, `vendor/` and `assets/` (with `index.html` at the root) and upload as an HTML5 build.
- **Windows `.exe`:** a small Tauri (WebView2) wrapper in `desktop/`. GitHub Actions builds a standalone `Street-Brawl-Maker-Windows.exe` and publishes it alongside `Street-Brawl-Maker-HTML5.zip` on the `dist` branch and to the GitHub release for version `0.2.0`.

To build the Windows exe locally, copy `index.html`, `game.json`, `src/`, `styles/`, `vendor/` and `assets/` into `desktop/app/`, run `npx tauri icon ../assets/icon.png` from `desktop/`, then `npm install` and `npm run build`; the exe lands in `desktop/src-tauri/target/release/`.
