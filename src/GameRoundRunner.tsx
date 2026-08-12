import { useCallback, useEffect, useRef, useState } from "react";
import type { GameRound, GameSegment } from "./GameBuilder";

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

export default function GameRoundRunner({ round, roundNumber, roundTotal, onRoundStarted, onComplete, onBack }: Props) {
  const [status, setStatus] = useState("Подготавливаем видео и микрофоны…");
  const [isReady, setIsReady] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [activeMicrophoneIndexes, setActiveMicrophoneIndexes] = useState<number[]>([]);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [currentPlaybackTime, setCurrentPlaybackTime] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamsRef = useRef<MediaStream[]>([]);
  const activeSessionRef = useRef<SegmentSession | null>(null);
  const savedSessionsRef = useRef<SegmentSession[]>([]);
  const segmentsRef = useRef<GameSegment[]>([]);
  const nextSegmentIndexRef = useRef(0);
  const endingRef = useRef(false);
  const disposedRef = useRef(false);

  const cleanupStreams = useCallback(() => {
    streamsRef.current.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
    streamsRef.current = [];
  }, []);

  const releaseVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.pause();
    video.removeAttribute("src");
    video.load();
  }, []);

  const finishRound = useCallback(() => {
    if (endingRef.current) return;
    endingRef.current = true;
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
  }, [cleanupStreams, onComplete]);

  useEffect(() => {
    let cancelled = false;
    disposedRef.current = false;
    const prepareRound = async () => {
      const localSongs = await window.electronAPI.listSongs();
      if (cancelled) return;
      const currentSong = localSongs.find((song) => song.id === round.song.id && song.folder === round.song.folder);
      if (!currentSong?.karaokeVideoUrl) {
        setStatus("У выбранной песни отсутствует karaoke.mp4. Добавьте файл в папку песни и вернитесь к сборке игры.");
        return;
      }
      setVideoUrl(currentSong.karaokeVideoUrl);
      window.electronAPI.setAudienceState({
        screen: "intro",
        title: currentSong.title,
        artist: currentSong.artist,
        round: { number: roundNumber, total: roundTotal }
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

      try {
        const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        permissionStream.getTracks().forEach((track) => track.stop());
        const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audioinput");
        if (cancelled) return;
        const microphoneIds = getSavedMicrophones().slice(0, round.mode);

        if (microphoneIds.some((id) => !id)) {
          setStatus(`Назначьте Microphone 1–${round.mode} в разделе «Настройки микрофонов» перед запуском.`);
          return;
        }
        if (microphoneIds.some((id) => !inputs.some((input) => input.deviceId === id))) {
          setStatus("Одно из назначенных устройств Windows недоступно. Проверьте подключение и обновите список микрофонов.");
          return;
        }

        const streams = await Promise.all(
          microphoneIds.map((deviceId) =>
            navigator.mediaDevices.getUserMedia({
              audio: {
                deviceId: { exact: deviceId },
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false
              }
            })
          )
        );
        if (cancelled) {
          streams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
          return;
        }
        streamsRef.current = streams;
        setActiveMicrophoneIndexes(streams.map((_, index) => index));
        setStatus("Всё готово. Нажмите «Начать раунд» — видео и запись запустятся одновременно.");
        setIsReady(true);
      } catch (error) {
        cleanupStreams();
        setStatus(`Не удалось подготовить микрофоны: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
      }
    };

    void prepareRound();
    return () => {
      cancelled = true;
      disposedRef.current = true;
      endingRef.current = true;
      const activeSession = activeSessionRef.current;
      if (activeSession?.recorder.state === "recording") activeSession.recorder.stop();
      activeSessionRef.current = null;
      releaseVideo();
      cleanupStreams();
    };
  }, [cleanupStreams, releaseVideo, round.mode, round.song.folder, round.song.id]);

  const startSegment = (segment: GameSegment, segmentIndex: number) => {
    const stream = streamsRef.current[segment.microphone - 1];
    if (!stream) {
      setStatus(`Microphone ${segment.microphone} недоступен для сегмента записи.`);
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
    if (!isRunning || endingRef.current) return;
    const videoTime = videoRef.current?.currentTime ?? 0;
    setCurrentPlaybackTime(videoTime);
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
    try {
      await video.play();
      const sessionId = `${round.id}-${Date.now()}`;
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
      onRoundStarted();
    } catch (error: unknown) {
      const activeSession = activeSessionRef.current;
      if (activeSession?.recorder.state === "recording") activeSession.recorder.stop();
      activeSessionRef.current = null;
      cleanupStreams();
      setIsRunning(false);
      setIsReady(false);
      setStatus(
        `Не удалось начать видео: ${
          error instanceof Error ? error.message : "неизвестная ошибка"
        }. Для теста используйте MP4 с H.264-видео и AAC-аудио.`
      );
    }
  };

  return (
    <main className={isRunning ? "roundRunning" : ""}>
      {!isRunning && (
        <>
          <button type="button" onClick={onBack}>
            ← К сборке игры
          </button>
          <h1>РАУНД {roundNumber}</h1>
          <p className="subtitle">Заставка перед стартом песни.</p>
          <section className="roundCard">
            <strong>{round.song.title}</strong>
            <span>{round.song.artist}</span>
            <span>Режим: {modeLabels[round.mode]}</span>
          </section>
          <section>
            <button type="button" className="primary" disabled={!isReady} onClick={() => void startRound()}>
              НАЧАТЬ РАУНД
            </button>
          </section>
        </>
      )}

      <video
        ref={videoRef}
        className="hostTimingVideo"
        src={videoUrl ?? undefined}
        muted
        onTimeUpdate={syncSegmentToVideo}
        onEnded={finishRound}
      />

      {isRunning && (
        <section className="recordingPanel">
          <strong>● Запись идёт</strong>
          {activeMicrophoneIndexes.map((index) => (
            <span key={index}>Microphone {index + 1} ●</span>
          ))}
          <span>
            {Math.floor(currentPlaybackTime / 60)}:{Math.floor(currentPlaybackTime % 60).toString().padStart(2, "0")} /{" "}
            {Math.floor(round.song.duration / 60)}:{Math.floor(round.song.duration % 60).toString().padStart(2, "0")}
          </span>
          <button type="button" onClick={finishRound}>
            Остановить раунд
          </button>
        </section>
      )}

      <p className="status">{status}</p>
    </main>
  );
}
