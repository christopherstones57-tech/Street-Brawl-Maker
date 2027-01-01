// Project screen. Launches the edited game as a complete play mode, saves the
// project on the device, exports it as a shareable file, imports a project
// file back and shows the current high score and project contents.

import {
  saveProject,
  exportProjectFile,
  importProjectFile,
  importDlcFiles,
  projectSummary,
  getDifficulty,
  setDifficulty,
  getPlayerFighter,
  setPlayerFighter,
  PROJECT_FILE_NAME
} from '../project/projectStore.js';
import { characterStore } from '../characters/characterStore.js';
import { DIFFICULTY_ORDER, difficultyDef } from '../combat.js';
import { stageStore } from '../stage/stageStore.js';
import { preloadLayerImages } from '../stage/layerImages.js';
import { getMusicVolume, musicEnabled } from '../audio/music.js';
import { getSfxVolume, playSfx } from '../audio/sfx.js';
import { haptic } from '../haptics.js';

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

const COL = {
  bg: 0x0b111d,
  panel: 0x131b2b,
  panel2: 0x1a2438,
  border: 0x2a3650,
  gold: 0xf2c14e,
  btn: 0x142033,
  green: 0x14532d,
  greenStroke: 0x86efac,
  blue: 0x1e3a5f,
  blueStroke: 0x7dd3fc,
  orange: 0x3b2606,
  orangeStroke: 0xfb923c,
  red: 0xb91c1c
};

const WEATHER_LABELS = {
  clear: 'Clear',
  rain: 'Rain',
  storm: 'Storm',
  snow: 'Snow',
  fog: 'Fog'
};

export class ProjectScene extends Phaser.Scene {
  constructor() {
    super('Project');
  }

  create() {
    this.leaving = false;
    this.destroyed = false;
    this.importing = false;
    this.importInput = null;
    this.dlcChoiceOpen = false;
    this.fighterPickerOpen = false;
    this.fighterPickerPage = 0;
    this.root = null;
    this.statusText = null;
    this.status = {
      text: 'Changes are saved automatically on this device.',
      tone: 'muted'
    };

    this.cameras.main.setBackgroundColor(COL.bg);
    this.cameras.resize(this.scale.width, this.scale.height);

    this.input.keyboard.on('keydown-ESC', this.onEscape, this);
    this.input.keyboard.addCapture([27]);
    this.scale.on('resize', this.onResize, this);
    this.events.once('shutdown', this.cleanup, this);

    this.buildUI();
  }

  cleanup() {
    this.destroyed = true;
    this.input.keyboard.off('keydown-ESC', this.onEscape, this);
    this.scale.off('resize', this.onResize, this);
    if (this.importInput && this.importInput.parentNode) {
      this.importInput.parentNode.removeChild(this.importInput);
    }
    this.importInput = null;
    if (this.root) {
      this.root.removeAll(true);
      this.root.destroy();
      this.root = null;
    }
  }

  onResize() {
    if (this.leaving) return;
    this.cameras.resize(this.scale.width, this.scale.height);
    this.buildUI();
  }

  onEscape() {
    if (this.importing) return;
    if (this.fighterPickerOpen) {
      this.closeFighterPicker();
      return;
    }
    if (this.dlcChoiceOpen) {
      this.dlcChoiceOpen = false;
      this.buildUI();
      return;
    }
    this.goBack();
  }

  goBack() {
    if (this.leaving) return;
    this.leaving = true;
    haptic('tick');
    saveProject();
    this.registry.set('waveTest', null);
    preloadLayerImages(stageStore.stage.layers).then(() => {
      this.scene.start('Brawl');
    });
  }

  play() {
    if (this.leaving || this.importing) return;
    this.leaving = true;
    haptic('tick');
    saveProject();
    this.registry.set('waveTest', null);
    this.registry.set('stagePlaytest', true);
    preloadLayerImages(stageStore.stage.layers).then(() => {
      this.scene.start('Brawl');
    });
  }

  /// Open the projects screen to switch between saved games.
  openProjects() {
    if (this.leaving || this.importing) return;
    this.leaving = true;
    haptic('tick');
    saveProject();
    this.scene.start('ProjectSlots');
  }

  makeText(x, y, value, style, container = this.root) {
    const t = this.add
      .text(x, y, value, { fontFamily: FONT, ...style })
      .setResolution(2);
    if (container) container.add(t);
    return t;
  }

