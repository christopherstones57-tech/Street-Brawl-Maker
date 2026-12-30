// Raw Gamepad API polling for desktop controllers (Xbox, PlayStation and other
// standard-mapping pads). The brawl and HUD scenes read this every frame; when
// no controller is connected it returns null.

function readPad(pad) {
  const pressed = (index) => {
    const b = pad.buttons && pad.buttons[index];
    return Boolean(b && (b.pressed || b.value > 0.5));
  };
  const axisValue = (index) => {
    const v = pad.axes && pad.axes[index];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };

  let axis = 0;
  const lx = axisValue(0);
  const ly = axisValue(1);
  if (Math.abs(lx) > 0.22) axis = lx;
  else if (pressed(14)) axis = -1;
  else if (pressed(15)) axis = 1;

  let axisY = 0;
  if (Math.abs(ly) > 0.22) axisY = ly;
  else if (pressed(12)) axisY = -1;
  else if (pressed(13)) axisY = 1;

  const lt = axisValue(4);
  const rt = axisValue(5);
  return {
    axis,
    axisY,
    jump: pressed(0),
    kick: pressed(1),
    punch: pressed(2),
    flying: pressed(3),
    special:
      pressed(4) || pressed(5) || pressed(6) || pressed(7) || lt > 0.4 || rt > 0.4,
    start: pressed(9),
    select: pressed(8),
    confirm: pressed(0) || pressed(9)
  };
}

export function readGamepad() {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return null;
  }
  let pads;
  try {
    pads = navigator.getGamepads();
  } catch {
    return null;
  }
  if (!pads) return null;
  for (const pad of pads) {
    if (!pad || !pad.connected) continue;
    return readPad(pad);
  }
  return null;
}
