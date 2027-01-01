import { useState, useRef, useEffect } from "react";

interface SongResult {
  found: boolean;
  id?: number;
  title?: string;
  translatedTitle?: string | null;
  artist?: string;
  album?: string;
  cover?: string | null;
  spotifyUrl?: string | null;
  lyrics?: string | null;
  translation?: string | null;
}

const STORAGE_KEY = "identificador_musica_salvas";

function getSongKey(artist?: string, title?: string) {
  return `${artist || ""}-${title || ""}`.toLowerCase().trim();
}

export default function App() {
  const [recording, setRecording] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [autoMode, setAutoMode] = useState(false);
  const [autoTranslate, setAutoTranslate] = useState(true);
  const [showSaved, setShowSaved] = useState(false);
  const [showManualInput, setShowManualInput] = useState(false);
  const [manualLyrics, setManualLyrics] = useState("");
  const [status, setStatus] = useState("Toque no botão e aproxime do som");
  const [result, setResult] = useState<SongResult | null>(null);
  const [savedSongs, setSavedSongs] = useState<Record<string, SongResult>>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const currentSongKey = useRef<string>("");
  const intervalRef = useRef<number | null>(null);
  const autoTranslateRef = useRef<boolean>(autoTranslate);

  useEffect(() => {
    autoTranslateRef.current = autoTranslate;
  }, [autoTranslate]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(savedSongs));
    } catch {
      console.error("Não foi possível salvar no armazenamento local.");
    }
  }, [savedSongs]);

  const saveSong = (song: SongResult) => {
    const key = getSongKey(song.artist, song.title);
    if (!key) return;
    setSavedSongs((prev) => ({
      ...prev,
      [key]: { ...song, found: true },
    }));
  };

  const removeSavedSong = (key: string) => {
    setSavedSongs((prev) => {
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const fetchLyricsAndTranslation = async (song: SongResult) => {
    const artist = song.artist || "";
    const title = song.title || "";
    const key = getSongKey(artist, title);

    const cached = savedSongs[key];
    if (cached && (cached.lyrics || cached.translation)) {
      setResult((prev) =>
        prev
          ? {
              ...prev,
              lyrics: cached.lyrics ?? null,
              translatedTitle: cached.translatedTitle ?? null,
              translation: cached.translation ?? null,
            }
          : prev
      );
      setStatus("Letra carregada do cache!");
      return;
    }

    setLoadingLyrics(true);
    try {
      const response = await fetch("/lyrics-and-translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          artist,
          title,
          cover: song.cover,
          spotifyUrl: song.spotifyUrl,
        }),
      });

      const data = await response.json();

      const updated: SongResult = {
        ...song,
        found: true,
        lyrics: data.lyrics ?? null,
        translatedTitle: data.translatedTitle ?? null,
        translation: data.translation ?? null,
      };

      setResult(updated);

      if (data.translation) {
        saveSong(updated);
      }
      if (data.fromDatabase) {
        setStatus("Letra carregada do banco de dados!");
      }
    } catch {
      console.error("Erro ao buscar letra e tradução.");
    } finally {
      setLoadingLyrics(false);
    }
  };

  const translateManualLyrics = async () => {
    if (!result?.artist || !result?.title || !manualLyrics.trim()) return;
    setLoadingLyrics(true);
    try {
      const response = await fetch("/lyrics-and-translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          artist: result.artist,
          title: result.title,
          cover: result.cover,
          spotifyUrl: result.spotifyUrl,
          manualLyrics: manualLyrics.trim(),
        }),
      });

      const data = await response.json();

      const updated: SongResult = {
        ...result,
        lyrics: data.lyrics ?? manualLyrics.trim(),
        translatedTitle: data.translatedTitle ?? null,
        translation: data.translation ?? null,
      };

      setResult(updated);
      setShowManualInput(false);
      setManualLyrics("");

      if (data.translation) {
        saveSong(updated);
        setStatus("Letra traduzida e salva no banco!");
      } else {
        setStatus("Não foi possível traduzir agora. Tente novamente.");
      }
    } catch {
      setStatus("Erro ao traduzir letra manual.");
    } finally {
      setLoadingLyrics(false);
    }
  };

  const identifyMusic = async (isAuto = false) => {
    try {
      setShowSaved(false);
      setShowManualInput(false);
      setManualLyrics("");
      if (!isAuto) {
        setResult(null);
        setLoadingLyrics(false);
      }
      setRecording(true);
      setStatus(
        isAuto ? "Monitorando próxima música..." : "Ouvindo o ambiente (4 segundos)..."
      );

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";

      const mediaRecorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      const chunks: BlobPart[] = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      mediaRecorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setRecording(false);
        setLoading(true);
        if (!isAuto) setStatus("Identificando música...");

        try {
          const finalType = mediaRecorder.mimeType || "audio/webm";
          const extension = finalType.includes("mp4") ? "mp4" : "webm";
          const audioBlob = new Blob(chunks, { type: finalType });

          const formData = new FormData();
          formData.append("audio", audioBlob, `sample.${extension}`);

          const response = await fetch("/identify", {
            method: "POST",
            body: formData,
          });

          const data: SongResult = await response.json();

          if (data.found && data.title && data.artist) {
            const newSongKey = getSongKey(data.artist, data.title);

            if (!isAuto || newSongKey !== currentSongKey.current) {
              currentSongKey.current = newSongKey;
              setResult(data);
              setStatus("Música encontrada!");
              setLoading(false);

              if (autoTranslateRef.current) {
                fetchLyricsAndTranslation(data);
              }
            } else {
              setStatus(`Tocando agora: ${data.title}`);
              setLoading(false);
            }
          } else {
            if (!isAuto) {
              setStatus("Não foi possível identificar. Tente chegar mais perto do som.");
            } else {
              setStatus("Aguardando próxima música...");
            }
            setLoading(false);
          }
        } catch {
          if (!isAuto) setStatus("Erro ao conectar com o servidor.");
          setLoading(false);
        }
      };

      mediaRecorder.start();
      setTimeout(() => mediaRecorder.stop(), 4000);
    } catch {
      setRecording(false);
      setAutoMode(false);
      setStatus("Permita o acesso ao microfone no navegador.");
    }
  };

  useEffect(() => {
    if (autoMode) {
      identifyMusic(true);
      intervalRef.current = window.setInterval(() => {
        identifyMusic(true);
      }, 15000);
    } else if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [autoMode]);

  const currentKey = result ? getSongKey(result.artist, result.title) : "";
  const isCurrentSaved = Boolean(currentKey && savedSongs[currentKey]);
  const savedList = Object.entries(savedSongs);

  // Só libera a barra de rolagem quando há letra, tradução, caixa manual ou lista de salvas
  const hasScrollContent = Boolean(
    showSaved ||
      (result?.found && (result.lyrics || result.translation || showManualInput))
  );

  return (
    <main className={`container ${hasScrollContent ? "scrollable" : ""}`}>
      <header>
        <h1>Identificador de Música</h1>
        <p className="subtitle">Ouça o som ambiente e veja a letra e tradução</p>
      </header>

      <button
        className={`mic-btn ${recording ? "listening" : ""}`}
        onClick={() => identifyMusic(false)}
        disabled={recording || loading || autoMode}
      >
        <span style={{ fontSize: "2rem" }}>{recording ? "🎙️" : "🎵"}</span>
        <span>{recording ? "Ouvindo..." : loading ? "Buscando..." : "Identificar"}</span>
      </button>

      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "0.5rem",
          width: "100%",
          maxWidth: "260px",
        }}
      >
        <button
          className="btn-link"
          style={{
            backgroundColor: autoMode ? "#ef4444" : "#334155",
            border: "none",
            cursor: "pointer",
          }}
          onClick={() => setAutoMode((prev) => !prev)}
        >
          {autoMode ? "Parar Modo Contínuo" : "Ativar Modo Contínuo"}
        </button>

        <button
          className="btn-link"
          style={{
            backgroundColor: autoTranslate ? "#10b981" : "#475569",
            border: "none",
            cursor: "pointer",
          }}
          onClick={() => setAutoTranslate((prev) => !prev)}
        >
          {autoTranslate ? "Tradução: Ligada" : "Tradução: Desligada"}
        </button>

        <button
          className="btn-link"
          style={{
            backgroundColor: showSaved ? "#8b5cf6" : "#1e293b",
            border: "1px solid rgba(148, 163, 184, 0.3)",
            cursor: "pointer",
          }}
          onClick={() => setShowSaved((prev) => !prev)}
        >
          {showSaved
            ? "Fechar Letras Salvas"
            : `Letras Salvas (${savedList.length})`}
        </button>
      </div>

      <p className="status">{status}</p>

      {showSaved && (
        <section className="result-card" style={{ textAlign: "left" }}>
          <h3 style={{ marginBottom: "0.5rem", color: "#3b82f6" }}>
            Salvas no Celular
          </h3>
          {savedList.length === 0 ? (
            <p className="song-artist">Nenhuma letra salva ainda.</p>
          ) : (
            <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "0.6rem" }}>
              {savedList.map(([key, song]) => (
                <div
                  key={key}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: "0.5rem",
                    background: "rgba(15, 23, 42, 0.85)",
                    padding: "0.75rem",
                    borderRadius: "0.6rem",
                  }}
                >
                  <div
                    style={{ cursor: "pointer", flex: 1 }}
                    onClick={() => {
                      setResult(song);
                      setShowSaved(false);
                      setStatus("Letra aberta das salvas!");
                    }}
                  >
                    <p style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                      {song.translatedTitle || song.title}
                    </p>
                    <p className="song-artist" style={{ fontSize: "0.8rem" }}>
                      {song.title} — {song.artist}
                    </p>
                  </div>
                  <button
                    onClick={() => removeSavedSong(key)}
                    style={{
                      background: "#ef4444",
                      color: "white",
                      border: "none",
                      borderRadius: "0.4rem",
                      padding: "0.4rem 0.6rem",
                      cursor: "pointer",
                      fontSize: "0.8rem",
                    }}
                  >
                    Excluir
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {!showSaved && result?.found && (
        <section className="result-card">
          {result.cover && (
            <img src={result.cover} alt={`Capa de ${result.title}`} className="cover" />
          )}
          <h2 className="song-title">{result.title}</h2>
          <p className="song-artist">{result.artist}</p>

          {loadingLyrics ? (
            <p className="status">Buscando letra e traduzindo com IA...</p>
          ) : (
            (result.lyrics || result.translation) && (
              <div className="lyrics-grid">
                {result.lyrics && (
                  <div className="lyrics-box">
                    <h3>Original</h3>
                    <pre>{result.lyrics}</pre>
                  </div>
                )}

                <div className="lyrics-box">
                  <h3>Tradução (IA)</h3>
                  {(result.translatedTitle || result.artist) && (
                    <div className="translated-header">
                      <p className="translated-title">
                        {result.translatedTitle || result.title}
                      </p>
                      <p className="translated-artist">{result.artist}</p>
                    </div>
                  )}
                  <pre>
                    {result.translation ||
                      "Não foi possível gerar a tradução agora. A API de IA pode estar temporariamente indisponível."}
                  </pre>
                </div>
              </div>
            )
          )}

          <div className="actions">
            <button
              className="btn-link"
              style={{
                backgroundColor: showManualInput ? "#475569" : "#f59e0b",
                border: "none",
                cursor: "pointer",
              }}
              onClick={() => setShowManualInput((prev) => !prev)}
            >
              {showManualInput ? "Cancelar letra manual" : "Colar letra manualmente"}
            </button>

            {showManualInput && (
              <div style={{ width: "100%", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                <textarea
                  value={manualLyrics}
                  onChange={(e) => setManualLyrics(e.target.value)}
                  placeholder="Cole a letra original da música aqui..."
                  rows={8}
                  style={{
                    width: "100%",
                    padding: "0.75rem",
                    borderRadius: "0.6rem",
                    border: "1px solid rgba(148, 163, 184, 0.3)",
                    background: "rgba(15, 23, 42, 0.9)",
                    color: "#f8fafc",
                    fontSize: "0.95rem",
                    fontFamily: "inherit",
                    resize: "vertical",
                  }}
                />
                <button
                  className="btn-link"
                  style={{
                    backgroundColor: "#10b981",
                    border: "none",
                    cursor: "pointer",
                    opacity: !manualLyrics.trim() || loadingLyrics ? 0.6 : 1,
                  }}
                  disabled={!manualLyrics.trim() || loadingLyrics}
                  onClick={translateManualLyrics}
                >
                  {loadingLyrics ? "Traduzindo..." : "Traduzir e salvar"}
                </button>
              </div>
            )}

            {(result.lyrics || result.translation) && (
              <button
                className="btn-link"
                style={{
                  backgroundColor: isCurrentSaved ? "#6366f1" : "#0ea5e9",
                  border: "none",
                  cursor: "pointer",
                }}
                onClick={() =>
                  isCurrentSaved ? removeSavedSong(currentKey) : saveSong(result)
                }
              >
                {isCurrentSaved ? "Salva no Celular (Remover)" : "Salvar Letra no Celular"}
              </button>
            )}

            <a
              className="btn-link"
              href={`https://www.google.com/search?q=${encodeURIComponent(
                `${result.artist} ${result.title} letra tradução`
              )}`}
              target="_blank"
              rel="noreferrer"
            >
              Ver Letra e Tradução no Google
            </a>

            {result.spotifyUrl && (
              <a
                className="btn-link spotify"
                href={result.spotifyUrl}
                target="_blank"
                rel="noreferrer"
              >
                Abrir no Spotify
              </a>
            )}
          </div>
        </section>
      )}
    </main>
  );
}