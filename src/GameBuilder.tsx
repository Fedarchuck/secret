import { useEffect, useMemo, useState } from "react";
import logoImage from "../design/images/screen 1/logo 1.png";
import builderBrushImage from "../design/images/screen 3/line 1 3.png";
import "./game-builder.css";

export type GameMode = 1 | 2 | 3;

export type GameSong = {
  id: string;
  title: string;
  artist: string;
  modes: number[];
  duration: number;
  chorusStart?: number;
  chorusEnd?: number;
  segments: Record<string, GameSegment[]>;
  folder: string;
  hasKaraokeVideo: boolean;
  karaokeVideoUrl: string | null;
  hasCover: boolean;
};

export type GameSegment = {
  microphone: number;
  start: number;
  end: number;
};

export type GameRound = {
  id: string;
  mode: GameMode;
  song: GameSong;
};

type Props = {
  rounds: GameRound[];
  onChangeRounds: (rounds: GameRound[]) => void;
  onStartGame: () => void;
  onBack: () => void;
};

const modeLabels: Record<GameMode, string> = {
  1: "Соло",
  2: "Дуэт",
  3: "Трио"
};

const formatDuration = (seconds: number) => {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
};

type Draft = {
  editingRoundId: string | null;
  mode: GameMode | null;
  song: GameSong | null;
};

