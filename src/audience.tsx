import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { initialAudienceState, type AudienceState } from "../shared/audience-state";
import idleVideoUrl from "../videos/хитовое караоке-h264.mp4";
import transitionVideoUrl from "../videos/переход.mp4";
import revealLoopVideoUrl from "../videos/подставное караоке-h264.mp4";
import { attachMediaDiagnostics } from "./media-diagnostics";
import "./audience.css";

const playWhenReady = (video: HTMLVideoElement, onError: (error: unknown) => void) => {
  const startPlayback = () => {
    void video.play().catch(onError);
  };
  if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) {
    startPlayback();
    return;
  }
  video.addEventListener("canplay", startPlayback, { once: true });
  return () => video.removeEventListener("canplay", startPlayback);
};

function AudienceApp() {
  const [state, setState] = useState<AudienceState>(initialAudienceState);
  const [revealPhase, setRevealPhase] = useState<"transition" | "loop">("transition");
  const idleVideoRef = useRef<HTMLVideoElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const transitionVideoRef = useRef<HTMLVideoElement | null>(null);
  const revealLoopVideoRef = useRef<HTMLVideoElement | null>(null);
  const playedRevisionRef = useRef<number | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const isKaraoke = state.screen === "karaoke";
  const isReveal = state.screen === "reveal";
  const showIdle = !isKaraoke && !isReveal;

  useEffect(() => {
    void window.electronAPI.getAudienceState().then(setState);
    window.electronAPI.audienceReady();
    return window.electronAPI.onAudienceState(setState);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    return attachMediaDiagnostics(video, {
      role: "audience",
      getSessionId: () => stateRef.current.sessionId,
      recoverConfirmedStall: true
    });
  }, []);

  useEffect(() => {
    setRevealPhase("transition");
  }, [state.revision, state.screen]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (state.screen !== "karaoke" || !state.videoUrl) {
      video.pause();
      return;
    }
    if (playedRevisionRef.current === state.revision) return;

    playedRevisionRef.current = state.revision;
    video.pause();
    video.currentTime = 0;
    return playWhenReady(video, (error) => {
      console.error("Audience karaoke playback failed.", error);
    });
  }, [state.revision, state.screen, state.videoUrl]);

  useEffect(() => {
    const video = idleVideoRef.current;
    if (!video) return;
    if (!showIdle) {
      video.pause();
      return;
    }
    return playWhenReady(video, (error) => {
      console.error("Audience idle video playback failed.", error);
    });
  }, [showIdle]);

  useEffect(() => {
    const video = transitionVideoRef.current;
    if (!video) return;
    if (!isReveal || revealPhase !== "transition") {
      video.pause();
      return;
    }
    video.currentTime = 0;
    return playWhenReady(video, (error) => {
      console.error("Audience transition video playback failed.", error);
    });
  }, [isReveal, revealPhase, state.revision]);

  useEffect(() => {
    const video = revealLoopVideoRef.current;
    if (!video) return;
    if (!isReveal || revealPhase !== "loop") {
      video.pause();
      return;
    }
    video.currentTime = 0;
    return playWhenReady(video, (error) => {
      console.error("Audience reveal video playback failed.", error);
    });
  }, [isReveal, revealPhase]);

  return (
    <>
      <video
        ref={idleVideoRef}
        className={`audienceVideo audienceIdleVideo${showIdle ? "" : " audienceVideoHidden"}`}
        src={idleVideoUrl}
        autoPlay
        loop
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        onError={() => {
          console.error("Audience idle video failed to load.", idleVideoUrl);
        }}
      />
      <video
        ref={transitionVideoRef}
        className={`audienceVideo audienceIdleVideo${isReveal && revealPhase === "transition" ? "" : " audienceVideoHidden"}`}
        src={transitionVideoUrl}
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        onEnded={() => {
          if (stateRef.current.screen === "reveal") setRevealPhase("loop");
        }}
        onError={() => {
          console.error("Audience transition video failed to load.", transitionVideoUrl);
        }}
      />
      <video
        ref={revealLoopVideoRef}
        className={`audienceVideo audienceIdleVideo${isReveal && revealPhase === "loop" ? "" : " audienceVideoHidden"}`}
        src={revealLoopVideoUrl}
        loop
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        onError={() => {
          console.error("Audience reveal video failed to load.", revealLoopVideoUrl);
        }}
      />
      <video
        ref={videoRef}
        className={`audienceVideo${isKaraoke ? "" : " audienceVideoHidden"}`}
        src={state.videoUrl}
        preload="auto"
      />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<AudienceApp />);
