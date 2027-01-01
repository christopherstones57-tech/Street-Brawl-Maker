// Entry point: the Phaser game configuration and nothing else. Gameplay lives
// in scenes under src/scenes/.

import { BootScene } from './scenes/BootScene.js';
import { BrawlScene } from './scenes/BrawlScene.js';
import { HudScene } from './scenes/HudScene.js';
import { EditorScene } from './scenes/EditorScene.js';
import { PropEditorScene } from './scenes/PropEditorScene.js';
import { StageEditorScene } from './scenes/StageEditorScene.js';
import { ProjectScene } from './scenes/ProjectScene.js';
import { ProjectSlotsScene } from './scenes/ProjectSlotsScene.js';
import { ResultsScene } from './scenes/ResultsScene.js';
import { RecordsScene } from './scenes/RecordsScene.js';
import { themeValue } from './theme.js';

// On window so the running game can be inspected from outside the module graph.
window.game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'stage',
  backgroundColor: themeValue('--bg'),
  pixelArt: true,

  scale: {
    // The panel can be any shape, a phone's or a wide window's, and can change
    // size, so the game fills whatever it is given rather than assuming a
    // fixed resolution.
    // Scenes read this.scale.gameSize instead of hardcoding width and height.
    mode: Phaser.Scale.RESIZE,
    autoCenter: Phaser.Scale.CENTER_BOTH
  },

  // Arcade physics is set up but idle: gravity is zero until a scene asks for
  // it, so a game that does not need physics pays nothing for it being here.
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { y: 0 },
      debug: false
    }
  },

  input: {
    // Phaser tracks one pointer by default, which silently breaks on-screen
    // controls: holding a joystick and tapping jump is two fingers down at
    // once, and the second tap would never register.
    activePointers: 3
  },

  scene: [
    BootScene,
    BrawlScene,
    HudScene,
    EditorScene,
    PropEditorScene,
    StageEditorScene,
    ProjectScene,
    ProjectSlotsScene,
    ResultsScene,
    RecordsScene
  ]
});

// The FreeMilk host appends a "Made with FreeMilk" badge to the page. The game
// fills the whole screen, so remove that badge whenever the host injects it.
(function removeHostBadge() {
  const strip = () => {
    for (const el of document.querySelectorAll('freemilk-badge')) el.remove();
  };
  strip();
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(strip).observe(document.documentElement, {
      childList: true,
      subtree: true
    });
  }
  window.addEventListener('load', strip);
})();
