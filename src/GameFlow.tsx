import { useEffect, useMemo, useRef, useState } from "react";
import type { GameRound } from "./GameBuilder";
import GameRoundRunner, { type RoundRecording } from "./GameRoundRunner";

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

export default function GameFlow({ rounds, onBackToBuilder, onNewGame }: Props) {
  const [roundIndex, setRoundIndex] = useState(0);
  const [gameState, setGameState] = useState<GameState>("ROUND_READY");
  const [gameRecordings, setGameRecordings] = useState<StoredRecording[]>([]);
  const [playingIndex, setPlayingIndex] = useState<number | null>(null);
  const [playbackMode, setPlaybackMode] = useState<PlaybackMode>(null);
  const playersRef = useRef<(HTMLAudioElement | null)[]>([]);
  const playbackQueueRef = useRef<number[]>([]);
  const queuePositionRef = useRef(0);
  const chorusEndRef = useRef<number | null>(null);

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
  };

  const playIndex = (index: number, mode: Exclude<PlaybackMode, null>) => {
    const player = playersRef.current[index];
    if (!player) return;
    setPlayingIndex(index);
    setPlaybackMode(mode);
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
    playIndex(indexes[0], "full");
  };

  const playChorus = (index: number, start: number, end: number) => {
    stopAllPlayback();
    const player = playersRef.current[index];
    if (!player) return;
    chorusEndRef.current = end;
    player.currentTime = start;
    playIndex(index, "chorus");
  };

  const handleEnded = (index: number) => {
    if (playbackMode !== "full" || playbackQueueRef.current[queuePositionRef.current] !== index) {
      setPlayingIndex(null);
      setPlaybackMode(null);
      return;
    }

    queuePositionRef.current += 1;
    const nextIndex = playbackQueueRef.current[queuePositionRef.current];
    if (nextIndex === undefined) {
      setPlayingIndex(null);
      setPlaybackMode(null);
      return;
    }
    playIndex(nextIndex, "full");
  };

  const handleTimeUpdate = (index: number) => {
    const chorusEnd = chorusEndRef.current;
    const player = playersRef.current[index];
    if (playbackMode === "chorus" && playingIndex === index && chorusEnd !== null && player && player.currentTime >= chorusEnd) {
      player.pause();
      player.currentTime = chorusEnd;
      chorusEndRef.current = null;
      setPlayingIndex(null);
      setPlaybackMode(null);
    }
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
    return (
      <main>
        <h1>СТУДИЯ ПРОСЛУШИВАНИЯ</h1>
        <p className="subtitle">Игра завершена. Здесь доступны все накопленные записи.</p>
        <button
          type="button"
          onClick={() => {
            window.electronAPI.setAudienceState({ screen: "idle" });
            onNewGame();
          }}
        >
          НОВАЯ ИГРА
        </button>
        <section className="resultRecordings">
          {roundGroups.map(({ roundNumber, recordings }) => {
            const first = recordings[0]?.recording;
            if (!first) return null;
            const isSolo = first.mode === 1;
            const hasChorus = isSolo && first.chorusStart !== undefined && first.chorusEnd !== undefined;
            return (
              <div key={roundNumber}>
                <strong>
                  Раунд {roundNumber}: {first.songTitle}
                </strong>
                <span>{first.artist}</span>
                <section className="controls">
                  <button type="button" className="primary" onClick={() => playFullRound(recordings.map(({ index }) => index))}>
                    ▶ {isSolo ? "Послушать целиком" : "Послушать выступление"}
                  </button>
                  {hasChorus && (
                    <button type="button" onClick={() => playChorus(recordings[0].index, first.chorusStart!, first.chorusEnd!)}>
                      ▶ Только припев
                    </button>
                  )}
                </section>
                {recordings.map(({ recording, index }) => (
                  <div className="recordingTrack" key={`${recording.microphoneIndex}-${recording.segmentStart}`}>
                    <span>
                      Microphone {recording.microphoneIndex + 1}, {recording.segmentStart}–{recording.segmentEnd} сек.
                    </span>
                    {playingIndex === index && (
                      <span className="nowPlaying">Сейчас звучит: Участник {recording.microphoneIndex + 1}</span>
                    )}
                    <audio
                      src={recording.url}
                      ref={(element) => {
                        playersRef.current[index] = element;
                      }}
                      onTimeUpdate={() => handleTimeUpdate(index)}
                      onEnded={() => handleEnded(index)}
                    />
                  </div>
                ))}
              </div>
            );
          })}
        </section>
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
