import { useEffect, useRef, useState } from "react";
import "./home.css";
import backgroundImage from "../design/images/screen 1/background 1.png";
import strokesDarkImage from "../design/images/screen 1/line 2 1.png";
import strokesLightImage from "../design/images/screen 1/line 1 1.png";
import microphoneImage from "../design/images/screen 1/micro 1.png";
import logoImage from "../design/images/screen 1/logo hit.png";

const STAGE_WIDTH = 1804;
const STAGE_HEIGHT = 1015;

type HomeScreenProps = {
  onNewGame: () => void;
  onSettings: () => void;
  onOpenAudience: () => void;
};

export default function HomeScreen({ onNewGame, onSettings, onOpenAudience }: HomeScreenProps) {
  const frameRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [isImporting, setIsImporting] = useState(false);

  useEffect(() => {
    const frame = frameRef.current;
    const stage = stageRef.current;
    if (!frame || !stage) return;

    const fit = () => {
      const { width, height } = frame.getBoundingClientRect();
      const scale = Math.max(width / STAGE_WIDTH, height / STAGE_HEIGHT);
      stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
    };

    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const importPack = async () => {
    setIsImporting(true);
    try {
      const result = await window.electronAPI.importContentPack();
      if (result.status === "cancelled") return;
      if (result.status === "error") {
        window.alert(`Не удалось импортировать пакет.\n\n${result.message}`);
        return;
      }
      if (result.status === "already-installed") {
        window.alert(
          `Пакет «${result.packName}» версии ${result.packVersion} уже установлен. Дубликаты не создавались.`
        );
        return;
      }
      window.alert(
        `Пакет «${result.packName}» успешно импортирован. Добавлено песен: ${result.songCount}.`
      );
    } catch (error) {
      window.alert(
        `Не удалось импортировать пакет.\n\n${error instanceof Error ? error.message : "Неизвестная ошибка."}`
      );
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <main className="home" ref={frameRef}>
      <div className="homeStage" ref={stageRef}>
        <img className="homeBackground" src={backgroundImage} alt="" aria-hidden="true" />
        <img className="homeStrokesDark" src={strokesDarkImage} alt="" aria-hidden="true" />
        <img className="homeStrokesLight" src={strokesLightImage} alt="" aria-hidden="true" />
        <span className="homeMicrophoneHover" aria-hidden="true" />
        <img className="homeMicrophone" src={microphoneImage} alt="" aria-hidden="true" />
        <img className="homeLogo" src={logoImage} alt="Хитовое караоке" />

        <button type="button" className="homeStart" onClick={onNewGame}>
          <span className="homeStartTop">НОВАЯ</span>
          <span className="homeStartBottom">ИГРА</span>
        </button>

        <button type="button" className="homeAction homeActionSettings" onClick={onSettings}>
          <span className="homeActionTitle">НАСТРОЙКИ</span>
          <span className="homeActionMeta">микрофоны | звук | экран</span>
        </button>

        <button type="button" className="homeAction homeActionAudience" onClick={onOpenAudience}>
          <span className="homeActionTitle">ЭКРАН ГОСТЕЙ</span>
          <span className="homeActionMeta">второй экран | открыть</span>
        </button>

        <div className="homePackActions">
          <button
            type="button"
            className="homePackButton"
            onClick={() => void importPack()}
            disabled={isImporting}
          >
            {isImporting ? "Импорт пакета…" : "Импортировать пакет"}
          </button>
          <button
            type="button"
            className="homePackButton homePackButtonMore"
            onClick={() => void window.electronAPI.openMoreSongs()}
          >
            Больше песен
          </button>
        </div>
      </div>
    </main>
  );
}
