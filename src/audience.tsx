import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { initialAudienceState, type AudienceState } from "../shared/audience-state";
import "./audience.css";

function AudienceApp() {
  const [state, setState] = useState<AudienceState>(initialAudienceState);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const playedRevisionRef = useRef<number | null>(null);

  useEffect(() => {
    void window.electronAPI.getAudienceState().then(setState);
    window.electronAPI.audienceReady();
    return window.electronAPI.onAudienceState(setState);
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || state.screen !== "karaoke" || !state.videoUrl) return;
    if (playedRevisionRef.current === state.revision) return;

    playedRevisionRef.current = state.revision;
    video.pause();
    video.currentTime = 0;
    const startPlayback = () => {
      void video.play().catch((error: unknown) => {
        console.error("Audience karaoke playback failed.", error);
      });
    };
    video.addEventListener("canplay", startPlayback, { once: true });
    video.load();
    return () => video.removeEventListener("canplay", startPlayback);
  }, [state.revision, state.screen, state.videoUrl]);

  if (state.screen === "karaoke" && state.videoUrl) {
    return <video ref={videoRef} className="audienceVideo" src={state.videoUrl} />;
  }

  if (state.screen === "intro") {
    return (
      <main className="audienceMessage">
        <p>Следующий раунд</p>
        <h1>{state.title}</h1>
        <span>{state.artist}</span>
      </main>
    );
  }

  if (state.screen === "review") {
    return <main className="audienceMessage"><h1>Раунд завершён</h1></main>;
  }

  if (state.screen === "final") {
    return <main className="audienceMessage"><h1>Игра завершена</h1></main>;
  }

  return <main className="audienceMessage"><h1>Подставное караоке</h1><p>Ожидание следующего раунда</p></main>;
}

createRoot(document.getElementById("root")!).render(<AudienceApp />);
