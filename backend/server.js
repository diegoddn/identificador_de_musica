import express from "express";
import cors from "cors";
import multer from "multer";
import axios from "axios";
import FormData from "form-data";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { exec } from "child_process";

dotenv.config();

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(cors());
app.use(express.json());

// Rota de identificação + letra + tradução com título traduzido
app.post("/identify", upload.single("audio"), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: "Nenhum áudio recebido." });
    }

    const form = new FormData();
    form.append("api_token", process.env.AUDD_API_KEY || "test");
    form.append("file", req.file.buffer, {
      filename: "sample.webm",
      contentType: req.file.mimetype || "audio/webm",
    });
    form.append("return", "spotify,apple_music");

    const response = await axios.post("https://api.audd.io/", form, {
      headers: form.getHeaders(),
    });

    const match = response.data?.result;

    if (!match) {
      return res.json({ found: false, message: "Música não encontrada." });
    }

    let lyrics = null;
    let translation = null;
    let translatedTitle = null;

    // 1. Busca a letra original (Lyrics.ovh - gratuita e sem chave)
    try {
      const lyricsRes = await axios.get(
        `https://api.lyrics.ovh/v1/${encodeURIComponent(match.artist)}/${encodeURIComponent(match.title)}`
      );
      lyrics = lyricsRes.data?.lyrics || null;
    } catch (err) {
      console.log("Letra não encontrada na Lyrics.ovh:", err.message);
    }

    // 2. Se encontrou a letra e existir GEMINI_API_KEY no .env, traduz título e letra
    if (lyrics && process.env.GEMINI_API_KEY) {
      const prompt = `Você é um tradutor musical. Receba o título e a letra abaixo:
Título: ${match.title}
Artista: ${match.artist}

Retorne APENAS um JSON válido (sem blocos de markdown \`\`\`json) com exatamente estas duas chaves:
{
  "translatedTitle": "título da música traduzido para o português do Brasil (se já estiver em português, repita o título original)",
  "translatedLyrics": "tradução da letra para o português do Brasil de forma natural, mantendo exatamente as mesmas quebras de linha e estrofes. Se já estiver em português, responda apenas: Esta música já está em português."
}

Letra:
${lyrics}`;

      // Tenta o modelo principal; se der erro (ex: 503 alta demanda), tenta o reserva
      const models = ["gemini-3.8-flash", "gemini-2.5-flash"];

      for (const model of models) {
        try {
          const geminiRes = await axios.post(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`,
            {
              contents: [{ parts: [{ text: prompt }] }],
              generationConfig: { responseMimeType: "application/json" },
            }
          );

          const rawText =
            geminiRes.data?.candidates?.[0]?.content?.parts?.[0]?.text || null;

          if (rawText) {
            const parsed = JSON.parse(rawText);
            translatedTitle = parsed.translatedTitle || match.title;
            translation = parsed.translatedLyrics || null;
            console.log(`Tradução concluída com sucesso usando ${model}`);
            break;
          }
        } catch (err) {
          console.log(
            `Erro ao traduzir com ${model}:`,
            err.response?.data?.error?.message || err.message
          );
        }
      }
    }

    return res.json({
      found: true,
      title: match.title,
      translatedTitle,
      artist: match.artist,
      album: match.album,
      releaseDate: match.release_date,
      cover: match.spotify?.album?.images?.[0]?.url || null,
      spotifyUrl: match.spotify?.external_urls?.spotify || null,
      lyrics,
      translation,
    });
  } catch (error) {
    console.error("Erro na API:", error?.response?.data || error.message);
    return res.status(500).json({ error: "Erro ao identificar a música." });
  }
});

// Serve os arquivos estáticos do front-end (gerados pelo Vite)
const frontendDist = path.join(__dirname, "../frontend/dist");
app.use(express.static(frontendDist));

// Qualquer outra rota devolve o index.html do React
app.get("*", (req, res) => {
  res.sendFile(path.join(frontendDist, "index.html"));
});

const PORT = process.env.PORT || 3333;
app.listen(PORT, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Servidor rodando em ${url}`);

  // Abre o navegador automaticamente apenas localmente
  if (!process.env.RENDER) {
    exec(`start ${url}`);
  }
});