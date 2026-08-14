import { useCallback, useEffect, useRef, useState } from "react";
import type { GameRound, GameSegment } from "./GameBuilder";
import { resolveMicrophoneAssignments } from "../shared/microphone-devices";
import { attachMediaDiagnostics } from "./media-diagnostics";
import roundLogo from "../design/images/screen 1/logo 1.png";
import roundBrush from "../design/images/screen 3/line 1 3.png";
import "./round-runner.css";

export type RoundRecording = {
  microphoneIndex: number;
  segmentStart: number;
  segmentEnd: number;
  url: string;
  path: string | null;
};

type SegmentSession = {
  recorder: MediaRecorder;
  segment: GameSegment;
  done: Promise<RoundRecording>;
};

type Props = {
  round: GameRound;
  roundNumber: number;
  roundTotal: number;
  onRoundStarted: () => void;
  onComplete: (recordings: RoundRecording[]) => void;
  onBack: () => void;
};

const modeLabels = { 1: "Соло", 2: "Дуэт", 3: "Трио" } as const;
const preferredMimeType = () =>
  MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";

const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0")}`;

const getSavedMicrophones = (): string[] => {
  try {
    const saved = JSON.parse(localStorage.getItem("podstavnoe-karaoke.microphones") ?? "[]");
    return Array.isArray(saved)
      ? [0, 1, 2].map((index) => (typeof saved[index] === "string" ? saved[index] : ""))
      : ["", "", ""];
  } catch {
    return ["", "", ""];
  }
};

const getSavedMicrophoneLabels = (): string[] => {
  try {
    const saved = JSON.parse(localStorage.getItem("podstavnoe-karaoke.microphone-labels") ?? "[]");
    return Array.isArray(saved)
      ? [0, 1, 2].map((index) => (typeof saved[index] === "string" ? saved[index] : ""))
      : ["", "", ""];
  } catch {
    return ["", "", ""];
  }
};

