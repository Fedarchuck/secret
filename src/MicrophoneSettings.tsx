import { useCallback, useEffect, useRef, useState } from "react";
import settingsIcon from "../design/images/screen 2/settings.png";

const microphoneIndexes = [0, 1, 2];
const storageKey = "podstavnoe-karaoke.microphones";
const labelsStorageKey = "podstavnoe-karaoke.microphone-labels";

function SettingsCog() {
  return <img className="settingsCog" src={settingsIcon} alt="" aria-hidden="true" />;
}

type MicrophoneChannelRowProps = {
  index: number;
  devices: MediaDeviceInfo[];
  selectedDeviceIds: string[];
  level: number;
  onSelectDevice: (index: number, deviceId: string) => void;
};

function MicrophoneChannelRow({
  index,
  devices,
  selectedDeviceIds,
  level,
  onSelectDevice
}: MicrophoneChannelRowProps) {
  const selectedDeviceId = selectedDeviceIds[index];

  return (
    <div className="microphoneSetting">
      <div className="microphoneSettingHeader">
        <label htmlFor={`game-microphone-${index}`}>Микрофон {index + 1}</label>
        <span className={selectedDeviceId ? "microphoneState microphoneStateReady" : "microphoneState"}>
          {selectedDeviceId ? "НАЗНАЧЕН" : "НЕ НАЗНАЧЕН"}
        </span>
      </div>
      <select
        id={`game-microphone-${index}`}
        value={selectedDeviceId}
        onChange={(event) => onSelectDevice(index, event.target.value)}
      >
        <option value="">Не назначен</option>
        {devices.map((device, deviceIndex) => (
          <option
            key={device.deviceId}
            value={device.deviceId}
            disabled={selectedDeviceIds.some(
              (selectedId, selectedIndex) => selectedIndex !== index && selectedId === device.deviceId
            )}
          >
            {device.label || `Аудиовход ${deviceIndex + 1}`}
          </option>
        ))}
      </select>
      <div className="meter" aria-label={`Уровень Microphone ${index + 1}: ${level}%`}>
        <div className="meterFill" style={{ width: `${level}%` }} />
      </div>
      <span className="percentage">Уровень сигнала: {level}%</span>
    </div>
  );
}

const loadSavedDeviceIds = (): string[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(saved)
      ? microphoneIndexes.map((index) => (typeof saved[index] === "string" ? saved[index] : ""))
      : ["", "", ""];
  } catch {
    return ["", "", ""];
  }
};

