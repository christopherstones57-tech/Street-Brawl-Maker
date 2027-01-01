// First scene: prepares the editable character sheets (from the PNG sprite
// sheets in characters/, with painted fallbacks) and the high-resolution
// houses and props from houses/, props/ and my props/, then opens the blank
// stage builder canvas to build a game on.

import { ensureCharacterStoreLoaded } from '../art/characterArt.js';
import { ensureDemoArtLoaded } from '../art/demoArt.js';
import { ensureBuiltinPropsLoaded, buildBuiltinProps } from '../props/imageProps.js';
import { buildStageTextures } from '../art/stageArt.js';
import { propStore } from '../props/propStore.js';
import { stageStore } from '../stage/stageStore.js';
import {
  loadProject,
  enableAutoSave,
  applyProject,
  setStandaloneMode
} from '../project/projectStore.js';
import { preloadLayerImages } from '../stage/layerImages.js';
import { isDesktopApp, invokeDesktop } from '../desktop/desktop.js';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  async create() {
    const loading = this.add
      .text(this.scale.width / 2, this.scale.height / 2, 'LOADING…', {
        fontFamily: 'system-ui, -apple-system, "Segoe UI", sans-serif',
        fontSize: '18px',
        color: '#f2c14e'
      })
      .setOrigin(0.5);
    await ensureCharacterStoreLoaded();
    await ensureDemoArtLoaded();
    await ensureBuiltinPropsLoaded();
    loading.destroy();
    if (!propStore.ready) {
      propStore.init(buildBuiltinProps());
    }
    if (!stageStore.ready) {
      stageStore.init();
    }
    buildStageTextures(this);
    // An exported standalone game carries its project in game-data.json beside
    // its executable: load it and drop straight into the brawl, with no editor.
    if (isDesktopApp()) {
      let exported = null;
      try {
        const raw = await invokeDesktop('get_exported_game');
        if (raw) exported = JSON.parse(raw);
      } catch {
        exported = null;
      }
      if (exported && exported.project) {
        setStandaloneMode(true);
        const applied = applyProject(exported.project);
        if (applied.ok) {
          await preloadLayerImages(stageStore.stage.layers);
          enableAutoSave();
          this.registry.set('waveTest', null);
          this.registry.set('stagePlaytest', true);
          this.scene.start('Brawl');
          return;
        }
        setStandaloneMode(false);
      }
    }
    loadProject();
    await preloadLayerImages(stageStore.stage.layers);
    enableAutoSave();
    // Open on the stage builder's blank road rather than a prebuilt game: the
    // app is a canvas to build a brawl on, with Playtest launching it.
    this.scene.start('StageEditor');
  }
}
