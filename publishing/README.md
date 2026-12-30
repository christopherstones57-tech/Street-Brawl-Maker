# Street Brawl Maker — GameJolt publishing kit

## Listing copy

**Title:** Street Brawl Maker

**Stage:** Early Access

**Short description:** A 2D side-scrolling beat 'em up with built-in character and street prop editors — paint frames, swap 256-colour palettes, drag hitboxes and import PNG sprite sheets as new props or characters, then take it to the street.

**Long description:** see the GameJolt listing / repository README. It covers the playable Final Fight-style brawl (Rex versus five street punks; punch, kick, jump, flying kick and three specials), keyboard, touch and gamepad controls, the character editor (256×512 sheets, ten 64×128 frames in a 4×4 grid, 256-entry palettes, onion-skin preview loop, draggable hit/hurt boxes), the prop editor and its pixel-art roadside library (brick houses, storefronts, fire hydrants, telephone boxes, streetlights, benches, trash cans, parked cars, trees and signs with live palette controls), PNG sprite-sheet and single-picture import with crop/slice into new props or character sheets, and the Early Access roadmap.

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
