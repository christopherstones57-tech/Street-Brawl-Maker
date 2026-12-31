# Street Brawl Maker

Version 0.13.0

A 2D side-scrolling beat 'em up with built-in character, prop and stage editors plus dynamic weather. Play as Rex against sixteen enemy types and five bosses, draw and recolour the smooth vector-painted fighters, edit the roadside buildings and street furniture, import PNG sprites or whole sprite sheets, create your own enemies, or build your own scrolling stage with parallax layers, placed props, solid obstacles, enemy waves and weather, then playtest it straight away.

Everything runs client-side with no build step: plain HTML, CSS, ES modules and a vendored Phaser 4 runtime.

## Features

- **Playable street brawl** — a Final Fight-style street stage with a built-in fighter (Rex), sixteen enemy types (from the street punk to the rival) and five bosses (King Titan, Madam Viper, Iron Jaw, Night Wolf and General Chaos). Move left and right and up and down across the street lane, jump, punch, kick, flying kick and fire three limited special moves; clear the stage's waves to win or get knocked out and retry. Enemies unlock as the stage goes on, and the last enemy of the final wave is a larger, tougher boss.
- **Better looking characters** — every built-in fighter is painted with smooth canvas shapes (gradients, tapered limbs, faces, hair, clothes and gear) at a supersampled resolution, then quantised into the editable 256-colour indexed sheet, so they look detailed rather than blocky pixel art.
- **Hitboxes and hurtboxes** — attacks connect through editable hitbox and hurtbox rectangles; hits reduce health, cause knockback and can KO. The HUD shows health, special stocks, score and enemies remaining.
- **Combo counter** — consecutive hits raise a COMBO counter on the HUD that pops with every hit and fades out after a short pause without a hit; chains of three or more hits add a small extra score bonus per hit (up to +30).
- **Throws** — punch while adjacent to an enemy to grab them: the enemy cannot act while held and the grab breaks on its own after a short time (or if you get hit). Punch again to throw them forward: their flying body damages and knocks down any enemies in its path, and the thrown enemy is knocked down on landing too.
- **Depth movement and scaling** — up/down movement shifts fighters between the houses and the viewer. Characters stay facing sideways while walking in depth, scale up slightly toward the viewer and down toward the houses, and sort by depth. Hits only land when fighters share a similar lane.
- **Enemy roster and bosses** — sixteen enemies with their own looks and combat numbers (health, speed, damage, cooldowns and score) plus five bigger, heavier-hitting bosses. Any enemy made in the character editor or imported character joins the roster and can show up in waves.
- **Boss waves and boss health bar** — flag any enemy wave as a **BOSS WAVE** in the stage editor: its first spawn is the Boss Punk (a larger, tougher punk in its own red-and-gold colours with more health and heavier punches) instead of a normal punk, and any further spawns are the wave's usual enemies. While a boss is alive, a wide boss health bar with the boss's name shows under the top bar of the HUD. Defeating the boss clears the rest of its wave and pays a large score bonus.
- **Better finished characters** — every painted fighter is finished with a dark contour around its silhouette, a soft top-to-bottom shade and a rim light on its top-left edge, so the cast reads clearly against the street. The finished cast is saved on the device as the default characters and remembered on later launches (it is painted again only when the character art changes).
- **Enemy AI** — enemies walk in from the left or right edges of the screen when a wave triggers, then chase and line up in depth, step away from nearby swings, and back off for a moment after repeated hits so they cannot be stun-locked. When two or more fight at once they split to flank from either side of the player: an enemy on the wrong side runs around on another lane to reach its side, enemies give each other room instead of bunching up, and a pair can swing from both sides at once (one attacker per side). Live enemies are kept inside the visible street and walkable lane, so they never vanish off-screen with only a shadow left behind.
- **Move on notice** — with no enemies left the game expects you to move on along the street: hang about too long and a flashing **MOVE ON!** notice appears; stay still for five seconds after the notice and you're knocked out.
- **Diagonal walking** — move left/right and up/down across the street at the same time: the on-screen joystick moves in all eight directions (with diagonal dots around the stick), keyboard A/D + W/S or arrows combine, and gamepad sticks/D-pads combine, so you can cut diagonally across the lane while walking.
- **Controls** — on a touch screen, use the on-screen joystick (all eight directions) and symbol buttons. On a keyboard: A/D or left/right to move, W/S or up/down to move across the lane (hold both to walk diagonally), Space to jump, J to punch (next to an enemy it grabs, press again to throw), K to kick, L for a flying kick, E for the special, P or Esc to pause, M to toggle music, C for the character editor, B for the prop editor, T for the stage editor and G for the Save / Share screen. On a gamepad (including Windows controllers): left stick or D-pad to move in all eight directions, A to jump, X to punch, B to kick, Y for a flying kick, LB/RB or triggers for the special and Start to start, pause or resume.
- **Happy hardcore soundtrack and sound effects** — a long looping 64-bar procedural happy hardcore tune at 172 BPM (four-on-the-floor kick, claps, offbeat hats, donk bass, rave stabs, arps and a euphoric lead) played through the Web Audio API, so it needs no audio files. Combat and menus have distinct synthesised sound effects for punch, kick, flying kick, jump, hit, KO, special move and menu clicks, triggered from the matching events. The pause menu provides separate Music and SFX volume controls (0–100% in 10% steps); music ducks while paused and can be muted with M.
- **Character animation editor** — open **Char Editor** from the title screen or the end screen (or press C). Switch between every character with the arrows or the **CHARACTERS** roster picker (player, sixteen enemies, five bosses, the Boss Punk and anything made or imported).
- **Sixteen-frame sheets** — each character uses a 256×512 sheet arranged as a 4×4 grid of 64×128 cells, with up to sixteen animation frames: Idle A/B, Walk A–D, Jump, Punch A/B, Kick A/B, Fly Kick A/B, Special A/B and Hurt.
- **Per-character frame count** — every character has its own frame count from 1 to 16, set from the top bar in the character editor: tap **−** / **+** or tap the number and type it. Only that many frames are shown in the frame rail, preview loop and sheet; in the brawl, animations use the frames the character actually has and fall back to its first frame for missing ones. The count is saved with the project and copied by **+ NEW ENEMY**.
- **Add and delete individual frames** — tap **ADD FRAME** to insert a blank frame right after the selected one (it becomes selected so you can paint or import into it straight away, up to sixteen frames), and tap **DEL FRAME** to remove the selected frame: the frames after it shift up one slot, the last slot is cleared and the frame count drops by one (a character keeps at least one frame). Adding, deleting, rearranging, importing and changing the count lets any character run on just the frames it needs.
- **Pixel canvas** — paint, erase, fill and pick colours with 1px, 2px or 4px brushes. The canvas automatically zooms to fit portrait phones, tablets and desktop windows.
- **256-entry palettes** — every character and prop has its own 256-slot indexed palette (slot 0 is transparent, the remaining 255 slots hold colours). Select any palette slot, then use the RGB sliders to swap its colour: every pixel using that index recolours immediately, and the result carries into play mode. New colours can be added up to the 256-entry limit.
- **Preview loop with onion skinning** — the preview panel loops the character's frames and can show a translucent ghost of the previous frame (Onion On/Off) to line up animation poses.
- **Draggable attack shapes** — the Punch, Kick, Fly Kick and Special frames have editable hitbox and hurtbox rectangles. Switch to Shapes mode, choose Hitbox or Hurtbox, drag a box to move it and drag its corner handle to resize it. Play mode reads the current shapes on every hit.
- **Create new enemies** — tap **+ NEW ENEMY** in the character editor to add a new enemy character (a copy of the selected sheet) to the roster, ready to repaint, recolour or import over, and ready to appear in the brawl.
- **Restore default characters** — the **RESTORE DEFAULTS** button in the CHARACTERS roster puts every built-in character (Rex, the sixteen enemies and the five bosses) back to the sheet, palette, attack boxes and frame count it ships with. Characters created or imported in the editor are kept.
- **Import sprites and sprite sheets** — **IMPORT SPRITE** puts a single PNG into the selected frame, fitted and bottom-aligned (reusing or adding palette colours). **IMPORT SHEET** opens a grid preview with column and row steppers and imports all cells at once into the character's sixteen frames; the dialog also lists the animation order the cells fill (F0 Idle A, F1 Idle B, F2 Walk A … F15 Hurt) so a sheet can be laid out to match.
- **Arrange frames** — tap **ARRANGE**, then tap any two frames to swap them, so imported sprites and sprite-sheet cells can be moved into the right animation slots.
- **Street prop library** — open **Prop Editor** from the title or end screen (or press B). It ships with pixel-art brick houses, a corner store, hotel, arcade, office, fire hydrants, telephone boxes, streetlights, benches, trash cans, parked cars, street trees and street signs. The buildings and curb-side props dress the brawl street, so edits to them show up when you return to the game.
- **Prop editor** — paint, erase, flood fill and pick colours on any prop with the same 1px/2px/4px brushes, then recolour it through its 256-slot palette and RGB sliders. The library pages through every built-in and imported prop with thumbnails.
- **PNG imports** — tap **Import PNG** in the prop editor to load a sprite sheet or a single picture. In Single mode, drag the crop frame to move it and use the corner handle to resize it. In Sprite Sheet mode, set the column and row counts to slice the grid, tap a cell to pick a prop frame, and use **Make Prop** to add the crop or cell as a new prop (up to 128×128), or **Make Character** to build a new 256×512, sixteen-frame character sheet from the first sixteen cells (or frame 0 for a single picture). Imported characters join the character editor and the enemy roster alongside Rex, the enemies and the bosses.
- **Stage builder** — open **Stage Editor** from the title or end screen (or press T). The viewport previews the whole scrolling street with a draggable overview strip for panning. Add and arrange background layers (sky, clouds, skyline), each with its own parallax speed, depth value and layer controls; place any prop from the library along the street, drag it to position it, scale it, set its depth, toggle it into a solid obstacle, or delete it; drop enemy wave markers with adjustable enemy counts (1 to 10 enemies per wave); and move the player start point. The street is a long three-screen stage (9600 pixels wide). **UNDO** steps back through the last edits (a whole drag counts as one), and **CLEAR LEVEL** wipes everything apart from the road — props, waves and background layers — and puts the start back at its default spot, with undo able to bring it all back. **Playtest** launches the brawl immediately with the current stage.
- **Parallax layers and depth sorting** — background layers scroll at their own parallax speeds and draw in depth order, with drifting parallax clouds and a skyline backdrop above the street. Placed props and solid obstacles are drawn by depth, and solid obstacles block both the player and enemies (enemies steer around them).
- **Breakable props and pickups** — select a placed prop in the stage editor and switch **BREAKABLE: ON** to give it its own hit points (**HP −** / **HP +**, 5 to 200); breakable props are outlined and tagged with their HP on the stage. In play, the player's attacks chip away at them — punch, kick, flying kick or special — and when one breaks it bursts into debris in its own colours and stops blocking the street. Sometimes it drops a pickup: a medkit that restores 30 health or a star worth 300 bonus points, collected by walking over it. Broken props stay broken until the run restarts.
- **Dynamic weather** — choose Clear, Rain, Storm, Snow or Fog for the stage. Weather appears in the game as wind-slanted rain, drifting snowflakes, rolling fog banks, stronger storm wind and periodic lightning flashes and bolts, with matching sky tint and cloud speed. The stage editor previews the same weather.
- **Wave-based stage flow** — enemy waves wait along the street and trigger as the player approaches their markers; clearing every wave wins the run, losing all health loses it, and waves are placed and counted in the stage editor. A finished run reports the final score, a new-best badge when the local high score is beaten, and the high score is shown on the HUD, title screen and end screen.
- **Play mode and high score** — the title and end screens open a **Save / Share** screen (or press G) with **Play**, which launches the edited fighters, enemies, stage, weather, music and SFX as a complete beat 'em up with the win/lose flow and restart, and shows the local high score and project contents.
- **Saved project on this device** — all characters, imported props, edited built-in art, the stage, music/SFX volume and mute settings, and the high score are saved automatically in local storage (on editor exit, volume changes, a new high score, and when the app is hidden), and load again when the game starts. Saves from the old ten-frame version are upgraded on load: built-in characters refresh to the new sixteen-frame cast and custom sheets are re-packed into the new frame layout.
- **Export and import project files** — the Save / Share screen exports the whole project as `street-brawl-maker-project.json` to back it up or share it, and imports a project file back (with validation and clear errors), restoring characters, props, stage and settings.
- **Project slots (MY PROJECTS)** — the Save / Share screen's **MY PROJECTS** button opens a projects screen that keeps up to six saved games side by side on the device. Each slot is a rounded card with a small skyline banner for its stage weather, the project name in bold, a line of stats (high score, characters, props, waves, weather, last saved) and LOAD, RENAME and DELETE buttons; the active project's card has a gold border and an ACTIVE tag. **NEW PROJECT** starts a fresh default project in a new slot, **DUPLICATE CURRENT** copies the active one, unused slots read EMPTY SLOT - tap to create, and rename and delete open a centred gold-bordered panel with confirm and cancel. Loading a slot saves the current project first and switches the game to the chosen one.
- **Edits carry into play** — returning from an editor relaunches the brawl with the edited frames, palettes, shapes, props and stage, and the saved project reloads with your edits intact.

