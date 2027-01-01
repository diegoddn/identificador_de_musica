import { useState, useRef, useEffect } from "react";

interface SongResult {
  found: boolean;
  title?: string;
  translatedTitle?: string | null;
  artist?: string;
  album?: string;
  cover?: string | null;
  spotifyUrl?: string | null;
  lyrics?: string | null;
  translation?: string | null;
}

export default function App() {
  const [recording, setRecording] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingLyrics, setLoadingLyrics] = useState(false);
  const [autoMode, setAutoMode] = useState(false);
  const [autoTranslate, setAutoTranslate] = useState(true);
  const [status, setStatus] = useState("Toque no botão e aproxime do som");
  const [result, setResult] = useState<SongResult | null>(null);

  const currentSongKey = useRef<string>("");
  const intervalRef = useRef<number | null>(null);
  const autoTranslateRef = useRef<boolean>(autoTranslate);

  // Mantém o valor atualizado dentro do setInterval do Modo Contínuo
  useEffect(() => {
    autoTranslateRef.current = autoTranslate;
  }, [autoTranslate]);

  const fetchLyricsAndTranslation = async (artist: string, title: string) => {
    setLoadingLyrics(true);
    try {
      const response = await fetch("/lyrics-and-translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ artist, title }),
      });

      const data = await response.json();

      setResult((prev) =>
        prev
          ? {
              ...prev,
              lyrics: data.lyrics ?? null,
              translatedTitle: data.translatedTitle ?? null,
              translation: data.translation ?? null,
            }
          : prev
      );
    } catch {
      console.error("Erro ao buscar letra e tradução.");
    } finally {
      setLoadingLyrics(false);
    }
  };

  const identifyMusic = async (isAuto = false) => {
    try {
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
            const newSongKey = `${data.artist}-${data.title}`.toLowerCase();

            // Só atualiza se for uma música diferente da atual
            if (!isAuto || newSongKey !== currentSongKey.current) {
              currentSongKey.current = newSongKey;
              setResult(data);
              setStatus("Música encontrada!");
              setLoading(false);

              // Só busca letra e tradução se o botão estiver ligado
              if (autoTranslateRef.current) {
                fetchLyricsAndTranslation(data.artist, data.title);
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

  // Liga/desliga o ciclo automático a cada 15 segundos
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

  return (
    <main className="container">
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

      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem", width: "100%", maxWidth: "260px" }}>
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
      </div>

      <p className="status">{status}</p>

      {result?.found && (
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