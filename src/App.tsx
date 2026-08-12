import { useCallback, useEffect, useRef, useState } from "react";
import "@fontsource-variable/onest/wght.css";
import "@fontsource-variable/sofia-sans-condensed/wght.css";
import GameBuilder, { type GameRound } from "./GameBuilder";
import GameFlow from "./GameFlow";
import HomeScreen from "./HomeScreen";
import MicrophoneSettings from "./MicrophoneSettings";
import AudienceDisplaySettings from "./AudienceDisplaySettings";
import settingsLogo from "../design/images/screen 1/logo 1.png";
import settingsBrushBottom from "../design/images/screen 2/line 1 2.png";
import settingsBrushLeft from "../design/images/screen 2/line 2 2.png";
import settingsBrushRight from "../design/images/screen 2/line 3 2.png";
import "./settings.css";

type RecordingState = "idle" | "recording" | "saving";

const preferredMimeType = () =>
  MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";

function SingleMicrophoneTest() {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState("");
  const [level, setLevel] = useState(0);
  const [recordingState, setRecordingState] = useState<RecordingState>("idle");
  const [recordingUrl, setRecordingUrl] = useState<string | null>(null);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoName, setVideoName] = useState<string | null>(null);
  const [status, setStatus] = useState("Выберите микрофон и тестовое караоке-видео.");

  const streamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingUrlRef = useRef<string | null>(null);
  const videoUrlRef = useRef<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const completionMessageRef = useRef("Запись сохранена локально и готова к воспроизведению.");

  const stopLevelMeter = useCallback(() => {
    if (animationFrameRef.current !== null) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }
    setLevel(0);
  }, []);

  const stopCurrentStream = useCallback(() => {
    stopLevelMeter();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    analyserRef.current = null;
    void audioContextRef.current?.close();
    audioContextRef.current = null;
  }, [stopLevelMeter]);

  const startLevelMeter = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser) return;

    const samples = new Uint8Array(analyser.fftSize);
    const update = () => {
      analyser.getByteTimeDomainData(samples);
      const averageDeviation =
        samples.reduce((total, value) => total + Math.abs(value - 128), 0) / samples.length;
      setLevel(Math.min(100, Math.round((averageDeviation / 35) * 100)));
      animationFrameRef.current = requestAnimationFrame(update);
    };
    update();
  }, []);

  const openMicrophone = useCallback(
    async (deviceId: string) => {
      if (!deviceId || recordingState !== "idle") return;

      stopCurrentStream();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { exact: deviceId },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
        const audioContext = new AudioContext();
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 1024;
        audioContext.createMediaStreamSource(stream).connect(analyser);

        streamRef.current = stream;
        audioContextRef.current = audioContext;
        analyserRef.current = analyser;
        startLevelMeter();
        setStatus("Микрофон активен. Можно запускать проверку записи или тестовый раунд.");
      } catch (error) {
        setStatus(`Не удалось открыть микрофон: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
      }
    },
    [recordingState, startLevelMeter, stopCurrentStream]
  );

  const loadDevices = useCallback(async () => {
    try {
      const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      permissionStream.getTracks().forEach((track) => track.stop());
      const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
        (device) => device.kind === "audioinput"
      );
      setDevices(inputs);
      setSelectedDeviceId((current) => current || inputs[0]?.deviceId || "");
      if (!inputs.length) setStatus("Windows не обнаружила доступных микрофонов.");
    } catch (error) {
      setStatus(`Нет доступа к микрофону: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
    return () => {
      stopCurrentStream();
      if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current);
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    };
  }, [loadDevices, stopCurrentStream]);

  useEffect(() => {
    if (selectedDeviceId) void openMicrophone(selectedDeviceId);
  }, [openMicrophone, selectedDeviceId]);

  const beginRecording = () => {
    if (!streamRef.current) {
      setStatus("Сначала выберите и откройте микрофон.");
      return false;
    }

    const mimeType = preferredMimeType();
    const recorder = mimeType
      ? new MediaRecorder(streamRef.current, { mimeType })
      : new MediaRecorder(streamRef.current);
    const chunks: BlobPart[] = [];

    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onstop = async () => {
      setRecordingState("saving");
      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
      const nextUrl = URL.createObjectURL(blob);
      if (recordingUrlRef.current) URL.revokeObjectURL(recordingUrlRef.current);
      recordingUrlRef.current = nextUrl;
      setRecordingUrl(nextUrl);

      try {
        const filePath = await window.electronAPI.saveRecording(await blob.arrayBuffer(), "webm");
        setSavedPath(filePath);
        setStatus(completionMessageRef.current);
      } catch (error) {
        setStatus(`Запись создана, но не сохранена на диск: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
      } finally {
        setRecordingState("idle");
      }
    };

    recorderRef.current = recorder;
    recorder.start();
    setSavedPath(null);
    setRecordingState("recording");
    return true;
  };

  const stopRecording = (message: string) => {
    if (recorderRef.current?.state === "recording") {
      completionMessageRef.current = message;
      recorderRef.current.stop();
      setStatus("Сохраняем запись…");
    }
  };

  const handleVideoSelection = (event: React.ChangeEvent<HTMLInputElement>) => {
    const videoFile = event.target.files?.[0];
    if (!videoFile) return;

    if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    const nextUrl = URL.createObjectURL(videoFile);
    videoUrlRef.current = nextUrl;
    setVideoUrl(nextUrl);
    setVideoName(videoFile.name);
    setStatus("Видео выбрано. Нажмите «Начать раунд» для одновременного запуска.");
  };

  const startRound = async () => {
    const video = videoRef.current;
    if (!video || !videoUrl) {
      setStatus("Сначала выберите локальный файл karaoke.mp4.");
      return;
    }
    if (!beginRecording()) return;

    completionMessageRef.current = "Видео завершилось: запись остановлена, сохранена и готова к воспроизведению.";
    video.currentTime = 0;
    try {
      await video.play();
      setStatus("● ИДЁТ РАУНД: видео воспроизводится, микрофон записывается.");
    } catch (error) {
      video.pause();
      stopRecording("Видео не удалось запустить; запись остановлена.");
      setStatus(`Не удалось воспроизвести видео: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
    }
  };

  const stopRound = () => {
    videoRef.current?.pause();
    if (videoRef.current) videoRef.current.currentTime = 0;
    stopRecording("Раунд остановлен вручную: запись сохранена и готова к воспроизведению.");
  };

  return (
    <main>
      <h1>Подставное караоке</h1>
      <p className="subtitle">Technical test — video playback + one microphone recording</p>

      <section>
        <label htmlFor="microphone">Microphone</label>
        <div className="row">
          <select
            id="microphone"
            value={selectedDeviceId}
            onChange={(event) => setSelectedDeviceId(event.target.value)}
            disabled={recordingState !== "idle"}
          >
            <option value="">Выберите устройство</option>
            {devices.map((device, index) => (
              <option key={device.deviceId} value={device.deviceId}>
                {device.label || `Микрофон ${index + 1}`}
              </option>
            ))}
          </select>
          <button type="button" onClick={() => void loadDevices()} disabled={recordingState !== "idle"}>
            Обновить список
          </button>
        </div>
      </section>

      <section>
        <span className="label">Input level</span>
        <div className="meter" aria-label={`Уровень входного сигнала ${level}%`}>
          <div className="meterFill" style={{ width: `${level}%` }} />
        </div>
        <span className="percentage">{level}%</span>
      </section>

      <section>
        <label htmlFor="video-file">Тестовое караоке-видео</label>
        <input id="video-file" type="file" accept="video/mp4" onChange={handleVideoSelection} disabled={recordingState !== "idle"} />
        {videoName && <span className="fileName">Выбрано: {videoName}</span>}
        {videoUrl && (
          <video
            ref={videoRef}
            className="videoPreview"
            src={videoUrl}
            controls
            onEnded={() => stopRecording("Видео завершилось: запись остановлена, сохранена и готова к воспроизведению.")}
          />
        )}
      </section>

      <section className="controls">
        <button type="button" className="primary" onClick={() => {
          completionMessageRef.current = "Запись сохранена локально и готова к воспроизведению.";
          if (beginRecording()) setStatus("● ИДЁТ ЗАПИСЬ МИКРОФОНА");
        }} disabled={recordingState !== "idle"}>
          START RECORDING
        </button>
        <button type="button" onClick={() => stopRecording("Запись остановлена вручную и сохранена.")} disabled={recordingState !== "recording"}>
          STOP RECORDING
        </button>
        <button type="button" className="primary" onClick={() => void startRound()} disabled={recordingState !== "idle" || !videoUrl}>
          НАЧАТЬ РАУНД
        </button>
        <button type="button" onClick={stopRound} disabled={recordingState !== "recording"}>
          ОСТАНОВИТЬ РАУНД
        </button>
        <button type="button" onClick={() => void audioRef.current?.play()} disabled={!recordingUrl}>
          ВОСПРОИЗВЕСТИ ЗАПИСЬ
        </button>
      </section>

      {recordingUrl && <audio ref={audioRef} src={recordingUrl} controls />}
      <p className="status">{status}</p>
      {savedPath && <p className="path">Файл: {savedPath}</p>}
    </main>
  );
}

type Screen = "menu" | "builder" | "round" | "settings";

function SettingsScreen({ onBack }: { onBack: () => void }) {
  return (
    <main className="hostScreen settingsScreen">
      <header className="settingsPosterHeader">
        <div className="settingsHeaderBar">
          <button type="button" className="settingsBackButton" onClick={onBack}>
            <span aria-hidden="true">←</span> На главную
          </button>
        </div>
        <div className="settingsTitleBlock">
          <img className="settingsLogo" src={settingsLogo} alt="Подставное караоке" />
          <div>
            <span className="settingsKicker">МИКРОФОНЫ · ЗВУК</span>
            <h1>НАСТРОЙКИ</h1>
            <p>Назначьте аудиовходы и проверьте каждый канал перед началом игры.</p>
          </div>
        </div>
      </header>

      <div className="settingsContent">
        <img className="settingsBrush settingsBrushLeft" src={settingsBrushLeft} alt="" aria-hidden="true" />
        <img className="settingsBrush settingsBrushRight" src={settingsBrushRight} alt="" aria-hidden="true" />
        <img className="settingsBrush settingsBrushBottom" src={settingsBrushBottom} alt="" aria-hidden="true" />
        <MicrophoneSettings />
        <AudienceDisplaySettings />
      </div>
    </main>
  );
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("menu");
  const [rounds, setRounds] = useState<GameRound[]>([]);

  if (screen === "builder") {
    return (
      <GameBuilder
        rounds={rounds}
        onChangeRounds={setRounds}
        onStartGame={() => {
          void window.electronAPI.openAudienceWindow();
          setScreen("round");
        }}
        onBack={() => setScreen("menu")}
      />
    );
  }

  if (screen === "round") {
    return (
      <GameFlow
        rounds={rounds}
        onBackToBuilder={() => setScreen("builder")}
        onNewGame={() => {
          setRounds([]);
          setScreen("builder");
        }}
      />
    );
  }

  if (screen === "settings") {
    return <SettingsScreen onBack={() => setScreen("menu")} />;
  }

  return (
    <HomeScreen
      onNewGame={() => setScreen("builder")}
      onSettings={() => setScreen("settings")}
      onOpenAudience={() => void window.electronAPI.openAudienceWindow()}
    />
  );
}
