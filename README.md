# 🎵 Identificador de Música

Aplicação web full-stack responsiva (*mobile-first*) que identifica músicas pelo microfone em tempo real, busca a letra original automaticamente, traduz título e letra para o português do Brasil com IA (**Gemini**) e armazena tudo em cache persistente no **PostgreSQL (Neon)**.

🔗 **Acesse o projeto online:** [identificador-de-musica.onrender.com](https://identificador-de-musica.onrender.com)

---

## ✨ Funcionalidades

- **Reconhecimento rápido de áudio:** gravação otimizada de 4 segundos pelo microfone do celular ou computador (com filtros de voz desativados para melhor captação da música) integrada à API da **AudD**.
- **Busca de letras com fallback:** consulta primeiro no **PostgreSQL (Neon)**; se ainda não estiver salva, busca na **Lyrics.ovh** e, caso não encontre, tenta automaticamente na **LRCLIB**.
- **Tradução inteligente com IA:** utiliza o **Google Gemini** (`gemini-3.8-flash` com fallback para `gemini-2.5-flash`) para traduzir o título e a letra mantendo estrofes e quebras de linha.
- **Cache persistente na nuvem:** músicas já traduzidas ficam salvas no **Neon PostgreSQL**, evitando novas chamadas à IA e carregando instantaneamente nas próximas consultas.
- **Modo Contínuo:** monitoramento automático em intervalos para identificar a próxima música que estiver tocando no ambiente.
- **Chave de tradução automática:** opção para ligar ou desligar a busca e tradução automática de letras.
- **Entrada manual de letras:** permite colar a letra manualmente para traduzir com IA e salvar no banco quando as APIs não encontrarem.
- **Letras salvas localmente:** suporte a `localStorage` para consultar e gerenciar letras salvas no dispositivo.
- **Links externos:** atalho direto para abrir a faixa no **Spotify** ou pesquisar no Google.
- **Interface mobile-first:** tela inicial centralizada (`100dvh`) sem barra de rolagem, liberando o scroll apenas quando uma música, letra ou lista é exibida.

---

## 🛠️ Tecnologias Utilizadas

### Front-end
- React
- TypeScript
- Vite
- CSS3 responsivo (`100dvh`)

### Back-end
- Node.js
- Express
- Multer (upload em memória)
- Axios & Form-Data
- `pg` (driver PostgreSQL)
- Dotenv & CORS

### APIs, Banco de Dados e Hospedagem
- **AudD API** — identificação de músicas
- **Lyrics.ovh & LRCLIB** — busca de letras originais
- **Google Gemini API** — tradução de título e letra em JSON
- **Neon PostgreSQL** — banco de dados e cache persistente
- **Render** — hospedagem unificada (front-end + back-end em HTTPS)

---

## 🔄 Fluxo da Aplicação

1. O front-end grava 4 segundos de áudio e envia para `POST /identify`.
2. O servidor consulta a **AudD** e retorna imediatamente título, artista, capa e link do Spotify.
3. Em segundo plano, o front-end chama `POST /lyrics-and-translate`.
4. O back-end segue a ordem:
   - Consulta no **Neon PostgreSQL**.
   - Se não existir no banco, busca na **Lyrics.ovh** → **LRCLIB**.
   - Envia a letra encontrada para o **Gemini** traduzir.
   - Salva o resultado no **PostgreSQL** (`ON CONFLICT DO UPDATE`).
5. Caso a música não tenha letra nas APIs, o usuário pode colar o texto manualmente, traduzir e salvar no banco.

---

## 📡 Rotas da API

| Método | Rota | Descrição |
| :--- | :--- | :--- |
| `POST` | `/identify` | Recebe o áudio (`multipart/form-data`) e identifica a música na AudD |
| `POST` | `/lyrics-and-translate` | Retorna letra e tradução (do banco, Lyrics.ovh, LRCLIB ou texto manual) e salva no PostgreSQL |
| `GET` | `/songs` | Lista todas as músicas salvas no banco de dados |
| `DELETE` | `/songs/:id` | Remove uma música salva do banco de dados |

---

## 📁 Estrutura do Projeto

```text
identificador_de_musica/
├── backend/
│   ├── server.js
│   ├── package.json
│   └── .env
├── frontend/
│   ├── src/
│   │   ├── App.tsx
│   │   └── index.css
│   └── package.json
└── README.md
```

⚙️ ## Como Rodar Localmente

1. Clone o repositório
```bash
git clone [https://github.com/diegoddn/identificador_de_musica.git](https://github.com/diegoddn/identificador_de_musica.git)
cd identificador_de_musica
```
2. Configure as variáveis de ambiente
   - Crie um arquivo .env dentro da pasta backend/:
   ```
     PORT=3333
     AUDD_API_KEY=sua_chave_da_audd
     GEMINI_API_KEY=sua_chave_do_gemini
     DATABASE_URL=postgresql://usuario:senha@ep-seu-host.neon.tech/neondb?sslmode=require
   ```
3. Instale as dependências e gere o build do front-end
  ```bash
     npm install --prefix backend
     npm install --prefix frontend
     npm run build --prefix frontend
  ```
  
4. Inicie o servidor
  ```bash
     node backend/server.js
  ```

👨‍💻 ## Autor
### Desenvolvido por Ronney Diego

🔗 [GitHub](https://github.com/diegoddn)

🔗 [LinkedIn](https://www.linkedin.com/in/diego-natividade-dev/)
