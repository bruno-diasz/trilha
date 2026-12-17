# Trilha — Plataforma Privada de Cursos (LMS)

Plataforma web estilo LMS conectada à sua conta do Telegram (via MTProto / Telethon) para transformar grupos e canais de cursos em uma biblioteca organizada com playlists, módulos, streaming sob demanda, anotações em Markdown, flashcards com repetição espaçada (SM-2) e acompanhamento multiusuário privado.

## Principais Recursos

- **Importação Inteligente de Grupos:** Detecta automaticamente vídeos numerados (`#01`, `#A01`, `01 - ...`), mensagens separadoras de módulos (`Módulo 1`, `Seção 2`, índices `=`/`==`), materiais complementares (PDFs, ZIPs) e links nas legendas — com download de thumbnails em segundo plano e escolha de capa (automática, arquivo local ou busca web integrada).
- **Sincronização Incremental + Curadoria Manual:** Sincronize novas aulas do grupo sem perder renomeações, módulos criados, capas personalizadas ou aulas ocultadas manualmente.
- **Streaming Sob Demanda (`HTTP 206` + Cache LRU):** Assista direto do Telegram com seek instantâneo e cache temporário compartilhado em blocos de 1 MB (com limite configurável em GB), além de opção de download direto do vídeo para o dispositivo (ativável/desativável pelo admin).
- **Player Próprio do Trilha:** Controles integrados dentro do vídeo (funcionam no modo padrão, teatro e tela cheia), velocidade (`0.75x` a `2x`), volume retrátil com porcentagem, Picture-in-Picture, auto-play com contador de 5s sem sair da tela cheia, marcadores clicáveis na linha do tempo e atalhos (`Espaço`, `J`/`L`, `Shift+P`/`N`, `<`/`>`, `T`, `F`, `N`, `C`, `Alt+X`, `?`).
- **Anotações em Markdown ao Vivo:** Editor com barra de formatação, pré-visualização em tempo real, checkboxes clicáveis (`- [ ]`), criação rápida em tela cheia (`N`), edição inline, timestamps clicáveis e exportação em `.md`.
- **Revisão Espaçada Integrada (estilo Anki / SM-2):** Crie flashcards Frente/Verso em Markdown vinculados ao segundo exato da aula (inclusive em tela cheia com `C` ou convertendo anotações em 1 clique), revise com atalhos de teclado (`Espaço`, `1`–`4`, `Ctrl+Z` para desfazer), pule direto para o momento da aula se errar e exporte para o Anki (`.csv`).
- **Foco e Consistência:** Timer Pomodoro discreto na barra superior (`25/5` e `50/10`) com opção de tela cheia no foco e alerta sonoro, meta semanal configurável, sequência de estudos, mapa de calor de 42 dias e lista de cursos **Salvos**.
- **Multiusuário Privado e Administração:** Login por **usuário** (`username`), senhas temporárias com troca obrigatória no 1º acesso, troca de senha pelo perfil, bloqueio manual ou automático após 3 tentativas incorretas, acompanhamento de último acesso e progresso por curso de cada usuário.
- **Local-First → Cloud-Ready:** Roda com SQLite localmente e migra para PostgreSQL na nuvem com `docker-compose.prod.yml`.

---

## Como Rodar Localmente (Recomendado: Docker Compose)

1. Copie o arquivo de variáveis de ambiente:
   ```bash
   cp .env.example .env
   ```
2. Suba o backend e o frontend:
   ```bash
   docker compose up --build
   ```
3. Acesse **http://localhost:3000** no navegador:
   - Na primeira abertura, crie a sua conta de **Administrador** (nome, usuário e senha).
   - No menu **Configurações**, informe seu `api_id` e `api_hash` (obtidos gratuitamente em [my.telegram.org](https://my.telegram.org) → *API development tools*).
   - Faça login com seu número de telefone + código recebido no Telegram.
   - Clique em **Carregar grupos e canais** e importe seus cursos!

---

## Como Rodar sem Docker (Desenvolvimento Local)

### Backend (Python 3.12+)
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate | Linux/Mac: source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### Frontend (Node 20+)
```bash
cd frontend
npm install
npm run dev
```

### Rodar Testes do Backend
```bash
cd backend
pytest
```

---

## Migração para a Nuvem (PostgreSQL)

1. Configure um `.env` de produção com `POSTGRES_PASSWORD`, `SECRET_KEY`, `CORS_ORIGINS` (domínio do frontend) e `NEXT_PUBLIC_API_URL` (URL pública do backend).
2. Execute:
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```
3. Recomenda-se colocar um proxy reverso com HTTPS (Caddy, Nginx ou Traefik) na frente das portas `3000` e `8000`.

## Autoria e Licença

Desenvolvido por **[Bruno Dias](https://github.com/bruno-diasz/trilha)**.

Distribuído sob a licença **Apache 2.0** — veja [LICENSE](LICENSE) e [NOTICE](NOTICE). Obras derivadas devem manter a atribuição original de autoria.
