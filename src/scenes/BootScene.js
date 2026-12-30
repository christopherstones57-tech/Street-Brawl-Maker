// First scene: draws every texture the game uses (there are no external art
// files), prepares the editable character sheets and then hands over to the
// brawl.

import { buildBuiltinCharacter } from '../art/characterArt.js';
import { buildStageTextures } from '../art/stageArt.js';
import { characterStore } from '../characters/characterStore.js';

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
    buildStageTextures(this);
    this.scene.start('Brawl');
  }
}