  addButton(x, y, w, h, label, onClick, fontSize, opts = {}) {
    const fill = opts.fill !== undefined ? opts.fill : COL.btn;
    const stroke = opts.stroke !== undefined ? opts.stroke : COL.border;
    const color = opts.text !== undefined ? opts.text : '#cbd5e1';
    const rect = this.add
      .rectangle(x + w / 2, y + h / 2, w, h, fill, 1)
      .setStrokeStyle(2, stroke, 1);
    rect.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    rect.on('pointerdown', (pointer, lx, ly, event) => {
      if (event && event.stopPropagation) event.stopPropagation();
      playSfx('click');
      onClick();
    });
    const text = this.makeText(
      x + w / 2,
      y + h / 2,
      label,
      {
        fontStyle: 'bold',
        fontSize: `${fontSize}px`,
        color
      },
      null
    ).setOrigin(0.5);
    this.root.add([rect, text]);
    return { rect, text, x, y, w, h };
  }

  setStatus(text, tone = 'ok') {
    this.status = { text, tone };
    this.refreshStatus();
  }

  refreshStatus() {
    if (!this.statusText) return;
    const colors = { ok: '#86efac', bad: '#fca5a5', muted: '#94a3b8' };
    this.statusText.setText(this.status.text);
    this.statusText.setColor(colors[this.status.tone] || colors.muted);
  }