export default function MicrophoneSettings() {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceIds, setSelectedDeviceIds] = useState(loadSavedDeviceIds);
  const [levels, setLevels] = useState([0, 0, 0]);
  const [status, setStatus] = useState("Загружаем аудиоустройства Windows…");

  const streamsRef = useRef<(MediaStream | null)[]>([null, null, null]);
  const contextsRef = useRef<(AudioContext | null)[]>([null, null, null]);
  const framesRef = useRef<(number | null)[]>([null, null, null]);
  const openVersionsRef = useRef([0, 0, 0]);
  const lastLevelUpdateRef = useRef([0, 0, 0]);

  const stopMicrophone = useCallback((index: number) => {
    openVersionsRef.current[index] += 1;
    const frame = framesRef.current[index];
    if (frame !== null) cancelAnimationFrame(frame);
    framesRef.current[index] = null;
    streamsRef.current[index]?.getTracks().forEach((track) => {
      track.onended = null;
      track.onmute = null;
      track.onunmute = null;
      track.stop();
    });
    streamsRef.current[index] = null;
    void contextsRef.current[index]?.close();
    contextsRef.current[index] = null;
    setLevels((current) => current.map((level, currentIndex) => (currentIndex === index ? 0 : level)));
  }, []);

  const openMicrophone = useCallback(
    async (index: number, deviceId: string) => {
      stopMicrophone(index);
      if (!deviceId) return;
      const openVersion = openVersionsRef.current[index];

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { exact: deviceId },
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false
          }
        });
        if (openVersion !== openVersionsRef.current[index]) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        const track = stream.getAudioTracks()[0];
        if (!track || track.readyState !== "live") {
          stream.getTracks().forEach((streamTrack) => streamTrack.stop());
          throw new Error("Windows не создала активную аудиодорожку");
        }
        streamsRef.current[index] = stream;
        const context = new AudioContext();
        contextsRef.current[index] = context;
        if (context.state === "suspended") await context.resume();
        if (openVersion !== openVersionsRef.current[index]) {
          stopMicrophone(index);
          return;
        }
        const analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        context.createMediaStreamSource(stream).connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);
        const updateLevel = () => {
          analyser.getByteTimeDomainData(samples);
          const deviation = samples.reduce((total, value) => total + Math.abs(value - 128), 0) / samples.length;
          const now = performance.now();
          if (now - lastLevelUpdateRef.current[index] >= 100) {
            lastLevelUpdateRef.current[index] = now;
            setLevels((current) =>
              current.map((level, currentIndex) => (currentIndex === index ? Math.min(100, Math.round((deviation / 35) * 100)) : level))
            );
          }
          framesRef.current[index] = requestAnimationFrame(updateLevel);
        };

        track.onended = () => {
          stopMicrophone(index);
          setStatus(`Microphone ${index + 1} отключён. Переподключите устройство или выберите его заново.`);
        };
        track.onmute = () => setStatus(`Microphone ${index + 1}: Windows временно приостановила сигнал.`);
        track.onunmute = () => setStatus(`Microphone ${index + 1}: сигнал восстановлен.`);
        try {
          const savedLabels = JSON.parse(localStorage.getItem(labelsStorageKey) ?? "[]");
          const nextLabels = microphoneIndexes.map((labelIndex) =>
            labelIndex === index
              ? track.label
              : typeof savedLabels[labelIndex] === "string"
                ? savedLabels[labelIndex]
                : ""
          );
          localStorage.setItem(labelsStorageKey, JSON.stringify(nextLabels));
        } catch {
          localStorage.setItem(labelsStorageKey, JSON.stringify(microphoneIndexes.map((labelIndex) => labelIndex === index ? track.label : "")));
        }
        updateLevel();
      } catch (error) {
        stopMicrophone(index);
        setStatus(
          `Microphone ${index + 1} не открылся: ${
            error instanceof Error ? error.message : "неизвестная ошибка"
          }`
        );
      }
    },
    [stopMicrophone]
  );

  const refreshDevices = useCallback(async () => {
    try {
      const inputs = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "audioinput");
      setDevices(inputs);
      setStatus(inputs.length ? "Устройства загружены. Проверьте уровни каждого микрофона." : "Windows не обнаружила микрофоны.");
    } catch (error) {
      setStatus(`Нет доступа к микрофонам: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
    navigator.mediaDevices.addEventListener("devicechange", refreshDevices);
    return () => {
      navigator.mediaDevices.removeEventListener("devicechange", refreshDevices);
      microphoneIndexes.forEach(stopMicrophone);
    };
  }, [refreshDevices, stopMicrophone]);

  useEffect(() => {
    selectedDeviceIds.forEach((deviceId, index) => {
      if (deviceId) void openMicrophone(index, deviceId);
    });
  }, [openMicrophone, selectedDeviceIds]);

  const selectDevice = (index: number, deviceId: string) => {
    setSelectedDeviceIds((current) => {
      const next = current.map((id, currentIndex) => (currentIndex === index ? deviceId : id));
      localStorage.setItem(storageKey, JSON.stringify(next));
      return next;
    });
  };

  return (
    <section className="microphoneSettings">
      <header className="settingsSectionHeader">
        <div className="settingsSectionTitle">
          <SettingsCog />
          <h2>Микрофоны</h2>
        </div>
        <div className="settingsSectionMeta">
          <p className="settingsDescription">Назначения сохраняются на этом компьютере и используются в каждой игре.</p>
          <span className="settingsBadge">3 КАНАЛА</span>
        </div>
      </header>

      <div className="microphoneChannels">
        {microphoneIndexes.map((index) => (
          <MicrophoneChannelRow
            key={index}
            index={index}
            devices={devices}
            selectedDeviceIds={selectedDeviceIds}
            level={levels[index]}
            onSelectDevice={selectDevice}
          />
        ))}
        <div className="settingsFooter">
          <button type="button" className="secondaryButton refreshDevicesButton" onClick={() => void refreshDevices()}>
            Обновить устройства
          </button>
          <p className="microphoneStatus" role="status" aria-live="polite">{status}</p>
        </div>
      </div>
    </section>
  );
}