## Project layout

```
index.html                     App shell (Phaser is loaded from vendor/)
game.json                      Game metadata and version
styles/main.css                Page styling
src/main.js                    Phaser game configuration and scene list
src/combat.js                  Combat timing, damage and character-shape hit testing
src/gamepad.js                 Gamepad API polling for desktop controllers
src/audio/music.js             Procedural happy hardcore soundtrack (Web Audio API)
src/audio/sfx.js               Synthesised combat and menu sound effects
src/project/projectStore.js    Device save/load, project file export/import, high score
src/characters/characterStore.js     Editable sheets, palettes, shapes, 16-frame mapping, roster creation
src/characters/roster.js       Built-in enemy and boss roster with combat profiles
src/characters/characterRenderer.js  Indexed sheet rendering and runtime frame textures
src/props/propStore.js         Editable prop library and imported props
src/props/propRenderer.js      Indexed prop rendering and runtime prop textures
src/props/quantize.js          RGBA to indexed pixels + 256-slot palette conversion
src/props/imageImport.js       Crop/slice helpers for turning PNGs into props or characters
src/stage/stageStore.js        Editable stage: layers, props, obstacles, waves, start, weather
src/stage/weatherFx.js         Selectable weather drawing and the screen weather overlay
src/art/characterArt.js        Vector-drawn smooth art for Rex, 16 enemies and 5 bosses
src/art/propArt.js             Code-drawn pixel art for the built-in prop library
src/art/stageArt.js            Code-drawn street, skyline, clouds, sky and effects
src/entities/                  Fighter, Player and Enemy physics and state machines
src/scenes/BootScene.js        Builds textures, character sheets and the prop library
src/scenes/BrawlScene.js       Side-scrolling brawl
src/scenes/HudScene.js         HUD, touch controls, title/end/pause overlays
src/scenes/EditorScene.js      Character animation editor
src/scenes/PropEditorScene.js  Prop editor and PNG import dialog
src/scenes/StageEditorScene.js Stage builder with layer, prop, wave and weather tools
src/scenes/ProjectScene.js     Play, save, export and import project screen
src/layout.js                  Responsive playfield and touch-band layout
scripts/check-syntax.mjs       Module syntax check used by CI
scripts/sync-version.mjs       Copies the game.json version into the desktop wrapper
desktop/                       Tauri Windows wrapper (src-tauri: Rust shell and config)
.github/workflows/             CI: Windows exe, HTML5 zip, dist branch and GitHub release
vendor/                        Phaser 4 runtime and icon symbols (with licenses)
assets/icon.png                App icon
```

## Builds

- **Browser / HTML5:** zip `index.html`, `game.json`, `src/`, `styles/`, `vendor/` and `assets/` (with `index.html` at the root) and upload as an HTML5 build.
- **Windows `.exe`:** a small Tauri (WebView2) wrapper in `desktop/`. GitHub Actions syncs the wrapper's version from `game.json` (`scripts/sync-version.mjs`), builds a standalone `Street-Brawl-Maker-Windows.exe` (checked to carry the same version as `game.json`) and publishes it alongside `Street-Brawl-Maker-HTML5.zip` on the `dist` branch and to the GitHub release for version `0.13.0`.

To build the Windows exe locally, copy `index.html`, `game.json`, `src/`, `styles/`, `vendor/` and `assets/` into `desktop/app/`, run `npx tauri icon ../assets/icon.png` from `desktop/`, then `npm install` and `npm run build`; the exe lands in `desktop/src-tauri/target/release/`.