  buildUI() {
    if (this.root) {
      this.root.removeAll(true);
      this.root.destroy();
    }
    this.root = this.add.container(0, 0).setDepth(10);
    this.statusText = null;

    const w = this.scale.width;
    const h = this.scale.height;
    const topH = 44;
    const compact = h < 430;

    // Top bar.
    this.root.add(this.add.rectangle(0, 0, w, topH, 0x101827, 1).setOrigin(0, 0));
    this.root.add(
      this.add.rectangle(0, topH - 2, w, 2, COL.gold, 0.9).setOrigin(0, 0)
    );
    const back = this.addButton(6, 6, 58, 32, 'BACK', () => this.goBack(), 11, {
      stroke: COL.gold,
      text: '#fde68a'
    });
    back.rect.setStrokeStyle(2, COL.gold, 0.9);
    this.makeText(76, topH / 2, 'PLAY  \u00b7  SAVE  \u00b7  SHARE', {
      fontStyle: 'bold',
      fontSize: '12px',
      color: '#fde68a'
    }).setOrigin(0, 0.5);

    const summary = projectSummary();
    const panelW = Math.min(w - 24, 540);
    const bx = Math.round(w / 2 - panelW / 2);
    const btnH = compact ? 38 : 44;
    const gap = compact ? 6 : 8;
    const titleH = compact ? 28 : 34;
    const scoreH = compact ? 46 : 56;
    const lineH = compact ? 16 : 20;
    const infoH = lineH * 5 + 12;
    const noteH = compact ? 16 : 20;
    const diffH = compact ? 30 : 34;
    const statusH = compact ? 16 : 20;
    const contentH =
      titleH +
      4 +
      scoreH +
      4 +
      infoH +
      6 +
      noteH +
      gap +
      diffH +
      gap +
      diffH +
      gap +
      btnH +
      gap +
      btnH +
      gap +
      btnH +
      gap +
      statusH +
      8;
    const top = Math.max(topH + 6, topH + Math.round((h - topH - contentH) / 2));
    let y = top;

    // Heading.
    this.makeText(w / 2, y + titleH / 2, 'PROJECT', {
      fontStyle: 'bold italic',
      fontSize: compact ? '24px' : '30px',
      color: '#ffe066',
      stroke: '#7f1d1d',
      strokeThickness: 5
    }).setOrigin(0.5);
    y += titleH + 4;

    // High score block.
    const scorePanel = this.add
      .rectangle(w / 2, y + scoreH / 2, panelW, scoreH, COL.panel, 1)
      .setStrokeStyle(1, COL.border, 1);
    this.root.add(scorePanel);
    this.makeText(bx + 14, y + scoreH / 2 - (compact ? 8 : 11), 'HIGH SCORE', {
      fontStyle: 'bold',
      fontSize: '10px',
      color: '#fca5a5'
    }).setOrigin(0, 0.5);
    this.makeText(
      bx + panelW - 14,
      y + scoreH / 2 + (compact ? 4 : 5),
      String(summary.highScore).padStart(6, '0'),
      {
        fontStyle: 'bold',
        fontSize: compact ? '24px' : '30px',
        color: '#fde047',
        stroke: '#3b0a0a',
        strokeThickness: 4
      }
    ).setOrigin(1, 0.5);
    y += scoreH + 4;

    // Project contents summary.
    const infoPanel = this.add
      .rectangle(w / 2, y + infoH / 2, panelW, infoH, COL.panel, 1)
      .setStrokeStyle(1, COL.border, 1);
    this.root.add(infoPanel);
    const weather = WEATHER_LABELS[summary.weather] || summary.weather || 'Clear';
    const musicPct = Math.round(getMusicVolume() * 100);
    const musicLabel = musicEnabled() ? `Music ${musicPct}%` : 'Music muted';
    const sfxLabel = `SFX ${Math.round(getSfxVolume() * 100)}%`;
    const charsLine = `Characters  ${summary.characters}${
      summary.customCharacters > 0
        ? `  (${summary.customCharacters} custom)`
        : ''
    }`;
    const propsLine = `Props  ${summary.props}${
      summary.customProps > 0 ? `  (${summary.customProps} imported)` : ''
    }`;
    const stageLine = `Stage  ${summary.waves} waves  \u00b7  ${summary.stageProps} props  \u00b7  ${summary.layers} layers  \u00b7  ${weather}`;
    const diffLine = `Difficulty  ${difficultyDef(getDifficulty()).name}`;
    const lines = [
      charsLine,
      propsLine,
      stageLine,
      diffLine,
      `Audio  ${musicLabel}  \u00b7  ${sfxLabel}`
    ];
    const textTop = y + infoH / 2 - (lines.length * lineH) / 2 + lineH / 2;
    for (let i = 0; i < lines.length; i++) {
      this.makeText(bx + 12, textTop + i * lineH, lines[i], {
        fontStyle: 'bold',
        fontSize: compact ? '10px' : '11px',
        color: i === 4 ? '#fdba74' : i === 3 ? '#fca5a5' : '#cbd5e1'
      }).setOrigin(0, 0.5);
    }
    y += infoH + 6;

    this.makeText(
      w / 2,
      y + noteH / 2,
      'Characters, props, stage and settings stay on this device.',
      {
        fontSize: compact ? '10px' : '11px',
        color: '#94a3b8'
      }
    ).setOrigin(0.5);
    y += noteH + gap;

    // Difficulty: enemies are tougher on the harder choices.
    const diffGap = 4;
    const dW = Math.floor((panelW - diffGap * 2) / 3);
    for (let i = 0; i < DIFFICULTY_ORDER.length; i++) {
      const id = DIFFICULTY_ORDER[i];
      const def = difficultyDef(id);
      const active = getDifficulty() === id;
      this.addButton(
        bx + i * (dW + diffGap),
        y,
        i === 2 ? panelW - (dW + diffGap) * 2 : dW,
        diffH,
        def.name,
        () => this.chooseDifficulty(id),
        compact ? 9 : 10,
        active ? { fill: 0x3b0f1a, stroke: COL.gold, text: '#fde68a' } : {}
      );
    }
    y += diffH + gap;

    // Fighter: which character from the cast you play as in Play mode.
    const fighterId = getPlayerFighter();
    const fighterChar = characterStore.get(fighterId);
    const fighterName = fighterChar ? fighterChar.name : 'REX';
    const fighterRole =
      fighterChar && fighterChar.role === 'player'
        ? 'PLAYER'
        : fighterChar && fighterChar.role === 'boss'
          ? 'BOSS'
          : 'ENEMY';
    const fighterW = Math.floor((panelW - 6) * 0.66);
    this.addButton(
      bx,
      y,
      fighterW,
      diffH,
      `FIGHTER  ${fighterName} (${fighterRole})`,
      () => this.openFighterPicker(),
      compact ? 8 : 10,
      { fill: COL.blue, stroke: COL.blueStroke, text: '#bae6fd' }
    );
    this.addButton(
      bx + fighterW + 6,
      y,
      panelW - fighterW - 6,
      diffH,
      'RECORDS',
      () => this.openRecords(),
      compact ? 8 : 10,
      { stroke: COL.gold, text: '#fde68a' }
    );
    y += diffH + gap;

    const btnFont = compact ? 12 : 14;
    // PLAY.
    this.addButton(bx, y, panelW, btnH, 'PLAY', () => this.play(), btnFont + 2, {
      fill: COL.green,
      stroke: COL.greenStroke,
      text: '#dcfce7'
    });
    y += btnH + gap;

    // Save / export side by side.
    const halfW = Math.floor((panelW - gap) / 2);
    this.addButton(
      bx,
      y,
      halfW,
      btnH,
      'SAVE TO DEVICE',
      () => this.onSave(),
      compact ? 10 : 11,
      { stroke: COL.blueStroke, text: '#bae6fd' }
    );
    this.addButton(
      bx + halfW + gap,
      y,
      panelW - halfW - gap,
      btnH,
      'EXPORT PROJECT',
      () => this.onExport(),
      compact ? 10 : 11,
      { stroke: COL.gold, text: '#fde68a' }
    );
    y += btnH + gap;

    // Import a project, import DLC graphics (characters and props), and the
    // projects screen to switch between saved games.
    const thirdBtn = Math.floor((panelW - gap * 2) / 3);
    const importFont = compact ? 8 : 9;
    this.addButton(
      bx,
      y,
      thirdBtn,
      btnH,
      'IMPORT PROJECT',
      () => this.onImport(),
      importFont,
      { fill: COL.orange, stroke: COL.orangeStroke, text: '#ffedd5' }
    );
    this.addButton(
      bx + thirdBtn + gap,
      y,
      thirdBtn,
      btnH,
      'IMPORT DLC',
      () => this.onImportDlc(),
      importFont,
      { fill: COL.blue, stroke: COL.blueStroke, text: '#bae6fd' }
    );
    this.addButton(
      bx + (thirdBtn + gap) * 2,
      y,
      panelW - (thirdBtn + gap) * 2,
      btnH,
      'MY PROJECTS',
      () => this.openProjects(),
      importFont,
      { stroke: COL.gold, text: '#fde68a' }
    );
    y += btnH + gap;

    this.statusText = this.makeText(w / 2, y + statusH / 2, '', {
      fontStyle: 'bold',
      fontSize: compact ? '10px' : '11px',
      color: '#94a3b8',
      align: 'center',
      wordWrap: { width: Math.max(160, panelW) }
    }).setOrigin(0.5);
    this.refreshStatus();
    if (this.dlcChoiceOpen) this.buildDlcChoice();
    if (this.fighterPickerOpen) this.buildFighterPicker();
  }

