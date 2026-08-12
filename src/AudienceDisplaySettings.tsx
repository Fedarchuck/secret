import { useCallback, useEffect, useState } from "react";
import type { AudienceDisplaySettings as DisplaySettings } from "../shared/display-settings";
import settingsIcon from "../design/images/screen 2/settings.png";

function SettingsCog() {
  return <img className="settingsCog" src={settingsIcon} alt="" aria-hidden="true" />;
}

export default function AudienceDisplaySettings() {
  const [settings, setSettings] = useState<DisplaySettings | null>(null);
  const [status, setStatus] = useState("Загружаем список дисплеев Windows…");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const nextSettings = await window.electronAPI.getAudienceDisplays();
      setSettings(nextSettings);
      setStatus(nextSettings.status);
    } catch (error) {
      setStatus(`Не удалось получить дисплеи: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selectDisplay = async (displayId: number) => {
    setBusy(true);
    try {
      const nextSettings = await window.electronAPI.setAudienceDisplay(displayId);
      setSettings(nextSettings);
      setStatus("Выбор сохранён. Он будет использован при открытии экрана гостей.");
    } catch (error) {
      setStatus(`Не удалось сохранить дисплей: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const openAudience = async () => {
    setBusy(true);
    try {
      const result = await window.electronAPI.openAudienceWindow();
      setSettings(result);
      const { x, y, width, height } = result.windowBounds;
      setStatus(
        `${result.status} Окно открыто с bounds: x=${x}, y=${y}, ${width}×${height}.`
      );
    } catch (error) {
      setStatus(`Не удалось открыть экран гостей: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="audienceDisplaySettings">
      <header className="audienceDisplayHeader">
        <SettingsCog />
        <h2>Экран гостей</h2>
      </header>

      <div className="audienceDisplayControls">
        <label htmlFor="audience-display">Физический дисплей Windows</label>
        <select
          id="audience-display"
          value={settings?.effectiveDisplayId ?? ""}
          disabled={busy || !settings}
          onChange={(event) => void selectDisplay(Number(event.target.value))}
        >
          {!settings && <option value="">Загрузка…</option>}
          {settings?.displays.map((display) => (
            <option key={display.id} value={display.id}>
              {display.label}
            </option>
          ))}
        </select>
        <div className="audienceDisplayActions">
          <button type="button" disabled={busy} onClick={() => void refresh()}>
            Обновить список
          </button>
          <button type="button" disabled={busy || !settings} onClick={() => void openAudience()}>
            Открыть экран
          </button>
        </div>
        <p role="status" aria-live="polite">{status}</p>
      </div>
    </section>
  );
}
