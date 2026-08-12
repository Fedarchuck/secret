import { useEffect, useRef } from "react";
import "./home.css";
import backgroundImage from "../design/images/screen 1/background 1.png";
import strokesDarkImage from "../design/images/screen 1/line 2 1.png";
import strokesLightImage from "../design/images/screen 1/line 1 1.png";
import microphoneImage from "../design/images/screen 1/micro 1.png";
import logoImage from "../design/images/screen 1/logo 1.png";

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

  return (
    <main className="home" ref={frameRef}>
      <div className="homeStage" ref={stageRef}>
        <img className="homeBackground" src={backgroundImage} alt="" aria-hidden="true" />
        <img className="homeStrokesDark" src={strokesDarkImage} alt="" aria-hidden="true" />
        <img className="homeStrokesLight" src={strokesLightImage} alt="" aria-hidden="true" />
        <span className="homeMicrophoneHover" aria-hidden="true" />
        <img className="homeMicrophone" src={microphoneImage} alt="" aria-hidden="true" />
        <img className="homeLogo" src={logoImage} alt="Подставное караоке" />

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
      </div>
    </main>
  );
}