  chooseDifficulty(id) {
    if (this.leaving || this.importing) return;
    haptic('tick');
    setDifficulty(id);
    this.buildUI();
  }

  openRecords() {
    if (this.leaving || this.importing) return;
    haptic('tick');
    this.leaving = true;
    saveProject();
    this.scene.start('Records');
  }

  openFighterPicker() {
    if (this.leaving || this.importing) return;
    haptic('tick');
    this.fighterPickerOpen = true;
    this.fighterPickerPage = 0;
    this.buildUI();
  }

  closeFighterPicker() {
    if (!this.fighterPickerOpen) return;
    haptic('tick');
    this.fighterPickerOpen = false;
    this.buildUI();
  }

  chooseFighter(id) {
    if (this.leaving || this.importing) return;
    haptic('tick');
    if (!setPlayerFighter(id)) return;
    const char = characterStore.get(id);
    this.fighterPickerOpen = false;
    this.setStatus(`Playing as ${char ? char.name : 'REX'}.`, 'ok');
    this.buildUI();
  }

  /// The FIGHTER picker: every character in the cast with its name and role,
  /// paged so the whole roster fits on a phone.
  buildFighterPicker() {
    const w = this.scale.width;
    const h = this.scale.height;
    const dim = this.add.rectangle(w / 2, h / 2, w, h, 0x050912, 0.84);
    dim.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    dim.on('pointerdown', () => {});
    this.root.add(dim);

    const ids = characterStore.ids();
    const perPage = 6;
    const totalPages = Math.max(1, Math.ceil(ids.length / perPage));
    this.fighterPickerPage = Phaser.Math.Clamp(this.fighterPickerPage, 0, totalPages - 1);
    const panelW = Math.min(w - 24, 420);
    const panelH = Math.min(h - 24, 440);
    const px = Math.round((w - panelW) / 2);
    const py = Math.round((h - panelH) / 2);
    this.root.add(
      this.add
        .rectangle(px + panelW / 2, py + panelH / 2, panelW, panelH, COL.panel, 1)
        .setStrokeStyle(2, COL.gold, 1)
    );
    this.makeText(w / 2, py + 22, 'CHOOSE YOUR FIGHTER', {
      fontStyle: 'bold',
      fontSize: '14px',
      color: '#fde68a'
    }).setOrigin(0.5);

    const current = getPlayerFighter();
    const listTop = py + 44;
    const rowH = Math.min(36, Math.max(26, Math.floor((panelH - 130) / perPage) - 4));
    const start = this.fighterPickerPage * perPage;
    const pageIds = ids.slice(start, start + perPage);
    for (let i = 0; i < pageIds.length; i++) {
      const char = characterStore.get(pageIds[i]);
      if (!char) continue;
      const role =
        char.role === 'player' ? 'PLAYER' : char.role === 'boss' ? 'BOSS' : 'ENEMY';
      const active = char.id === current;
      this.addButton(
        px + 14,
        listTop + i * (rowH + 4),
        panelW - 28,
        rowH,
        `${char.name}  \u00b7  ${role}`,
        () => this.chooseFighter(char.id),
        rowH < 30 ? 9 : 10,
        active ? { fill: 0x3b2606, stroke: COL.gold, text: '#fde68a' } : {}
      );
    }

    let below = listTop + perPage * (rowH + 4);
    if (totalPages > 1) {
      const navW = 30;
      this.addButton(px + 14, below, navW, 26, '<', () => this.pageFighterPicker(-1), 11);
      this.makeText(w / 2, below + 13, `${this.fighterPickerPage + 1} / ${totalPages}`, {
        fontStyle: 'bold',
        fontSize: '10px',
        color: '#94a3b8'
      }).setOrigin(0.5);
      this.addButton(px + panelW - 14 - navW, below, navW, 26, '>', () => this.pageFighterPicker(1), 11);
      below += 30;
    }

    const closeH = 34;
    this.addButton(
      px + 14,
      Math.max(below + 2, py + panelH - closeH - 12),
      panelW - 28,
      closeH,
      'CLOSE',
      () => this.closeFighterPicker(),
      10,
      { stroke: COL.border, text: '#cbd5e1' }
    );
  }

