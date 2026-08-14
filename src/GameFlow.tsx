import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { GameRound } from "./GameBuilder";
import GameRoundRunner, { type RoundRecording } from "./GameRoundRunner";
import reviewLogo from "../design/images/screen 1/logo 1.png";
import reviewBrush from "../design/images/screen 3/line 1 3.png";
import "./review-studio.css";

type Props = {
  rounds: GameRound[];
  onBackToBuilder: () => void;
  onNewGame: () => void;
};

type GameState =
  | "ROUND_READY"
  | "ROUND_RUNNING"
  | "ROUND_SAVED"
  | "NEXT_ROUND"
  | "GAME_FINISHED"
  | "REVIEW_STUDIO";

type StoredRecording = RoundRecording & {
  roundNumber: number;
  songTitle: string;
  artist: string;
  mode: number;
  chorusStart?: number;
  chorusEnd?: number;
};

type PlaybackMode = "full" | "chorus" | null;

const modeLabels = { 1: "Соло", 2: "Дуэт", 3: "Трио" } as const;
const formatTime = (seconds: number) =>
  `${Math.floor(Math.max(0, seconds) / 60)}:${Math.floor(Math.max(0, seconds) % 60)
    .toString()
    .padStart(2, "0")}`;

export default function GameFlow({ rounds, onBackToBuilder, onNewGame }: Props) {
  const [roundIndex, setRoundIndex] = useState(0);
  const [gameState, setGameState] = useState<GameState>("ROUND_READY");
  const [gameRecordings, setGameRecordings] = useState<StoredRecording[]>([]);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>(null);
  const [activeRoundNumber, setActiveRoundNumber] = useState<number | null>(null);
  const [playbackElapsed, setPlaybackElapsed] = useState(0);
  const [playbackTotal, setPlaybackTotal] = useState(0);
  const [isPlaybackPaused, setIsPlaybackPaused] = useState(false);
  const [isPlaybackComplete, setIsPlaybackComplete] = useState(false);
  const [audienceRevealed, setAudienceRevealed] = useState(false);
  const playersRef = useRef<(HTMLAudioElement | null)[]>([]);
  const playbackQueueRef = useRef<number[]>([]);
  const queuePositionRef = useRef(0);
  const chorusEndRef = useRef<number | null>(null);
  const recordingUrlsRef = useRef<string[]>([]);
  recordingUrlsRef.current = gameRecordings.map((recording) => recording.url);

  const currentRound = rounds[roundIndex];
  const roundGroups = useMemo(
    () =>
      Array.from(new Set(gameRecordings.map((recording) => recording.roundNumber))).map((roundNumber) => ({
        roundNumber,
        recordings: gameRecordings
          .map((recording, index) => ({ recording, index }))
          .filter(({ recording }) => recording.roundNumber === roundNumber)
          .sort((first, second) => first.recording.segmentStart - second.recording.segmentStart)
      })),
    [gameRecordings]
  );

  useEffect(() => {
    if (gameState !== "ROUND_SAVED") return;
    setGameState(roundIndex === rounds.length - 1 ? "GAME_FINISHED" : "NEXT_ROUND");
  }, [gameState, roundIndex, rounds.length]);

  useEffect(
    () => () => {
      playersRef.current.forEach((player) => player?.pause());
      recordingUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    },
    []
  );

  useEffect(() => {
    if (gameState === "NEXT_ROUND") {
      setRoundIndex((index) => index + 1);
      setGameState("ROUND_READY");
    }
    if (gameState === "GAME_FINISHED") {
      window.electronAPI.setAudienceState({ screen: "final" });
      setGameState("REVIEW_STUDIO");
    }
  }, [gameState]);

  const stopAllPlayback = () => {
    playersRef.current.forEach((player) => {
      if (player) {
        player.pause();
        player.currentTime = 0;
      }
    });
    playbackQueueRef.current = [];
    queuePositionRef.current = 0;
    chorusEndRef.current = null;
    setPlayingIndex(null);
    setPlaybackMode(null);
    setPlaybackElapsed(0);
    setPlaybackTotal(0);
    setIsPlaybackPaused(false);
    setIsPlaybackComplete(false);
  };

  const playIndex = (index: number, mode: Exclude<PlaybackMode, null>) => {
    const player = playersRef.current[index];
    if (!player) return;
    setPlayingIndex(index);
    setPlaybackMode(mode);
    setIsPlaybackPaused(false);
    setIsPlaybackComplete(false);
    void player.play().catch(() => {
      setPlayingIndex(null);
      setPlaybackMode(null);
    });
  };

  const playFullRound = (indexes: number[]) => {
    stopAllPlayback();
    if (!indexes.length) return;
    playbackQueueRef.current = indexes;
    queuePositionRef.current = 0;
    setPlaybackTotal(
      indexes.reduce((total, index) => {
        const recording = gameRecordings[index];
        return total + Math.max(0, recording.segmentEnd - recording.segmentStart);
      }, 0)
    );
    playIndex(indexes[0], "full");
  };

  const playChorus = (index: number, start: number, end: number) => {
    stopAllPlayback();
    const player = playersRef.current[index];
    if (!player) return;
    chorusEndRef.current = end;
    player.currentTime = start;
    setPlaybackTotal(Math.max(0, end - start));
    playIndex(index, "chorus");
  };

  const handleEnded = (index: number) => {
    if (playbackMode !== "full" || playbackQueueRef.current[queuePositionRef.current] !== index) {
      setPlayingIndex(null);
      setPlaybackMode(null);
      setPlaybackElapsed(playbackTotal);
      setIsPlaybackComplete(true);
      return;
    }

    queuePositionRef.current += 1;
    const nextIndex = playbackQueueRef.current[queuePositionRef.current];
    if (nextIndex === undefined) {
      setPlayingIndex(null);
      setPlaybackMode(null);
      setPlaybackElapsed(playbackTotal);
      setIsPlaybackComplete(true);
      return;
    }
    playIndex(nextIndex, "full");
  };

  const handleTimeUpdate = (index: number) => {
    const chorusEnd = chorusEndRef.current;
    const player = playersRef.current[index];
    if (playingIndex === index && player) {
      if (playbackMode === "chorus") {
        const chorusStart = gameRecordings[index]?.chorusStart ?? 0;
        setPlaybackElapsed(Math.max(0, player.currentTime - chorusStart));
      } else if (playbackMode === "full") {
        const completedDuration = playbackQueueRef.current
          .slice(0, queuePositionRef.current)
          .reduce((total, recordingIndex) => {
            const recording = gameRecordings[recordingIndex];
            return total + Math.max(0, recording.segmentEnd - recording.segmentStart);
          }, 0);
        setPlaybackElapsed(completedDuration + player.currentTime);
      }
    }
    if (playbackMode === "chorus" && playingIndex === index && chorusEnd !== null && player && player.currentTime >= chorusEnd) {
      player.pause();
      player.currentTime = chorusEnd;
      chorusEndRef.current = null;
      setPlayingIndex(null);
      setPlaybackMode(null);
      setPlaybackElapsed(Math.max(0, chorusEnd - (gameRecordings[index]?.chorusStart ?? 0)));
      setIsPlaybackComplete(true);
    }
  };

  const togglePlayback = () => {
    if (playingIndex === null) return;
    const player = playersRef.current[playingIndex];
    if (!player) return;
    if (player.paused) {
      void player.play().then(() => setIsPlaybackPaused(false));
    } else {
      player.pause();
      setIsPlaybackPaused(true);
    }
  };

  const seekToElapsed = (requestedElapsed: number) => {
    if (!playbackMode || playbackTotal <= 0) return;
    const elapsed = Math.max(0, Math.min(requestedElapsed, Math.max(0, playbackTotal - 0.01)));

    if (playbackMode === "chorus") {
      if (playingIndex === null) return;
      const player = playersRef.current[playingIndex];
      const recording = gameRecordings[playingIndex];
      if (!player || recording?.chorusStart === undefined) return;
      player.currentTime = recording.chorusStart + elapsed;
      setPlaybackElapsed(elapsed);
      setIsPlaybackComplete(false);
      if (!isPlaybackPaused) {
        void player.play().catch(() => setIsPlaybackPaused(true));
      }
      return;
    }

    const queue = playbackQueueRef.current;
    if (!queue.length) return;
    let accumulated = 0;
    let targetPosition = queue.length - 1;
    for (let position = 0; position < queue.length; position += 1) {
      const recording = gameRecordings[queue[position]];
      const duration = Math.max(0, recording.segmentEnd - recording.segmentStart);
      if (elapsed < accumulated + duration || position === queue.length - 1) {
        targetPosition = position;
        break;
      }
      accumulated += duration;
    }

    const targetIndex = queue[targetPosition];
    const targetPlayer = playersRef.current[targetIndex];
    if (!targetPlayer) return;
    playersRef.current.forEach((player, index) => {
      if (index !== targetIndex) player?.pause();
    });
    queuePositionRef.current = targetPosition;
    targetPlayer.currentTime = Math.max(0, elapsed - accumulated);
    setPlayingIndex(targetIndex);
    setPlaybackElapsed(elapsed);
    setIsPlaybackComplete(false);
    if (isPlaybackPaused) {
      targetPlayer.pause();
    } else {
      void targetPlayer.play().catch(() => setIsPlaybackPaused(true));
    }
  };

  const seekFromPointer = (event: MouseEvent<HTMLDivElement>) => {
    if (!playbackMode || playbackTotal <= 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    seekToElapsed(ratio * playbackTotal);
  };

  const seekFromKeyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!playbackMode || playbackTotal <= 0) return;
    let target: number | null = null;
    if (event.key === "ArrowLeft") target = playbackElapsed - 5;
    if (event.key === "ArrowRight") target = playbackElapsed + 5;
    if (event.key === "Home") target = 0;
    if (event.key === "End") target = playbackTotal;
    if (target === null) return;
    event.preventDefault();
    seekToElapsed(target);
  };

  if (!currentRound && gameState !== "REVIEW_STUDIO") {
    return (
      <main>
        <p className="status">В очереди нет раундов.</p>
        <button type="button" onClick={onBackToBuilder}>
          К сборке игры
        </button>
      </main>
    );
  }

  if (gameState === "REVIEW_STUDIO") {
    const activeGroup =
      roundGroups.find(({ roundNumber }) => roundNumber === activeRoundNumber) ?? roundGroups[0];
    const activeRecordings = activeGroup?.recordings ?? [];
    const activeRecording = activeRecordings.find(({ index }) => index === playingIndex)?.recording;
    const first = activeRecordings[0]?.recording;
    const isSolo = first?.mode === 1;
    const hasChorus =
      isSolo && first?.chorusStart !== undefined && first?.chorusEnd !== undefined;
    const progress = playbackTotal > 0 ? Math.min(100, (playbackElapsed / playbackTotal) * 100) : 0;
    const playbackState = playingIndex !== null
      ? isPlaybackPaused
        ? "ПАУЗА"
        : "ВОСПРОИЗВЕДЕНИЕ"
      : isPlaybackComplete
        ? "ЗАПИСЬ ПРОСЛУШАНА"
        : "ГОТОВО К ПРОСЛУШИВАНИЮ";

    return (
      <main className="reviewStudio">
        <img className="reviewStudioBrush" src={reviewBrush} alt="" aria-hidden="true" />

        <header className="reviewStudioHeader">
          <img className="reviewStudioLogo" src={reviewLogo} alt="Подставное караоке" />
          <div className="reviewStudioHeaderRule">
            <span>ЭКРАН ВЕДУЩЕГО</span>
            <span>АРХИВ ЗАПИСЕЙ · {roundGroups.length}</span>
          </div>
          <div className="reviewStudioActions">
            <button
              type="button"
              className={`reviewStudioReveal${audienceRevealed ? " isActive" : ""}`}
              aria-pressed={audienceRevealed}
              onClick={() => {
                setAudienceRevealed(true);
                window.electronAPI.setAudienceState({ screen: "reveal" });
              }}
            >
              Подставное караоке
            </button>
            <button
              type="button"
              className="reviewStudioNewGame"
              onClick={() => {
                stopAllPlayback();
                window.electronAPI.setAudienceState({ screen: "idle" });
                onNewGame();
              }}
            >
              НОВАЯ ИГРА <span aria-hidden="true">→</span>
            </button>
          </div>
        </header>

        {first ? (
          <>
            <section className="reviewStudioIntro" aria-labelledby="review-song-title">
              <div className="reviewStudioNumber" aria-hidden="true">
                {String(activeGroup.roundNumber).padStart(2, "0")}
              </div>
              <div className="reviewStudioTitleBlock">
                <span className="reviewStudioKicker">
                  РАУНД {activeGroup.roundNumber} · {modeLabels[first.mode as 1 | 2 | 3]}
                </span>
                <h1 id="review-song-title">{first.songTitle}</h1>
                <p>{first.artist}</p>
              </div>
              <div className={`reviewStudioState${playingIndex !== null && !isPlaybackPaused ? " isPlaying" : ""}`}>
                <i aria-hidden="true" />
                {playbackState}
              </div>
            </section>

            <div className="reviewStudioWorkspace">
              <section className="reviewStudioStage" aria-label="Текущая запись">
                <div className="reviewStudioStageHeading">
                  <span>МОНТАЖНАЯ ЛЕНТА / {activeRecordings.length} ФРАГМ.</span>
                  <span>
                    {activeRecording
                      ? `СЕЙЧАС: УЧАСТНИК ${activeRecording.microphoneIndex + 1}`
                      : "ВЫБЕРИТЕ РЕЖИМ"}
                  </span>
                </div>

                <div className="reviewStudioModes" aria-label="Режим прослушивания">
                  <button
                    type="button"
                    className={playbackMode === "full" ? "isActive" : ""}
                    aria-pressed={playbackMode === "full"}
                    onClick={() => playFullRound(activeRecordings.map(({ index }) => index))}
                  >
                    <span>01 / ПОЛНАЯ ЗАПИСЬ</span>
                    <strong>{isSolo ? "Слушать полностью" : "Слушать выступление"}</strong>
                    <i aria-hidden="true">→</i>
                  </button>
                  {hasChorus && (
                    <button
                      type="button"
                      className={`reviewStudioChorus${playbackMode === "chorus" ? " isActive" : ""}`}
                      aria-pressed={playbackMode === "chorus"}
                      onClick={() =>
                        playChorus(activeRecordings[0].index, first.chorusStart!, first.chorusEnd!)
                      }
                    >
                      <span>02 / ВЫДЕЛЕННЫЙ ФРАГМЕНТ</span>
                      <strong>Только припев</strong>
                      <small>
                        {formatTime(first.chorusStart!)}—{formatTime(first.chorusEnd!)}
                      </small>
                    </button>
                  )}
                </div>

                <div className="reviewStudioTransport">
                  <button
                    type="button"
                    className="reviewStudioPlay"
                    disabled={playingIndex === null}
                    onClick={togglePlayback}
                    aria-label={isPlaybackPaused ? "Продолжить воспроизведение" : "Поставить на паузу"}
                  >
                    <span aria-hidden="true">{isPlaybackPaused ? "▶" : "Ⅱ"}</span>
                  </button>
                  <div className="reviewStudioTimeline">
                    <div className="reviewStudioTimelineMeta">
                      <span>{playbackMode === "chorus" ? "ТОЛЬКО ПРИПЕВ" : playbackMode === "full" ? "ВСЯ ЗАПИСЬ" : "ХРОНОМЕТРАЖ"}</span>
                      <strong>
                        {formatTime(playbackElapsed)} <i>/</i> {formatTime(playbackTotal || activeRecordings.reduce(
                          (total, { recording }) => total + recording.segmentEnd - recording.segmentStart,
                          0
                        ))}
                      </strong>
                    </div>
                    <div
                      className={`reviewStudioProgress${playbackMode ? " isSeekable" : ""}`}
                      role="slider"
                      aria-label="Позиция воспроизведения записи"
                      aria-valuemin={0}
                      aria-valuemax={Math.round(playbackTotal)}
                      aria-valuenow={Math.round(playbackElapsed)}
                      aria-disabled={!playbackMode}
                      tabIndex={playbackMode ? 0 : -1}
                      onClick={seekFromPointer}
                      onKeyDown={seekFromKeyboard}
                    >
                      <span style={{ width: `${progress}%` }} />
                      {hasChorus && playbackMode !== "chorus" && (
                        <i
                          className="reviewStudioChorusMark"
                          style={{
                            left: `${Math.min(100, (first.chorusStart! / Math.max(first.segmentEnd, 1)) * 100)}%`,
                            width: `${Math.min(100, ((first.chorusEnd! - first.chorusStart!) / Math.max(first.segmentEnd, 1)) * 100)}%`
                          }}
                          aria-hidden="true"
                        />
                      )}
                    </div>
                  </div>
                </div>

                <ol className="reviewStudioFlow" aria-label="Последовательность записей участников">
                  {activeRecordings.map(({ recording, index }, position) => {
                    const isCurrent = playingIndex === index;
                    const isPast =
                      playbackMode === "full" &&
                      playbackQueueRef.current.indexOf(index) < queuePositionRef.current;
                    return (
                      <li
                        className={`${isCurrent ? "isCurrent" : ""}${isPast ? " isPast" : ""}`}
                        key={`${recording.microphoneIndex}-${recording.segmentStart}`}
                      >
                        <span className="reviewStudioFlowIndex">{String(position + 1).padStart(2, "0")}</span>
                        <span className="reviewStudioFlowDot" aria-hidden="true" />
                        <span className="reviewStudioFlowName">
                          <small>ГОЛОСОВАЯ ДОРОЖКА</small>
                          <strong>Участник {recording.microphoneIndex + 1}</strong>
                        </span>
                        <span className="reviewStudioFlowTime">
                          {formatTime(recording.segmentStart)}—{formatTime(recording.segmentEnd)}
                        </span>
                        <audio
                          src={recording.url}
                          preload="metadata"
                          ref={(element) => {
                            playersRef.current[index] = element;
                          }}
                          onTimeUpdate={() => handleTimeUpdate(index)}
                          onEnded={() => handleEnded(index)}
                        />
                      </li>
                    );
                  })}
                </ol>
              </section>

              <aside className="reviewStudioArchive" aria-label="Записи по раундам">
                <div className="reviewStudioArchiveHeading">
                  <span>ПРОГРАММА ВЕЧЕРА</span>
                  <span>{roundGroups.length} РАУНД.</span>
                </div>
                <nav>
                  {roundGroups.map(({ roundNumber, recordings }) => {
                    const recording = recordings[0]?.recording;
                    if (!recording) return null;
                    const isActive = roundNumber === activeGroup.roundNumber;
                    return (
                      <button
                        type="button"
                        className={isActive ? "isActive" : ""}
                        aria-current={isActive ? "true" : undefined}
                        key={roundNumber}
                        onClick={() => {
                          stopAllPlayback();
                          setActiveRoundNumber(roundNumber);
                        }}
                      >
                        <span>{String(roundNumber).padStart(2, "0")}</span>
                        <strong>{recording.songTitle}</strong>
                        <small>{modeLabels[recording.mode as 1 | 2 | 3]}</small>
                        <i aria-hidden="true">→</i>
                      </button>
                    );
                  })}
                </nav>
                <div className="reviewStudioArchiveNote">
                  <span>ПОРЯДОК ВОСПРОИЗВЕДЕНИЯ</span>
                  <p>
                    Голоса звучат по очереди, в порядке записи. Активная дорожка отмечена на ленте.
                  </p>
                </div>
              </aside>
            </div>
          </>
        ) : (
          <section className="reviewStudioEmpty">
            <span>АРХИВ / 00</span>
            <h1>Записей пока нет</h1>
            <p>Завершите хотя бы один раунд, чтобы открыть студию прослушивания.</p>
          </section>
        )}
      </main>
    );
  }

  return (
    <GameRoundRunner
      key={currentRound.id}
      round={currentRound}
      roundNumber={roundIndex + 1}
        roundTotal={rounds.length}
      onRoundStarted={() => setGameState("ROUND_RUNNING")}
      onComplete={(completedRecordings) => {
        setGameRecordings((current) => [
          ...current,
          ...completedRecordings.map((recording) => ({
            ...recording,
            roundNumber: roundIndex + 1,
            songTitle: currentRound.song.title,
            artist: currentRound.song.artist,
            mode: currentRound.mode,
            chorusStart: currentRound.mode === 1 ? currentRound.song.chorusStart : undefined,
            chorusEnd: currentRound.mode === 1 ? currentRound.song.chorusEnd : undefined
          }))
        ]);
        setGameState("ROUND_SAVED");
      }}
      onBack={onBackToBuilder}
    />
  );
}
