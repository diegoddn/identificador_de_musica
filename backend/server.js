import express from "express";
import cors from "cors";
import multer from "multer";
import axios from "axios";
import FormData from "form-data";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import { exec } from "child_process";
import pg from "pg";

dotenv.config();

const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false,
});

// Garante que a tabela exista mesmo em um banco novo
async function initDB() {
  if (!process.env.DATABASE_URL) {
    console.log("Aviso: DATABASE_URL não configurada. Rodando sem banco de dados.");
    return;
  }
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS songs (
        id SERIAL PRIMARY KEY,
        artist TEXT NOT NULL,
        title TEXT NOT NULL,
        translated_title TEXT,
        lyrics TEXT,
        translation TEXT,
        cover_url TEXT,
        spotify_url TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS songs_artist_title_idx
      ON songs (LOWER(artist), LOWER(title));
    `);
    console.log("Banco de dados PostgreSQL conectado e pronto!");
  } catch (err) {
    console.error("Erro ao inicializar banco de dados:", err.message);
  }
}

const app = express();
const upload = multer({ storage: multer.memoryStorage() });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

app.use(cors());
app.use(express.json());

// 1. Rota rápida: identifica a música na AudD com fallback de capa (Spotify -> Apple Music -> iTunes)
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

    // 1. Tenta capa do Spotify
    let cover = match.spotify?.album?.images?.[0]?.url || null;

    // 2. Se não vier do Spotify, tenta do Apple Music
    if (!cover && match.apple_music?.artwork?.url) {
      cover = match.apple_music.artwork.url
        .replace("{w}", "600")
        .replace("{h}", "600");
    }

    // 3. Plano C: busca gratuita na API do iTunes caso a AudD não mande nenhuma capa
    if (!cover && match.artist && match.title) {
      try {
        const itunesRes = await axios.get("https://itunes.apple.com/search", {
          params: {
            term: `${match.artist} ${match.title}`,
            entity: "song",
            limit: 1,
          },
          timeout: 3000,
        });
        const artwork = itunesRes.data?.results?.[0]?.artworkUrl100;
        if (artwork) {
          cover = artwork.replace("100x100bb", "600x600bb");
        }
      } catch (err) {
        console.log("Não foi possível buscar capa no iTunes:", err.message);
      }
    }

    return res.json({
      found: true,
      title: match.title,
      artist: match.artist,
      album: match.album,
      releaseDate: match.release_date,
      cover,
      spotifyUrl: match.spotify?.external_urls?.spotify || null,
    });
  } catch (error) {
    console.error("Erro na API:", error?.response?.data || error.message);
    return res.status(500).json({ error: "Erro ao identificar a música." });
  }
});

// 2. Rota de letra e tradução (Banco -> Lyrics.ovh -> LRCLIB -> Gemini -> Salva no Banco)
app.post("/lyrics-and-translate", async (req, res) => {
  const { artist, title, cover, spotifyUrl, manualLyrics } = req.body;

  if (!artist || !title) {
    return res.status(400).json({ error: "Artista e título são obrigatórios." });
  }

  // A. Só consulta o banco se NÃO for uma letra colada manualmente
  if (!manualLyrics && process.env.DATABASE_URL) {
    try {
      const cached = await pool.query(
        `SELECT lyrics, translated_title, translation
         FROM songs
         WHERE LOWER(artist) = LOWER($1) AND LOWER(title) = LOWER($2)
         LIMIT 1`,
        [artist, title]
      );

      if (cached.rows.length > 0) {
        console.log(`Letra carregada do banco: ${artist} - ${title}`);
        return res.json({
          lyrics: cached.rows[0].lyrics,
          translatedTitle: cached.rows[0].translated_title,
          translation: cached.rows[0].translation,
          fromDatabase: true,
        });
      }
    } catch (err) {
      console.error("Erro ao consultar banco:", err.message);
    }
  }

  // B. Se veio letra manual, usa ela; senão busca na Lyrics.ovh e depois na LRCLIB
  let lyrics = manualLyrics?.trim() || null;
  let translation = null;
  let translatedTitle = null;

  // B.1: Tentativa na Lyrics.ovh
  if (!lyrics) {
    try {
      const lyricsRes = await axios.get(
        `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`
      );
      lyrics = lyricsRes.data?.lyrics || null;
      if (lyrics) console.log(`Letra encontrada na Lyrics.ovh: ${artist} - ${title}`);
    } catch (err) {
      console.log("Letra não encontrada na Lyrics.ovh:", err.message);
    }
  }

  // B.2: Plano B na LRCLIB (gratuita e sem chave)
  if (!lyrics) {
    try {
      const lrcRes = await axios.get("https://lrclib.net/api/get", {
        params: {
          artist_name: artist,
          track_name: title,
        },
        headers: {
          "User-Agent": "IdentificadorDeMusica/1.0",
        },
      });
      lyrics = lrcRes.data?.plainLyrics || null;
      if (lyrics) console.log(`Letra encontrada na LRCLIB: ${artist} - ${title}`);
    } catch (err) {
      console.log("Letra não encontrada na LRCLIB:", err.message);
    }
  }

  // C. Se encontrou a letra e tem GEMINI_API_KEY, traduz com a IA
  if (lyrics && process.env.GEMINI_API_KEY) {
    const prompt = `Você é um tradutor musical. Receba o título e a letra abaixo:
Título: ${title}
Artista: ${artist}

Retorne APENAS um JSON válido (sem blocos de markdown \`\`\`json) com exatamente estas duas chaves:
{
  "translatedTitle": "título da música traduzido para o português do Brasil (se já estiver em português, repita o título original)",
  "translatedLyrics": "tradução da letra para o português do Brasil de forma natural, mantendo exatamente as mesmas quebras de linha e estrofes. Se já estiver em português, responda apenas: Esta música já está em português."
}

Letra:
${lyrics}`;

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
          translatedTitle = parsed.translatedTitle || title;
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

  // D. Salva (ou atualiza) no banco para nunca mais precisar traduzir essa música
  if (process.env.DATABASE_URL && (lyrics || translation)) {
    try {
      await pool.query(
        `INSERT INTO songs (artist, title, translated_title, lyrics, translation, cover_url, spotify_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (LOWER(artist), LOWER(title)) DO UPDATE
         SET translated_title = COALESCE(EXCLUDED.translated_title, songs.translated_title),
             lyrics = COALESCE(EXCLUDED.lyrics, songs.lyrics),
             translation = COALESCE(EXCLUDED.translation, songs.translation),
             cover_url = COALESCE(EXCLUDED.cover_url, songs.cover_url)`,
        [artist, title, translatedTitle, lyrics, translation, cover || null, spotifyUrl || null]
      );
      console.log(`Música salva no banco: ${artist} - ${title}`);
    } catch (err) {
      console.error("Erro ao salvar no banco:", err.message);
    }
  }

  return res.json({
    lyrics,
    translatedTitle,
    translation,
    fromDatabase: false,
  });
});

// 3. Lista todas as músicas salvas no banco
app.get("/songs", async (req, res) => {
  if (!process.env.DATABASE_URL) return res.json([]);
  try {
    const result = await pool.query(
      `SELECT id, artist, title, translated_title AS "translatedTitle",
              lyrics, translation, cover_url AS cover, spotify_url AS "spotifyUrl"
       FROM songs
       ORDER BY created_at DESC`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error("Erro ao listar músicas:", err.message);
    return res.status(500).json({ error: "Erro ao listar músicas." });
  }
});

// 4. Remove uma música salva do banco
app.delete("/songs/:id", async (req, res) => {
  if (!process.env.DATABASE_URL) return res.status(400).json({ error: "Banco não configurado." });
  try {
    await pool.query("DELETE FROM songs WHERE id = $1", [req.params.id]);
    return res.json({ ok: true });
  } catch (err) {
    console.error("Erro ao excluir música:", err.message);
    return res.status(500).json({ error: "Erro ao excluir música." });
  }
});

// Serve os arquivos estáticos do front-end (gerados pelo Vite)
const frontendDist = path.join(__dirname, "../frontend/dist");
app.use(express.static(frontendDist));

app.get("*", (req, res) => {
  res.sendFile(path.join(frontendDist, "index.html"));
});

const PORT = process.env.PORT || 3333;
app.listen(PORT, async () => {
  await initDB();
  const url = `http://localhost:${PORT}`;
  console.log(`Servidor rodando em ${url}`);

  if (!process.env.RENDER) {
    exec(`start ${url}`);
  }
});