# Street Brawl Maker — GameJolt publishing kit

## Listing copy

**Title:** Street Brawl Maker

**Stage:** Early Access

**Short description:** A 2D side-scrolling beat 'em up with detailed sixteen-frame fighters, nineteen enemies and three bosses who mix punches, kicks, flying kicks, dodges and special attacks, plus character, prop and stage editors — paint or import fighters, add DLC graphics, build parallax streets from an empty road with weather, save or share your project and take it to the street.

**Long description:** see the GameJolt listing / repository README. It covers the playable Final Fight-style brawl (Rex versus nineteen enemy types and three bosses — Black Dragon, Iron Jaw and Crusher King — who walk in from the screen edges; punch, kick, jump, flying kick, three specials, a combo counter with bonus score and grabs and throws, depth movement and scaling, and enemies kept on screen), the detailed sixteen-frame character art (sprite-sheet fighters for Rex, the nineteen enemies and the three bosses), keyboard, touch and gamepad controls, the character editor (256×512 sheets, up to sixteen 64×128 frames in a 4×4 grid, per-character frame count from 1 to 16, adding and deleting individual frames, 256-entry palettes, onion-skin preview loop, draggable hit/hurt boxes, character roster picker, + NEW ENEMY, RESTORE CHARACTERS, deleting characters from the whole game, IMPORT SPRITE, IMPORT SHEET (with the animation order listed in the dialog) and ARRANGE frame swapping), the prop editor and arcade artwork library (thirteen houses and thirteen street props baked from the arcade artwork, plus streetlights, trash cans, parked cars and street signs), PNG sprite-sheet and single-picture import into new props or character sheets, the stage builder starting from a bare road (placed props, solid obstacles with enemy avoidance, enemy wave markers — any of them flippable to a boss wave that sends in a boss under a boss health bar — stage start, sky and backdrop layers with per-layer parallax and depth, imported PNG/GIF background layers (no built-in blocky background art), Clear/Rain/Storm/Snow/Fog weather with particles, wind and lightning, and instant playtest), the procedural happy hardcore soundtrack and synthesised sound effects with separate volume controls, the Play / Save / Share screen with local high score, automatic device saving, project slots and project file export/import, plus an IMPORT DLC button that adds extra character and prop graphics from a DLC pack file, a PNG picture or a whole DLC folder without touching the current stage, and the Early Access roadmap.

**Tags:** #action #arcade #retro #beatemup #gamedev #indiegame

## Artwork

- `artwork/thumbnail.svg` renders to `thumbnail-1280x720.png` (16:9 GameJolt thumbnail, 1280×720).
- `artwork/header.svg` renders to `header-1600x400.png` (4:1 GameJolt header).
- `assets/icon.png` is the square app icon / avatar image.

The release workflow renders the PNGs with `rsvg-convert`, uploads them as the `Street-Brawl-Maker-GameJolt-Artwork` artifact, and pushes them to the `artwork` branch.

## Uploads

- **Windows build:** `Street-Brawl-Maker-Windows.exe` (standalone Tauri/WebView2 app).
- **Browser / HTML5 build:** `Street-Brawl-Maker-HTML5.zip` (`index.html` at the root).

Both files are attached to the GitHub release for the current `game.json` version and published on the `dist` branch.
