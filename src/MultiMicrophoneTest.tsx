import { useCallback, useEffect, useRef, useState } from "react";

type RecordingState = "idle" | "recording" | "saving";

type MultiRecording = {
  microphoneIndex: number;
  url: string;
  path: string | null;
};

type RecorderSession = {
  recorder: MediaRecorder;
  done: Promise<MultiRecording>;
};

const microphoneIndexes = [0, 1, 2];
const preferredMimeType = () =>
  MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";

type Props = {
  onBack: () => void;
};

export default function MultiMicrophoneTest({ onBack }: Props) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceIds, setSelectedDeviceIds] = useState(["", "", ""]);
  const [levels, setLevels] = useState([0, 0, 0]);
  const [recordingState, setRecordingState] = useState<RecordingState>("idle");
  const [recordings, setRecordings] = useState<MultiRecording[]>([]);
  const [status, setStatus] = useState("Выберите от одного до трёх разных микрофонов для одновременного теста.");

  const streamsRef = useRef<(MediaStream | null)[]>([null, null, null]);
  const audioContextsRef = useRef<(AudioContext | null)[]>([null, null, null]);
  const animationFramesRef = useRef<(number | null)[]>([null, null, null]);
  const sessionsRef = useRef<RecorderSession[]>([]);
  const recordingUrlsRef = useRef<string[]>([]);

  const stopMeter = useCallback((index: number) => {
    const frame = animationFramesRef.current[index];
    if (frame !== null) cancelAnimationFrame(frame);
    animationFramesRef.current[index] = null;
    setLevels((current) => current.map((level, currentIndex) => (currentIndex === index ? 0 : level)));
  }, []);

  const closeMicrophone = useCallback(
    (index: number) => {
      stopMeter(index);
      streamsRef.current[index]?.getTracks().forEach((track) => track.stop());
      streamsRef.current[index] = null;
      void audioContextsRef.current[index]?.close();
      audioContextsRef.current[index] = null;
    },
    [stopMeter]
  );

  const startMeter = useCallback((index: number, analyser: AnalyserNode) => {
    const samples = new Uint8Array(analyser.fftSize);
    const update = () => {
      analyser.getByteTimeDomainData(samples);
      const averageDeviation =
        samples.reduce((total, value) => total + Math.abs(value - 128), 0) / samples.length;
      const nextLevel = Math.min(100, Math.round((averageDeviation / 35) * 100));
      setLevels((current) => current.map((level, currentIndex) => (currentIndex === index ? nextLevel : level)));
      animationFramesRef.current[index] = requestAnimationFrame(update);
    };
    update();
  }, []);

  const openMicrophone = useCallback(
    async (index: number, deviceId: string) => {
      closeMicrophone(index);
      if (!deviceId) return;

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

        streamsRef.current[index] = stream;
        audioContextsRef.current[index] = audioContext;
        startMeter(index, analyser);
        setStatus(`Microphone ${index + 1} активен. Выберите остальные устройства или начните запись.`);
      } catch (error) {
        setStatus(
          `Microphone ${index + 1} не открылся: ${
            error instanceof Error ? error.message : "неизвестная ошибка"
          }`
        );
      }
    },
    [closeMicrophone, startMeter]
  );

  const loadDevices = useCallback(async () => {
    try {
      const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      permissionStream.getTracks().forEach((track) => track.stop());
      const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
        (device) => device.kind === "audioinput"
      );
      setDevices(inputs);
      setStatus(
        inputs.length
          ? "Выберите разные микрофоны. Индикаторы должны реагировать независимо."
          : "Windows не обнаружила доступных микрофонов."
      );
    } catch (error) {
      setStatus(`Нет доступа к микрофонам: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
    }
  }, []);

  useEffect(() => {
    void loadDevices();
    return () => {
      microphoneIndexes.forEach(closeMicrophone);
      recordingUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [closeMicrophone, loadDevices]);

  const selectMicrophone = (index: number, deviceId: string) => {
    setSelectedDeviceIds((current) => {
      const next = current.map((id, currentIndex) => (currentIndex === index ? deviceId : id));
      localStorage.setItem("podstavnoe-karaoke.microphones", JSON.stringify(next));
      return next;
    });
    void openMicrophone(index, deviceId);
  };

  const beginMultiRecording = () => {
    const selectedIndexes = microphoneIndexes.filter((index) => selectedDeviceIds[index]);
    if (!selectedIndexes.length) {
      setStatus("Выберите хотя бы один микрофон.");
      return;
    }
    if (new Set(selectedIndexes.map((index) => selectedDeviceIds[index])).size !== selectedIndexes.length) {
      setStatus("Для независимого теста назначьте разные устройства каждому микрофону.");
      return;
    }
    if (selectedIndexes.some((index) => !streamsRef.current[index])) {
      setStatus("Не все выбранные микрофоны удалось открыть. Проверьте сообщение и индикаторы уровней.");
      return;
    }

    recordingUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    recordingUrlsRef.current = [];
    setRecordings([]);

    const sessions = selectedIndexes.map((microphoneIndex) => {
      const mimeType = preferredMimeType();
      const recorder = mimeType
        ? new MediaRecorder(streamsRef.current[microphoneIndex]!, { mimeType })
        : new MediaRecorder(streamsRef.current[microphoneIndex]!);
      const chunks: BlobPart[] = [];

      const done = new Promise<MultiRecording>((resolve) => {
        recorder.ondataavailable = (event) => {
          if (event.data.size > 0) chunks.push(event.data);
        };
        recorder.onstop = async () => {
          const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
          const url = URL.createObjectURL(blob);
          recordingUrlsRef.current.push(url);

          try {
            const path = await window.electronAPI.saveRecording(
              await blob.arrayBuffer(),
              "webm",
              `microphone-${microphoneIndex + 1}`
            );
            resolve({ microphoneIndex, url, path });
          } catch {
            resolve({ microphoneIndex, url, path: null });
          }
        };
      });

      return { recorder, done };
    });

    sessionsRef.current = sessions;
    sessions.forEach((session) => session.recorder.start());
    setRecordingState("recording");
    setStatus(`● ИДЁТ ОДНОВРЕМЕННАЯ ЗАПИСЬ: ${sessions.length} микрофон(а).`);
  };

  const stopMultiRecording = () => {
    const sessions = sessionsRef.current.filter((session) => session.recorder.state === "recording");
    if (!sessions.length) return;

    setRecordingState("saving");
    setStatus("Останавливаем и сохраняем независимые записи…");
    sessions.forEach((session) => session.recorder.stop());

    void Promise.all(sessions.map((session) => session.done)).then((savedRecordings) => {
      setRecordings(savedRecordings.sort((a, b) => a.microphoneIndex - b.microphoneIndex));
      const failedSaves = savedRecordings.filter((recording) => !recording.path).length;
      setStatus(
        failedSaves
          ? `${failedSaves} запись(ей) можно прослушать, но не удалось сохранить на диск.`
          : "Все записи сохранены отдельно и готовы к независимому воспроизведению."
      );
      setRecordingState("idle");
    });
  };

  return (
    <>
      <nav className="testNavigation" aria-label="Технические тесты">
        <button type="button" onClick={onBack}>
          Видео + 1 микрофон
        </button>
        <button type="button" className="activePage" disabled>
          Multi-Microphone PoC
        </button>
      </nav>
      <main>
        <h1>Multi-Microphone Proof of Concept</h1>
        <p className="subtitle">Одновременный захват независимых устройств Windows: до трёх микрофонов.</p>

        {microphoneIndexes.map((index) => {
          const recording = recordings.find((item) => item.microphoneIndex === index);
          return (
            <section className="microphoneCard" key={index}>
              <label htmlFor={`microphone-${index}`}>Microphone {index + 1}</label>
              <select
                id={`microphone-${index}`}
                value={selectedDeviceIds[index]}
                onChange={(event) => selectMicrophone(index, event.target.value)}
                disabled={recordingState !== "idle"}
              >
                <option value="">Не использовать</option>
                {devices.map((device, deviceIndex) => (
                  <option
                    key={device.deviceId}
                    value={device.deviceId}
                    disabled={selectedDeviceIds.some(
                      (selectedId, selectedIndex) => selectedIndex !== index && selectedId === device.deviceId
                    )}
                  >
                    {device.label || `Микрофон ${deviceIndex + 1}`}
                  </option>
                ))}
              </select>
              <div className="meter" aria-label={`Уровень Microphone ${index + 1}: ${levels[index]}%`}>
                <div className="meterFill" style={{ width: `${levels[index]}%` }} />
              </div>
              <span className="percentage">{levels[index]}%</span>
              <div className="recordingResult">
                <strong>Recording {index + 1}</strong>
                {recording ? (
                  <>
                    <audio src={recording.url} controls />
                    {recording.path && <span className="path">{recording.path}</span>}
                  </>
                ) : (
                  <span className="emptyRecording">Нет записи</span>
                )}
              </div>
            </section>
          );
        })}

        <section className="controls">
          <button type="button" onClick={() => void loadDevices()} disabled={recordingState !== "idle"}>
            Обновить список
          </button>
          <button
            type="button"
            className="primary"
            onClick={beginMultiRecording}
            disabled={recordingState !== "idle"}
          >
            START MULTI RECORDING
          </button>
          <button type="button" onClick={stopMultiRecording} disabled={recordingState !== "recording"}>
            STOP MULTI RECORDING
          </button>
        </section>

        <p className="status">{status}</p>
      </main>
    </>
  );
}
