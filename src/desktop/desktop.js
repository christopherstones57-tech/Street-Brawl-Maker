// Bridge to the Windows desktop app (Tauri). The desktop shell exposes
// `window.__TAURI__.core.invoke`, which is how the game asks its native backend
// to export a standalone Windows executable, and how an exported copy reads the
// project baked beside it. In a plain browser none of this is available.

export function isDesktopApp() {
  return Boolean(
    typeof window !== 'undefined' &&
      window.__TAURI__ &&
      window.__TAURI__.core &&
      typeof window.__TAURI__.core.invoke === 'function'
  );
}

export async function invokeDesktop(command, args = {}) {
  if (!isDesktopApp()) {
    throw new Error('This works only in the Windows desktop app.');
  }
  return window.__TAURI__.core.invoke(command, args);
}
