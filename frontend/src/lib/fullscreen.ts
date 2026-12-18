interface OrientationWithLock {
  lock?: (orientation: "landscape" | "portrait" | "any" | "natural") => Promise<void>;
  unlock?: () => void;
}

interface WebkitDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface WebkitElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface WebkitVideoElement extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
}

export function getFullscreenElement(): Element | null {
  if (typeof document === "undefined") return null;
  const doc = document as WebkitDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

export function lockLandscapeIfMobile(): void {
  if (typeof window === "undefined" || typeof screen === "undefined") return;
  const isTouchOrSmall =
    window.matchMedia?.("(pointer: coarse)").matches || window.innerWidth <= 1024;
  if (!isTouchOrSmall) return;

  const orientation = screen.orientation as unknown as OrientationWithLock | undefined;
  if (orientation?.lock) {
    orientation.lock("landscape").catch(() => {
      // Orientation lock not supported or rejected by browser
    });
  }
}

export function unlockOrientation(): void {
  if (typeof screen === "undefined") return;
  const orientation = screen.orientation as unknown as OrientationWithLock | undefined;
  try {
    orientation?.unlock?.();
  } catch {
    // Ignore on browsers without orientation unlock
  }
}

export async function toggleElementFullscreen(
  container: HTMLElement | null,
  fallbackVideo?: HTMLVideoElement | null
): Promise<void> {
  if (typeof document === "undefined") return;
  const doc = document as WebkitDocument;
  const vid = fallbackVideo as WebkitVideoElement | null | undefined;

  if (getFullscreenElement()) {
    try {
      if (doc.exitFullscreen) {
        await doc.exitFullscreen();
      } else if (doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // Ignore exit errors
    } finally {
      unlockOrientation();
    }
    return;
  }

  if (vid?.webkitDisplayingFullscreen && vid.webkitExitFullscreen) {
    try {
      vid.webkitExitFullscreen();
    } catch {
      // Ignore iOS exit errors
    }
    return;
  }

  const target = (container ?? fallbackVideo) as WebkitElement | null;
  if (target) {
    try {
      if (target.requestFullscreen) {
        await target.requestFullscreen();
        lockLandscapeIfMobile();
        return;
      }
      if (target.webkitRequestFullscreen) {
        await target.webkitRequestFullscreen();
        lockLandscapeIfMobile();
        return;
      }
    } catch {
      // Fall through to native iOS video fullscreen if available
    }
  }

  // iOS Safari (iPhone) only supports fullscreen directly on <video>
  if (vid?.webkitEnterFullscreen) {
    try {
      vid.webkitEnterFullscreen();
    } catch {
      // Ignore if playback metadata is not ready yet
    }
  }
}