export default function GameBuilder({ rounds, onChangeRounds, onStartGame, onBack }: Props) {
  const [songs, setSongs] = useState<GameSong[]>([]);
  const [status, setStatus] = useState("Загружаем локальную библиотеку…");
  const [draft, setDraft] = useState<Draft | null>(null);

  const loadSongs = async () => {
    try {
      const localSongs = await window.electronAPI.listSongs();
      setSongs(localSongs);
      setStatus(
        localSongs.length
          ? `Доступно локальных песен: ${localSongs.length}.`
          : "Локальных песен нет. Добавьте metadata.json в content/songs."
      );
    } catch (error) {
      setStatus(`Не удалось прочитать библиотеку: ${error instanceof Error ? error.message : "неизвестная ошибка"}`);
    }
  };

  useEffect(() => {
    void loadSongs();
  }, []);

  const compatibleSongs = useMemo(
    () => (draft?.mode ? songs.filter((song) => song.modes.includes(draft.mode!)) : []),
    [draft?.mode, songs]
  );

  const addRound = () => {
    setDraft({ editingRoundId: null, mode: null, song: null });
  };

  const editRound = (round: GameRound) => {
    setDraft({ editingRoundId: round.id, mode: round.mode, song: round.song });
  };

  const selectMode = (mode: GameMode) => {
    setDraft((current) => {
      if (!current) return current;
      const existingSongIsCompatible = current.song?.modes.includes(mode);
      return {
        ...current,
        mode,
        song: existingSongIsCompatible ? current.song : null
      };
    });
  };

  const saveDraft = () => {
    if (!draft?.mode || !draft.song) return;

    if (draft.editingRoundId) {
      onChangeRounds(
        rounds.map((round) =>
          round.id === draft.editingRoundId ? { ...round, mode: draft.mode!, song: draft.song! } : round
        )
      );
      setStatus("Раунд изменён.");
    } else {
      onChangeRounds([
        ...rounds,
        {
          id: crypto.randomUUID(),
          mode: draft.mode,
          song: draft.song
        }
      ]);
      setStatus("Раунд добавлен в игру.");
    }
    setDraft(null);
  };

  const deleteRound = (roundId: string) => {
    onChangeRounds(rounds.filter((round) => round.id !== roundId));
    setStatus("Раунд удалён.");
  };

  const moveRound = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= rounds.length) return;
    const updated = [...rounds];
    [updated[index], updated[nextIndex]] = [updated[nextIndex], updated[index]];
    onChangeRounds(updated);
  };

  return (
    <main className="gameBuilder">
      <img className="builderBrush" src={builderBrushImage} alt="" aria-hidden="true" />
      <header className="builderHeader">
        <div className="builderTopbar">
          <button type="button" className="builderBack" onClick={onBack}>
            <span aria-hidden="true">←</span> На главную
          </button>
          <span className="builderEdition">ВЫПУСК № {String(rounds.length || 1).padStart(2, "0")}</span>
        </div>

        <div className="builderHeading">
          <img className="builderLogo" src={logoImage} alt="Подставное караоке" />
          <div className="builderTitle">
            <span className="builderKicker">ПРОГРАММА ВЕЧЕРА · СЕТ-ЛИСТ</span>
            <h1>СОЗДАНИЕ ИГРЫ</h1>
          </div>
        </div>
      </header>

      <div className="builderBody">
        <section className="setlist" aria-labelledby="setlist-title">
          <div className="setlistHeader">
            <div>
              <span className="builderSectionIndex">01 / СОСТАВ</span>
              <h2 id="setlist-title">Сет-лист</h2>
            </div>
            <p>Соберите порядок выступлений. Каждый раунд — отдельная песня и состав участников.</p>
          </div>

          <div className="roundQueue">
            {rounds.map((round, index) => (
              <article className="roundCard" key={round.id}>
                <span className="roundNumber" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                <div className="roundMain">
                  <span className="roundMode">{modeLabels[round.mode]} · {formatDuration(round.song.duration)}</span>
                  <h3>{round.song.title}</h3>
                  <span className="roundArtist">{round.song.artist}</span>
                </div>
                <div className="roundActions">
                  <button type="button" className="roundEdit" onClick={() => editRound(round)}>
                    Изменить
                  </button>
                  <div className="roundOrder" aria-label={`Порядок раунда ${index + 1}`}>
                    <button
                      type="button"
                      onClick={() => moveRound(index, -1)}
                      disabled={index === 0}
                      aria-label={`Переместить раунд ${index + 1} выше`}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      onClick={() => moveRound(index, 1)}
                      disabled={index === rounds.length - 1}
                      aria-label={`Переместить раунд ${index + 1} ниже`}
                    >
                      ↓
                    </button>
                  </div>
                  <button
                    type="button"
                    className="roundDelete"
                    onClick={() => deleteRound(round.id)}
                    aria-label={`Удалить раунд ${index + 1}: ${round.song.title}`}
                  >
                    Удалить
                  </button>
                </div>
              </article>
            ))}

            {!rounds.length && (
              <div className="emptySetlist">
                <span className="emptySetlistMark" aria-hidden="true">01</span>
                <div>
                  <strong>Программа пока пуста</strong>
                  <p>Начните с режима исполнения, затем выберите песню из локальной библиотеки.</p>
                </div>
              </div>
            )}
          </div>

          {!draft && (
            <button type="button" className="addRound" onClick={addRound}>
              <span aria-hidden="true">＋</span>
              <span>
                <strong>Добавить раунд</strong>
                <small>режим + песня</small>
              </span>
            </button>
          )}
        </section>

        <aside className={`builderRail ${draft ? "builderRailEditing" : ""}`}>
          {draft ? (
            <section className="roundEditor" aria-labelledby="round-editor-title">
              <div className="editorHeading">
                <span className="builderSectionIndex">02 / РЕДАКТОР</span>
                <h2 id="round-editor-title">
                  {draft.editingRoundId ? "Изменить раунд" : "Новый раунд"}
                </h2>
                <button type="button" className="editorClose" onClick={() => setDraft(null)} aria-label="Закрыть редактор">
                  ×
                </button>
              </div>

              <fieldset className="modePicker">
                <legend>01. Состав участников</legend>
                <div>
                  {([1, 2, 3] as GameMode[]).map((mode) => (
                    <button
                      type="button"
                      className={draft.mode === mode ? "activeFilter" : ""}
                      key={mode}
                      onClick={() => selectMode(mode)}
                      aria-pressed={draft.mode === mode}
                    >
                      <span>{mode}</span>
                      {modeLabels[mode]}
                    </button>
                  ))}
                </div>
              </fieldset>

              <div className="songPicker">
                <span className="editorLabel">02. Песня</span>
                {!draft.mode && <p className="editorHint">Сначала выберите состав — покажем подходящие песни.</p>}
                {draft.mode && !compatibleSongs.length && (
                  <p className="editorHint">Для режима «{modeLabels[draft.mode]}» песен пока нет.</p>
                )}
                {draft.mode && compatibleSongs.length > 0 && (
                  <div className="songList">
                    {compatibleSongs.map((song) => (
                      <button
                        type="button"
                        className={`songListItem ${draft.song?.id === song.id ? "selectedSong" : ""}`}
                        key={song.id}
                        onClick={() => setDraft((current) => (current ? { ...current, song } : current))}
                        aria-pressed={draft.song?.id === song.id}
                      >
                        <span className="songSelectionMark" aria-hidden="true" />
                        <span className="songText">
                          <strong>{song.title}</strong>
                          <span>{song.artist}</span>
                        </span>
                        <small>{formatDuration(song.duration)}</small>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="editorActions">
                <button type="button" className="editorSave" onClick={saveDraft} disabled={!draft.mode || !draft.song}>
                  {draft.editingRoundId ? "Сохранить изменения" : "Добавить в программу"} <span aria-hidden="true">→</span>
                </button>
                <button type="button" className="editorCancel" onClick={() => setDraft(null)}>
                  Отмена
                </button>
              </div>
            </section>
          ) : (
            <>
              <section className="builderNotes">
                <span className="builderSectionIndex">02 / БИБЛИОТЕКА</span>
                <h2>Музыкальный архив</h2>
                <div className="libraryCount">
                  <strong>{String(songs.length).padStart(2, "0")}</strong>
                  <span>ПЕСЕН<br />ДОСТУПНО</span>
                </div>
                <button type="button" className="refreshLibrary" onClick={() => void loadSongs()}>
                  Обновить библиотеку <span aria-hidden="true">↻</span>
                </button>
                <p className="builderStatus" role="status" aria-live="polite">{status}</p>
              </section>

              <section className="builderStart">
                <span>ПРОГРАММА ГОТОВА?</span>
                <button type="button" onClick={onStartGame} disabled={!rounds.length}>
                  Начать игру <span aria-hidden="true">→</span>
                </button>
                {!rounds.length && <small>Добавьте хотя бы один раунд</small>}
              </section>
            </>
          )}
        </aside>
      </div>
    </main>
  );
}