export default function GameRoundRunner({ round, roundNumber, roundTotal, onRoundStarted, onComplete, onBack }: Props) {
  const [status, setStatus] = useState("Подготавливаем видео и микрофоны…");
  const [isReady, setIsReady] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [activeMicrophoneIndexes, setActiveMicrophoneIndexes] = useState<number[]>([]);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [currentPlaybackTime, setCurrentPlaybackTime] = useState(0);
  const [playbackDuration, setPlaybackDuration] = useState(round.song.duration);
  const [needsReprepare, setNeedsReprepare] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamsRef = useRef<MediaStream[]>([]);
  const activeSessionRef = useRef<SegmentSession | null>(null);
  const savedSessionsRef = useRef<SegmentSession[]>([]);
  const segmentsRef = useRef<GameSegment[]>([]);
  const nextSegmentIndexRef = useRef(0);
  const endingRef = useRef(false);
  const disposedRef = useRef(false);
  const isRunningRef = useRef(false);
  const sessionIdRef = useRef<string | undefined>(undefined);
  const lastUiUpdateRef = useRef(0);
  const microphoneLabelsRef = useRef<string[]>(getSavedMicrophoneLabels());
  const muteTimersRef = useRef<(number | null)[]>([]);
  const microphonePreparationRef = useRef(0);
  const microphoneFailureHandlerRef = useRef<(index: number, reason: string) => void>(() => undefined);

  const cleanupStreams = useCallback(() => {
    muteTimersRef.current.forEach((timer) => {
      if (timer !== null) window.clearTimeout(timer);
    });
    muteTimersRef.current = [];
    streamsRef.current.forEach((stream) =>
      stream.getTracks().forEach((track) => {
        track.onended = null;
        track.onmute = null;
        track.onunmute = null;
        track.stop();
      })
    );
    streamsRef.current = [];
  }, []);

  const releaseVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
  }, []);

  const finishRound = useCallback(() => {
    if (endingRef.current) return;
    endingRef.current = true;
    isRunningRef.current = false;
    videoRef.current?.pause();
    window.electronAPI.setAudienceState({
      screen: "review",
      round: { number: roundNumber, total: roundTotal }
    });
    setStatus("Сохраняем записи микрофонов…");

    const activeSession = activeSessionRef.current;
    if (activeSession?.recorder.state === "recording") {
      activeSession.recorder.stop();
      savedSessionsRef.current.push(activeSession);
    }
    activeSessionRef.current = null;

    void Promise.all(savedSessionsRef.current.map((session) => session.done)).then((recordings) => {
      cleanupStreams();
      if (disposedRef.current) return;
      if (recordings.some((recording) => !recording.path)) {
        setIsRunning(false);
        setIsReady(false);
        setStatus("Не удалось сохранить все записи. Экран прослушивания не будет открыт.");
        return;
      }
      setIsRunning(false);
      onComplete(recordings.sort((first, second) => first.segmentStart - second.segmentStart));
    });
  }, [cleanupStreams, onComplete, roundNumber, roundTotal]);

  const stopForMicrophoneFailure = useCallback(
    (microphoneIndex: number, reason: string) => {
      if (endingRef.current || disposedRef.current) return;
      endingRef.current = true;
      isRunningRef.current = false;
      videoRef.current?.pause();
      setIsRunning(false);
      setIsReady(false);
      setNeedsReprepare(true);
      setActiveMicrophoneIndexes((current) => current.filter((index) => index !== microphoneIndex));
      setStatus(`Microphone ${microphoneIndex + 1} отключён (${reason}). Сохраняем частичную запись…`);

      const activeSession = activeSessionRef.current;
      if (activeSession?.recorder.state === "recording") {
        activeSession.recorder.stop();
        savedSessionsRef.current.push(activeSession);
      }
      activeSessionRef.current = null;

      const sessions = savedSessionsRef.current.splice(0);
      void Promise.all(sessions.map((session) => session.done)).then((recordings) => {
        recordings.forEach((recording) => URL.revokeObjectURL(recording.url));
        if (disposedRef.current) return;
        cleanupStreams();
        setStatus(
          `Microphone ${microphoneIndex + 1} отключён (${reason}). Частичная запись сохранена. Переподключите устройство и переподготовьте раунд.`
        );
      });
    },
    [cleanupStreams]
  );
  microphoneFailureHandlerRef.current = stopForMicrophoneFailure;

  const prepareMicrophones = useCallback(async () => {
    const preparation = ++microphonePreparationRef.current;
    setIsReady(false);
    setNeedsReprepare(false);
    setActiveMicrophoneIndexes([]);
    setStatus("Подготавливаем микрофоны…");
    cleanupStreams();

    const openedStreams: MediaStream[] = [];
    try {
      const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
        (device) => device.kind === "audioinput"
      );
      if (preparation !== microphonePreparationRef.current || disposedRef.current) return;
      const assignments = resolveMicrophoneAssignments(
        getSavedMicrophones(),
        microphoneLabelsRef.current,
        inputs,
        round.mode
      );
      if (!assignments.ok) {
        const messages = {
          "missing-assignment": `назначьте Microphone 1–${round.mode} в разделе «Настройки микрофонов»`,
          "duplicate-assignment": "для каждого канала нужно назначить отдельный микрофон",
          "device-unavailable": "одно из назначенных устройств Windows недоступно"
        };
        throw new Error(messages[assignments.reason]);
      }
      const microphoneIds = assignments.deviceIds;

      for (const [index, deviceId] of microphoneIds.entries()) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { exact: deviceId },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
        openedStreams.push(stream);
        if (preparation !== microphonePreparationRef.current || disposedRef.current) {
          openedStreams.forEach((openedStream) =>
            openedStream.getTracks().forEach((openedTrack) => openedTrack.stop())
          );
          return;
        }
        const track = stream.getAudioTracks()[0];
        if (!track || track.readyState !== "live") {
          throw new Error(`Microphone ${index + 1} не создал активную аудиодорожку`);
        }

        microphoneLabelsRef.current[index] =
          inputs.find((input) => input.deviceId === deviceId)?.label || track.label;
        track.onended = () => microphoneFailureHandlerRef.current(index, "поток завершён Windows");
        track.onmute = () => {
          console.warn("[karaoke:microphone]", { index, event: "mute", readyState: track.readyState });
          const existingTimer = muteTimersRef.current[index];
          if (existingTimer !== null && existingTimer !== undefined) window.clearTimeout(existingTimer);
          muteTimersRef.current[index] = window.setTimeout(() => {
            muteTimersRef.current[index] = null;
            if (track.muted && track.readyState === "live") {
              microphoneFailureHandlerRef.current(index, "сигнал отсутствует более 3 секунд");
            }
          }, 3_000);
        };
        track.onunmute = () => {
          const timer = muteTimersRef.current[index];
          if (timer !== null && timer !== undefined) window.clearTimeout(timer);
          muteTimersRef.current[index] = null;
          console.info("[karaoke:microphone]", { index, event: "unmute", readyState: track.readyState });
        };
      }

      if (disposedRef.current) {
        openedStreams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
        return;
      }

      const savedIds = getSavedMicrophones();
      microphoneIds.forEach((deviceId, index) => {
        savedIds[index] = deviceId;
      });
      localStorage.setItem("podstavnoe-karaoke.microphones", JSON.stringify(savedIds));
      localStorage.setItem(
        "podstavnoe-karaoke.microphone-labels",
        JSON.stringify(microphoneLabelsRef.current)
      );
      streamsRef.current = openedStreams;
      endingRef.current = false;
      setActiveMicrophoneIndexes(openedStreams.map((_, index) => index));
      setStatus("Всё готово. Нажмите «Начать раунд» — видео и запись запустятся одновременно.");
      setIsReady(true);
    } catch (error) {
      openedStreams.forEach((stream) =>
        stream.getTracks().forEach((track) => {
          track.onended = null;
          track.stop();
        })
      );
      cleanupStreams();
      if (!disposedRef.current) {
        setNeedsReprepare(true);
        setStatus(`Не удалось подготовить микрофоны: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
      }
    }
  }, [cleanupStreams, round.mode]);

  useEffect(() => {
    let cancelled = false;
    disposedRef.current = false;
    const prepareRound = async () => {
      const localSongs = await window.electronAPI.listSongs();
      if (cancelled) return;
      const currentSong = localSongs.find((song) => song.contentId === round.song.contentId);
      if (!currentSong?.karaokeVideoUrl) {
        setStatus("У выбранной песни отсутствует karaoke.mp4. Добавьте файл в папку песни и вернитесь к сборке игры.");
        return;
      }
      setVideoUrl(currentSong.karaokeVideoUrl);
      window.electronAPI.setAudienceState({
        screen: "intro",
        title: currentSong.title,
        artist: currentSong.artist,
        round: { number: roundNumber, total: roundTotal },
        videoUrl: currentSong.karaokeVideoUrl
      });
      const segments = currentSong.segments[String(round.mode)]?.slice().sort((first, second) => first.start - second.start);
      if (
        !segments?.length ||
        segments[0].start !== 0 ||
        segments.some((segment) => segment.microphone < 1 || segment.microphone > round.mode)
      ) {
        setStatus("У песни нет корректных сегментов записи для выбранного режима.");
        return;
      }
      segmentsRef.current = segments;
      nextSegmentIndexRef.current = 0;

      if (!cancelled) await prepareMicrophones();
    };

    void prepareRound();
    return () => {
      cancelled = true;
      disposedRef.current = true;
      microphonePreparationRef.current += 1;
      endingRef.current = true;
      const activeSession = activeSessionRef.current;
      if (activeSession?.recorder.state === "recording") {
        activeSession.recorder.stop();
        void activeSession.done.finally(cleanupStreams);
      } else {
        cleanupStreams();
      }
      activeSessionRef.current = null;
      releaseVideo();
    };
  }, [cleanupStreams, prepareMicrophones, releaseVideo, round.mode, round.song.contentId]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    return attachMediaDiagnostics(video, {
      role: "host",
      getSessionId: () => sessionIdRef.current,
      recoverConfirmedStall: true
    });
  }, []);

  useEffect(() => {
    const handleDeviceChange = () => {
      void navigator.mediaDevices.enumerateDevices().then((devices) => {
        console.info("[karaoke:microphone]", {
          event: "devicechange",
          audioInputs: devices.filter((device) => device.kind === "audioinput").map((device) => ({
            deviceId: device.deviceId,
            label: device.label
          })),
          activeTracks: streamsRef.current.map((stream) => {
            const track = stream.getAudioTracks()[0];
            return track ? { label: track.label, readyState: track.readyState, muted: track.muted } : null;
          })
        });
      });
    };
    navigator.mediaDevices.addEventListener("devicechange", handleDeviceChange);
    return () => navigator.mediaDevices.removeEventListener("devicechange", handleDeviceChange);
  }, []);

  const startSegment = (segment: GameSegment, segmentIndex: number) => {
    const stream = streamsRef.current[segment.microphone - 1];
    const track = stream?.getAudioTracks()[0];
    if (!stream || !track || track.readyState !== "live") {
      setStatus(`Microphone ${segment.microphone} недоступен для сегмента записи.`);
      microphoneFailureHandlerRef.current(segment.microphone - 1, "аудиодорожка неактивна");
      return;
    }

    const mimeType = preferredMimeType();
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    const chunks: BlobPart[] = [];
    const done = new Promise<RoundRecording>((resolve) => {
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onstop = async () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        const url = URL.createObjectURL(blob);
        try {
          const path = await window.electronAPI.saveRecording(
            await blob.arrayBuffer(),
            "webm",
            `round-${roundNumber}-microphone-${segment.microphone}-segment-${segmentIndex + 1}`
          );
          resolve({ microphoneIndex: segment.microphone - 1, segmentStart: segment.start, segmentEnd: segment.end, url, path });
        } catch {
          resolve({ microphoneIndex: segment.microphone - 1, segmentStart: segment.start, segmentEnd: segment.end, url, path: null });
        }
      };
    });

    activeSessionRef.current = { recorder, segment, done };
    recorder.start();
    setActiveMicrophoneIndexes([segment.microphone - 1]);
    setStatus(`● ИДЁТ ЗАПИСЬ: Microphone ${segment.microphone}`);
  };

  const syncSegmentToVideo = () => {
    if (!isRunningRef.current || endingRef.current) return;
    const videoTime = videoRef.current?.currentTime ?? 0;
    const now = performance.now();
    if (now - lastUiUpdateRef.current >= 250) {
      lastUiUpdateRef.current = now;
      setCurrentPlaybackTime(videoTime);
    }
    const activeSession = activeSessionRef.current;

    if (activeSession && videoTime >= activeSession.segment.end) {
      activeSession.recorder.stop();
      savedSessionsRef.current.push(activeSession);
      activeSessionRef.current = null;
      nextSegmentIndexRef.current += 1;
    }

    const nextSegment = segmentsRef.current[nextSegmentIndexRef.current];
    if (!activeSessionRef.current && nextSegment && videoTime >= nextSegment.start && videoTime < nextSegment.end) {
      startSegment(nextSegment, nextSegmentIndexRef.current);
    }
  };

  const startRound = async () => {
    const video = videoRef.current;
    const firstSegment = segmentsRef.current[0];
    if (!video || !isReady || !streamsRef.current.length || !firstSegment) return;

    endingRef.current = false;
    savedSessionsRef.current = [];
    activeSessionRef.current = null;
    nextSegmentIndexRef.current = 0;
    video.currentTime = 0;
    setCurrentPlaybackTime(0);
    lastUiUpdateRef.current = 0;
    const sessionId = `${round.id}-${Date.now()}`;
    sessionIdRef.current = sessionId;
    try {
      await video.play();
      isRunningRef.current = true;
      startSegment(firstSegment, 0);
      window.electronAPI.setAudienceState({
        sessionId,
        screen: "karaoke",
        title: round.song.title,
        artist: round.song.artist,
        round: { number: roundNumber, total: roundTotal },
        videoUrl: videoUrl ?? undefined
      });
      setIsRunning(true);
      setNeedsReprepare(false);
      onRoundStarted();
    } catch (error: unknown) {
      activeSessionRef.current = null;
      isRunningRef.current = false;
      setIsRunning(false);
      setStatus(
        `Не удалось начать видео: ${
          error instanceof Error ? error.message : "неизвестная ошибка"
        }. Проверьте media diagnostics; микрофоны остаются подготовленными для повторного запуска.`
      );
    }
  };

  const isActivelyRecording =
    isRunning && activeSessionRef.current?.recorder.state === "recording";
  const isSavingRecordings =
    isRunning && status.startsWith("Сохраняем записи");
  const recordingMicrophoneIndex = isActivelyRecording
    ? activeMicrophoneIndexes[0]
    : null;
  const progress = Math.min(
    100,
    Math.max(0, (currentPlaybackTime / Math.max(playbackDuration, 1)) * 100)
  );
  const handleLoadedMetadata = () => {
    const duration = videoRef.current?.duration;
    if (!duration || !Number.isFinite(duration)) return;
    setPlaybackDuration(duration);
    if (Math.abs(duration - round.song.duration) > 0.5) {
      console.warn("[karaoke:media] metadata duration differs from MP4", {
        songId: round.song.id,
        metadataDuration: round.song.duration,
        mediaDuration: duration
      });
    }
  };
  const handleVideoEnded = () => {
    const duration = videoRef.current?.duration;
    if (duration && Number.isFinite(duration)) setCurrentPlaybackTime(duration);
    finishRound();
  };

  return (
    <main className={`roundHostScreen${isRunning ? " roundHostScreenRunning" : ""}`}>
      <img className="roundHostBrush" src={roundBrush} alt="" aria-hidden="true" />

      <header className="roundHostHeader">
        <img className="roundHostLogo" src={roundLogo} alt="Подставное караоке" />
        <div className="roundHostHeaderRule">
          <span>ЭКРАН ВЕДУЩЕГО</span>
          <span>
            РАУНД {roundNumber} / {roundTotal}
          </span>
        </div>
        {!isRunning && (
          <button type="button" className="roundHostBack" onClick={onBack}>
            <span aria-hidden="true">←</span> К сборке игры
          </button>
        )}
      </header>

      <section className="roundHostIntro" aria-labelledby="round-song-title">
        <div className="roundHostNumber" aria-hidden="true">
          {String(roundNumber).padStart(2, "0")}
        </div>
        <div className="roundHostTitleBlock">
          <span className="roundHostKicker">
            РАУНД {roundNumber} · {modeLabels[round.mode]}
          </span>
          <h1 id="round-song-title">{round.song.title}</h1>
          <p>{round.song.artist}</p>
        </div>
        <div className={`roundHostState${isActivelyRecording ? " roundHostStateRecording" : ""}`}>
          <span className="roundHostStateDot" aria-hidden="true" />
          <span>
            {isActivelyRecording
              ? "ИДЁТ ЗАПИСЬ"
              : isSavingRecordings
                ? "СОХРАНЯЕМ ЗАПИСИ"
              : isRunning
                ? "РАУНД ИДЁТ"
                : isReady
                  ? "ГОТОВО К СТАРТУ"
                  : "ПОДГОТОВКА"}
          </span>
        </div>
      </section>

      <div className="roundHostWorkspace">
        <section className="roundHostStage" aria-label="Видео текущего раунда">
          <div className="roundHostVideoFrame">
            <video
              ref={videoRef}
              className="hostTimingVideo"
              src={videoUrl ?? undefined}
              muted
              preload="auto"
              onLoadedMetadata={handleLoadedMetadata}
              onTimeUpdate={syncSegmentToVideo}
              onEnded={handleVideoEnded}
            />
            {!videoUrl && (
              <span className="roundHostVideoWaiting">ПОДГОТАВЛИВАЕМ ВИДЕО</span>
            )}
            <span className="roundHostVideoIndex" aria-hidden="true">
              {String(roundNumber).padStart(2, "0")}
            </span>
          </div>

          <div className="roundHostTimeline">
            <div className="roundHostTimelineMeta">
              <span>{isRunning ? "СЕЙЧАС В ЭФИРЕ" : "ХРОНОМЕТРАЖ"}</span>
              <strong>
                {formatTime(currentPlaybackTime)}
                <i>/</i>
                {formatTime(playbackDuration)}
              </strong>
            </div>
            <div
              className="roundHostProgress"
              role="progressbar"
              aria-label="Ход воспроизведения"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress)}
            >
              <span style={{ width: `${progress}%` }} />
            </div>
          </div>
        </section>

        <aside className="roundHostConsole" aria-label="Состояние раунда">
          <section className="roundHostMicrophones">
            <div className="roundHostSectionHeading">
              <span>КАНАЛЫ</span>
              <span>
                {isReady || isRunning ? round.mode : activeMicrophoneIndexes.length} АКТИВНО
              </span>
            </div>
            <div className="roundHostMicrophoneList">
              {Array.from({ length: round.mode }, (_, index) => {
                const isRecording = recordingMicrophoneIndex === index;
                const isConnected = isReady || isRunning || activeMicrophoneIndexes.includes(index);
                return (
                  <div
                    className={`roundHostMicrophone${isRecording ? " roundHostMicrophoneRecording" : ""}`}
                    key={index}
                  >
                    <span className="roundHostMicrophoneNumber">0{index + 1}</span>
                    <span className="roundHostMicrophoneName">МИКРОФОН {index + 1}</span>
                    <span className="roundHostMicrophoneStatus">
                      <i aria-hidden="true" />
                      {isRecording ? "ЗАПИСЬ" : isConnected ? "ПОДКЛЮЧЁН" : "ОЖИДАНИЕ"}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="roundHostMessage" aria-live="polite">
            <span className="roundHostSectionLabel">СОСТОЯНИЕ</span>
            <p>{status}</p>
          </section>

          <section className="roundHostAction">
            {!isRunning ? (
              <button
                type="button"
                className="roundHostStart"
                disabled={!isReady && !needsReprepare}
                onClick={() => void (needsReprepare ? prepareMicrophones() : startRound())}
              >
                <span>{needsReprepare ? "ПОВТОРНОЕ ПОДКЛЮЧЕНИЕ УСТРОЙСТВ" : "ЗАПУСК ВИДЕО И ЗАПИСИ"}</span>
                <strong>{needsReprepare ? "ПЕРЕПОДГОТОВИТЬ" : "НАЧАТЬ РАУНД"}</strong>
                <i aria-hidden="true">→</i>
              </button>
            ) : (
              <button
                type="button"
                className="roundHostStop"
                disabled={isSavingRecordings}
                onClick={finishRound}
              >
                <span>{isSavingRecordings ? "ОБРАБОТКА" : "ОСТАНОВКА ВИДЕО И ЗАПИСИ"}</span>
                <strong>{isSavingRecordings ? "СОХРАНЯЕМ" : "ЗАВЕРШИТЬ РАУНД"}</strong>
                <i aria-hidden="true">→</i>
              </button>
            )}
          </section>
        </aside>
      </div>
    </main>
  );
}
