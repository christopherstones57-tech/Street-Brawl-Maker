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
import { loadProject, enableAutoSave } from '../project/projectStore.js';
import { preloadLayerImages } from '../stage/layerImages.js';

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
    loadProject();
    await preloadLayerImages(stageStore.stage.layers);
    enableAutoSave();
    // Open on the stage builder's blank road rather than a prebuilt game: the
    // app is a canvas to build a brawl on, with Playtest launching it.
    this.scene.start('StageEditor');
  }
}
