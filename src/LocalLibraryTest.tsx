import { useEffect, useMemo, useState } from "react";

export type LibrarySong = {
  id: string;
  title: string;
  artist: string;
  modes: number[];
  duration: number;
  chorusStart?: number;
  chorusEnd?: number;
  segments: Record<string, { microphone: number; start: number; end: number }[]>;
  folder: string;
  hasKaraokeVideo: boolean;
  karaokeVideoUrl: string | null;
  hasCover: boolean;
};

type Props = {
  onBack: () => void;
  selectedSong: LibrarySong | null;
  onChooseSong: (song: LibrarySong) => void;
};

const modeLabels: Record<number, string> = {
  1: "Соло",
  2: "Дуэт",
  3: "Трио"
};

export default function LocalLibraryTest({ onBack, selectedSong, onChooseSong }: Props) {
  const [songs, setSongs] = useState<LibrarySong[]>([]);
  const [activeMode, setActiveMode] = useState<number | null>(null);
  const [detailsSong, setDetailsSong] = useState<LibrarySong | null>(null);
  const [status, setStatus] = useState("Загружаем локальный каталог…");

  const loadSongs = async () => {
    try {
      const localSongs = await window.electronAPI.listSongs();
      setSongs(localSongs);
      setStatus(
        localSongs.length
          ? `Найдено локальных песен: ${localSongs.length}.`
          : "Песни не найдены. Проверьте content/free-pack и импортированные пакеты."
      );
    } catch (error) {
      setStatus(`Не удалось прочитать локальный каталог: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
    }
  };

  useEffect(() => {
    void loadSongs();
  }, []);

  const filteredSongs = useMemo(
    () => (activeMode === null ? songs : songs.filter((song) => song.modes.includes(activeMode))),
    [activeMode, songs]
  );

  const chooseSong = (song: LibrarySong) => {
    onChooseSong(song);
    setStatus(`Выбрана песня: «${song.title}». Выбор хранится в состоянии приложения.`);
  };

  return (
    <>
      <nav className="testNavigation" aria-label="Технические тесты">
        <button type="button" onClick={onBack}>
          Назад к аудиотестам
        </button>
        <button type="button" className="activePage" disabled>
          Локальная библиотека
        </button>
      </nav>
      <main>
        <h1>Локальная библиотека песен</h1>
        <p className="subtitle">Встроенный Free Pack и импортированные пакеты собраны в одной библиотеке.</p>

        <section>
          <span className="label">Фильтр по режиму</span>
          <div className="controls">
            <button type="button" className={activeMode === null ? "activeFilter" : ""} onClick={() => setActiveMode(null)}>
              Все
            </button>
            {[1, 2, 3].map((mode) => (
              <button
                type="button"
                key={mode}
                className={activeMode === mode ? "activeFilter" : ""}
                onClick={() => setActiveMode(mode)}
              >
                {modeLabels[mode]}
              </button>
            ))}
            <button type="button" onClick={() => void loadSongs()}>
              Обновить каталог
            </button>
          </div>
        </section>

        <section className="songList" aria-label="Список локальных песен">
          {filteredSongs.map((song) => (
            <button
              type="button"
              className={`songListItem ${detailsSong?.contentId === song.contentId ? "selectedSong" : ""}`}
              key={song.contentId}
              onClick={() => setDetailsSong(song)}
            >
              <strong>{song.title}</strong>
              <span>{song.artist}</span>
              <span>Режимы: {song.modes.map((mode) => modeLabels[mode]).join(", ")}</span>
            </button>
          ))}
          {!filteredSongs.length && <p>Для этого режима локальных песен нет.</p>}
        </section>

        {detailsSong && (
          <section className="songDetails">
            <h2>{detailsSong.title}</h2>
            <p>{detailsSong.artist}</p>
            <dl>
              <dt>ID</dt>
              <dd>{detailsSong.id}</dd>
              <dt>Режимы</dt>
              <dd>{detailsSong.modes.map((mode) => modeLabels[mode]).join(", ")}</dd>
              <dt>Длительность</dt>
              <dd>{detailsSong.duration} сек.</dd>
              {detailsSong.chorusStart !== undefined && detailsSong.chorusEnd !== undefined && (
                <>
                  <dt>Припев</dt>
                  <dd>
                    {detailsSong.chorusStart}–{detailsSong.chorusEnd} сек.
                  </dd>
                </>
              )}
              <dt>Файлы</dt>
              <dd>
                Видео: {detailsSong.hasKaraokeVideo ? "найдено" : "не найдено"}; обложка:{" "}
                {detailsSong.hasCover ? "найдена" : "не найдена"}
              </dd>
            </dl>
            <button type="button" className="primary" onClick={() => chooseSong(detailsSong)}>
              Выбрать песню
            </button>
          </section>
        )}

        {selectedSong && <p className="selectedSongState">Выбрано в приложении: {selectedSong.title}</p>}
        <p className="status">{status}</p>
      </main>
    </>
  );
}