  pageFighterPicker(delta) {
    if (!this.fighterPickerOpen) return;
    const ids = characterStore.ids();
    const totalPages = Math.max(1, Math.ceil(ids.length / 6));
    const next = Phaser.Math.Clamp(this.fighterPickerPage + delta, 0, totalPages - 1);
    if (next === this.fighterPickerPage) return;
    haptic('tick');
    this.fighterPickerPage = next;
    this.buildUI();
  }

  onSave() {
    if (this.leaving || this.importing) return;
    haptic('tick');
    const ok = saveProject();
    this.setStatus(
      ok ? 'Project saved on this device.' : 'Could not save on this device.',
      ok ? 'ok' : 'bad'
    );
  }

  onExport() {
    if (this.leaving || this.importing) return;
    haptic('tick');
    const result = exportProjectFile();
    this.setStatus(
      result.ok
        ? `Exported ${PROJECT_FILE_NAME}. Check your downloads.`
        : result.error,
      result.ok ? 'ok' : 'bad'
    );
  }

  onImport() {
    if (this.leaving || this.importing) return;
    if (this.importInput && this.importInput.parentNode) {
      this.importInput.parentNode.removeChild(this.importInput);
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '0';
    document.body.appendChild(input);
    this.importInput = input;

    const cleanupInput = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
      if (this.importInput === input) this.importInput = null;
    };

    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      cleanupInput();
      if (!file || this.destroyed || this.leaving) return;
      this.importing = true;
      this.setStatus('Importing project...', 'muted');
      const result = await importProjectFile(file);
      if (this.destroyed || this.leaving) return;
      this.importing = false;
      if (!result.ok) {
        haptic('tick');
        this.setStatus(result.error || 'Could not import that project.', 'bad');
        return;
      }
      haptic('tick');
      this.setStatus('Project imported. Loading the game...', 'ok');
      this.time.delayedCall(450, () => {
        if (this.leaving || this.destroyed) return;
        this.leaving = true;
        this.scene.start('Boot');
      });
    });
    input.click();
  }

  /// Open the IMPORT DLC chooser: a DLC pack file, PNG art, or a whole DLC
  /// folder of characters, props and packs.
  onImportDlc() {
    if (this.leaving || this.importing) return;
    haptic('tick');
    this.dlcChoiceOpen = true;
    this.buildUI();
  }

  closeDlcChoice() {
    if (!this.dlcChoiceOpen) return;
    haptic('tick');
    this.dlcChoiceOpen = false;
    this.buildUI();
  }

  /// The chooser panel shown on top of the project screen while picking how
  /// to import DLC.
  buildDlcChoice() {
    const w = this.scale.width;
    const h = this.scale.height;
    const dim = this.add.rectangle(w / 2, h / 2, w, h, 0x050912, 0.84);
    dim.setInteractive(
      new Phaser.Geom.Rectangle(0, 0, w, h),
      Phaser.Geom.Rectangle.Contains
    );
    dim.on('pointerdown', () => {});
    this.root.add(dim);

    const panelW = Math.min(w - 24, 400);
    const panelH = Math.min(h - 24, 270);
    const px = Math.round((w - panelW) / 2);
    const py = Math.round((h - panelH) / 2);
    const panel = this.add
      .rectangle(px + panelW / 2, py + panelH / 2, panelW, panelH, COL.panel, 1)
      .setStrokeStyle(2, COL.gold, 1);
    this.root.add(panel);

    this.makeText(w / 2, py + 26, 'IMPORT DLC', {
      fontStyle: 'bold',
      fontSize: '15px',
      color: '#fde68a'
    }).setOrigin(0.5);

    this.makeText(
      w / 2,
      py + 68,
      'Pick DLC files (JSON packs or PNG art) or a whole DLC folder of characters, props and packs.',
      {
        fontSize: '10px',
        color: '#94a3b8',
        align: 'center',
        wordWrap: { width: panelW - 28 },
        lineSpacing: 2
      }
    ).setOrigin(0.5);

    const btnX = px + 16;
    const btnW = panelW - 32;
    const btnH = 40;
    let y = py + 112;
    this.addButton(
      btnX,
      y,
      btnW,
      btnH,
      'IMPORT DLC FILE',
      () => this.openDlcPicker(false),
      11,
      { fill: COL.blue, stroke: COL.blueStroke, text: '#bae6fd' }
    );
    y += btnH + 8;
    this.addButton(
      btnX,
      y,
      btnW,
      btnH,
      'IMPORT DLC FOLDER',
      () => this.openDlcPicker(true),
      11,
      { fill: COL.green, stroke: COL.greenStroke, text: '#dcfce7' }
    );
    y += btnH + 8;
    this.addButton(btnX, y, btnW, 34, 'CANCEL', () => this.closeDlcChoice(), 10, {
      stroke: COL.border,
      text: '#cbd5e1'
    });
  }

  /// Open the system picker for DLC files (JSON packs and PNG pictures) or a
  /// whole DLC folder.
  openDlcPicker(folder) {
    if (this.leaving || this.importing) return;
    this.dlcChoiceOpen = false;
    this.buildUI();
    if (this.importInput && this.importInput.parentNode) {
      this.importInput.parentNode.removeChild(this.importInput);
    }
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    if (folder) {
      input.webkitdirectory = true;
      input.directory = true;
    } else {
      input.accept = '.json,application/json,image/png,.png';
    }
    input.style.position = 'fixed';
    input.style.left = '-9999px';
    input.style.top = '0';
    document.body.appendChild(input);
    this.importInput = input;

    const cleanupInput = () => {
      if (input.parentNode) input.parentNode.removeChild(input);
      if (this.importInput === input) this.importInput = null;
    };

    input.addEventListener('change', async () => {
      const files = input.files ? Array.from(input.files) : [];
      cleanupInput();
      if (files.length === 0 || this.destroyed || this.leaving) return;
      await this.runDlcImport(files);
    });
    input.click();
  }

  /// Import the chosen DLC files: characters and props are added as new
  /// custom entries, leaving everything already here in place.
  async runDlcImport(files) {
    if (this.importing) return;
    this.importing = true;
    this.setStatus('Importing DLC...', 'muted');
    const result = await importDlcFiles(files, (done, total) => {
      if (this.destroyed || this.leaving) return;
      if (total > 1) this.setStatus(`Importing DLC... ${done}/${total}`, 'muted');
    });
    if (this.destroyed || this.leaving) return;
    this.importing = false;
    if (!result.ok) {
      haptic('tick');
      this.setStatus(result.error || 'Could not import that DLC.', 'bad');
      return;
    }
    haptic('impact');
    playSfx('special');
    const parts = [];
    if (result.characters > 0) {
      parts.push(`${result.characters} character${result.characters === 1 ? '' : 's'}`);
    }
    if (result.props > 0) parts.push(`${result.props} prop${result.props === 1 ? '' : 's'}`);
    this.setStatus(`DLC imported: ${parts.join(' and ')} added.`, 'ok');
    this.buildUI();
  }
}
