import { useState } from "react";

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
  const [status, setStatus] = useState("Toque no botão e aproxime do som");
  const [result, setResult] = useState<SongResult | null>(null);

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

  const identifyMusic = async () => {
    try {
      setResult(null);
      setLoadingLyrics(false);
      setRecording(true);
      setStatus("Ouvindo o ambiente (4 segundos)...");

      // Desativa filtros de voz para o celular não abafar a música
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });

      // Usa o formato de áudio suportado pelo navegador (Android/iOS/Desktop)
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
        setStatus("Identificando música...");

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
            // Já mostra a música na tela imediatamente
            setResult(data);
            setStatus("Música encontrada!");
            setLoading(false);

            // Busca letra e tradução em segundo plano
            fetchLyricsAndTranslation(data.artist, data.title);
          } else {
            setStatus("Não foi possível identificar. Tente chegar mais perto do som.");
            setLoading(false);
          }
        } catch {
          setStatus("Erro ao conectar com o servidor.");
          setLoading(false);
        }
      };

      mediaRecorder.start();
      setTimeout(() => mediaRecorder.stop(), 4000);
    } catch {
      setRecording(false);
      setStatus("Permita o acesso ao microfone no navegador.");
    }
  };

  return (
    <main className="container">
      <header>
        <h1>Identificador de Música</h1>
        <p className="subtitle">Ouça o som ambiente e veja a letra e tradução</p>
      </header>

      <button
        className={`mic-btn ${recording ? "listening" : ""}`}
        onClick={identifyMusic}
        disabled={recording || loading}
      >
        <span style={{ fontSize: "2rem" }}>{recording ? "🎙️" : "🎵"}</span>
        <span>{recording ? "Ouvindo..." : loading ? "Buscando..." : "Identificar"}</span>
      </button>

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