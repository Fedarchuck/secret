type MediaDiagnosticsOptions = {
  role: "host" | "audience";
  getSessionId: () => string | undefined;
  recoverConfirmedStall?: boolean;
};

const mediaEvents = [
  "loadstart",
  "loadedmetadata",
  "canplay",
  "canplaythrough",
  "play",
  "playing",
  "pause",
  "waiting",
  "stalled",
  "suspend",
  "ended",
  "abort",
  "error"
] as const;

const bufferedRanges = (video: HTMLVideoElement) =>
  Array.from({ length: video.buffered.length }, (_, index) => [
    Number(video.buffered.start(index).toFixed(3)),
    Number(video.buffered.end(index).toFixed(3))
  ]);

const snapshot = (video: HTMLVideoElement, event: string, options: MediaDiagnosticsOptions) => {
  const quality = video.getVideoPlaybackQuality?.();
  return {
  role: options.role,
  sessionId: options.getSessionId() ?? null,
  event,
  src: video.currentSrc || video.src || null,
  videoWidth: video.videoWidth,
  videoHeight: video.videoHeight,
  currentTime: Number(video.currentTime.toFixed(3)),
  duration: Number.isFinite(video.duration) ? Number(video.duration.toFixed(3)) : null,
  paused: video.paused,
  ended: video.ended,
  readyState: video.readyState,
  networkState: video.networkState,
  buffered: bufferedRanges(video),
  droppedVideoFrames: quality?.droppedVideoFrames ?? null,
  totalVideoFrames: quality?.totalVideoFrames ?? null,
  corruptedVideoFrames: quality?.corruptedVideoFrames ?? null,
  error: video.error
    ? {
        code: video.error.code,
        message: video.error.message
      }
    : null
  };
};

export const attachMediaDiagnostics = (
  video: HTMLVideoElement,
  options: MediaDiagnosticsOptions
): (() => void) => {
  let stallTimer: number | null = null;
  let heartbeatAt = 0;
  let lastSessionId = options.getSessionId();
  let recoveredThisSession = false;

  const log = (event: string, level: "info" | "warn" | "error" = "info") => {
    const payload = snapshot(video, event, options);
    console[level]("[karaoke:media]", payload);
    window.electronAPI?.logDiagnostic?.({ event: `media:${event}`, level, ...payload });
  };

  const clearStallTimer = () => {
    if (stallTimer !== null) window.clearTimeout(stallTimer);
    stallTimer = null;
  };

  const recover = () => {
    const sessionId = options.getSessionId();
    if (sessionId !== lastSessionId) {
      lastSessionId = sessionId;
      recoveredThisSession = false;
    }
    if (!options.recoverConfirmedStall || recoveredThisSession) return;

    recoveredThisSession = true;
    const resumeAt = video.currentTime;
    log("recovery-start", "warn");
    const resume = () => {
      if (Number.isFinite(video.duration)) {
        video.currentTime = Math.min(resumeAt, Math.max(0, video.duration - 0.05));
      }
      void video.play().then(
        () => log("recovery-playing"),
        () => log("recovery-failed", "error")
      );
    };
    video.addEventListener("canplay", resume, { once: true });
    video.load();
  };

  const scheduleStallCheck = () => {
    clearStallTimer();
    const observedTime = video.currentTime;
    stallTimer = window.setTimeout(() => {
      stallTimer = null;
      const hasNotProgressed = Math.abs(video.currentTime - observedTime) < 0.05;
      if (!video.paused && !video.ended && hasNotProgressed && video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) {
        log("confirmed-stall", "warn");
        recover();
      }
    }, 3_000);
  };

  const listeners = new Map<string, EventListener>();
  mediaEvents.forEach((eventName) => {
    const listener = () => {
      log(eventName, eventName === "error" ? "error" : eventName === "waiting" || eventName === "stalled" ? "warn" : "info");
      if (eventName === "waiting" || eventName === "stalled") scheduleStallCheck();
      if (eventName === "playing" || eventName === "pause" || eventName === "ended" || eventName === "error") clearStallTimer();
    };
    listeners.set(eventName, listener);
    video.addEventListener(eventName, listener);
  });

  const timeUpdate = () => {
    const now = performance.now();
    if (now - heartbeatAt >= 2_000) {
      heartbeatAt = now;
      log("timeupdate");
    }
  };
  video.addEventListener("timeupdate", timeUpdate);

  return () => {
    clearStallTimer();
    listeners.forEach((listener, eventName) => video.removeEventListener(eventName, listener));
    video.removeEventListener("timeupdate", timeUpdate);
  };
};
