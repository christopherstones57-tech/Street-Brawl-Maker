// Shared screen layout. The world camera and the HUD scene both read this so
// the playfield, the top HUD and (on touch screens) the control band agree.

export const HAS_TOUCH =
  typeof window !== 'undefined' &&
  window.matchMedia('(any-pointer: coarse)').matches;

/// Work out the camera view and the on-screen bands for a viewport size.
/// The playfield keeps at least 560x360 world units visible at any shape, so
/// fighters and their hitboxes stay readable on a narrow phone held upright.
export function computeLayout(width, height) {
  const minDim = Math.min(width, height);
  const bandH = HAS_TOUCH
    ? Math.round(Phaser.Math.Clamp(minDim * 0.3, 136, 192))
    : 0;
  const playW = width;
  const playH = Math.max(160, height - bandH);

  const rawZoom = Math.min(playW / 560, playH / 520);
  const zoom = Phaser.Math.Clamp(rawZoom, 0.4, 2.4);
  const viewW = playW / zoom;
  const viewH = playH / zoom;

  return {
    width,
    height,
    bandH,
    playW,
    playH,
    zoom,
    viewW,
    viewH,
    touch: HAS_TOUCH
  };
}

/// Controls tuned for a thumb, laid out inside the reserved band.
export function computeControlLayout(layout) {
  const { width, height, bandH } = layout;
  const by = height - bandH;

  const joyR = Phaser.Math.Clamp(bandH * 0.34, 44, 60);
  const joy = { x: 22 + joyR, y: by + bandH / 2, r: joyR };

  const rb = Phaser.Math.Clamp(bandH * 0.205, 26, 38);
  const inset = 14;
  const lowY = height - 10 - rb;
  const highY = by + 10 + rb;
  const col = (n) => width - inset - rb - n * rb * 2.12;

  const buttons = {
    punch: { x: col(0), y: lowY, r: rb },
    kick: { x: col(1), y: lowY, r: rb },
    jump: { x: col(2), y: lowY, r: rb },
    flying: { x: col(1), y: highY, r: rb },
    special: { x: col(2), y: highY, r: rb }
  };

  return { joy, buttons, rb };
}
