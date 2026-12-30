// First scene: draws every texture the game uses (there are no external art
// files), prepares the editable character sheets and prop library, then hands
// over to the brawl.

import { buildBuiltinCharacter } from '../art/characterArt.js';
import { buildBuiltinProps } from '../art/propArt.js';
import { buildStageTextures } from '../art/stageArt.js';
import { characterStore } from '../characters/characterStore.js';
import { propStore } from '../props/propStore.js';
import { stageStore } from '../stage/stageStore.js';
import { loadProject, enableAutoSave } from '../project/projectStore.js';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create() {
    if (!characterStore.ready) {
      characterStore.init({
        player: buildBuiltinCharacter('player'),
        enemy: buildBuiltinCharacter('enemy')
      });
    }
    if (!propStore.ready) {
      propStore.init(buildBuiltinProps());
    }
    if (!stageStore.ready) {
      stageStore.init();
    }
    buildStageTextures(this);
    loadProject();
    enableAutoSave();
    this.scene.start('Brawl');
  }
}
