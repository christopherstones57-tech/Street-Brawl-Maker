# Street Brawl Maker — GameJolt publishing kit

## Listing copy

**Title:** Street Brawl Maker

**Stage:** Early Access

**Short description:** A 2D side-scrolling beat 'em up with a built-in character animation editor — paint frames, swap 256-colour palettes and drag hitboxes, then take it to the street.

**Long description:** see the GameJolt listing / repository README. It covers the playable Final Fight-style brawl (Rex versus five street punks; punch, kick, jump, flying kick and three specials), the character editor (256×512 sheets, ten 64×128 frames in a 4×4 grid, 256-entry palettes, onion-skin preview loop, draggable hit/hurt boxes for Punch, Kick, Flying Kick and Special), controls, and the Early Access roadmap.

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
