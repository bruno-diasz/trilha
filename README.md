# Trilha — Plataforma Privada de Cursos (LMS)

Sistema web estilo LMS conectado à sua conta do Telegram (via MTProto / Telethon) para transformar grupos e canais de cursos em uma plataforma organizada com playlists, módulos, streaming sob demanda, cache offline, progresso individual (multiusuário privado) e anotações com timestamps clicáveis.

## Principais Recursos

- **Importação Inteligente de Grupos:** Detecta automaticamente vídeos numerados (`#01`, `#A01`, `01 - ...`), mensagens separadoras de módulos (`Módulo 1`, `Seção 2`, etc.), materiais complementares (PDFs, ZIPs) e links nas legendas.
- **Sincronização Incremental + Curadoria Manual:** Sincronize novas aulas do grupo sem perder renomeações, módulos criados ou aulas ocultadas manualmente.
- **Streaming Híbrido (`HTTP 206` + Cache LRU + Offline):** Assista direto do Telegram com seek instantâneo e cache compartilhado em blocos de 1 MB, ou baixe aulas específicas para reprodução offline instantânea.
- **Experiência LMS Completa:** Retoma do segundo exato, marcação automática como concluída em 90%, velocidade (`0.75x` a `2x`), atalhos de teclado (`Espaço`, `J`/`L`, `<`/`>`, `F`), auto-play, tags, busca global e anotações com timestamps clicáveis.
- **Multiusuário Privado:** Catálogo compartilhado gerenciado pelo Admin; cada amigo/familiar tem sua própria conta, progresso e anotações.
- **Local-First -> Cloud-Ready:** Roda com SQLite localmente e migra para PostgreSQL na nuvem com `docker-compose.prod.yml`.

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
   - Na primeira abertura, crie a sua conta de **Administrador**.
   - No menu **Admin & Telegram**, informe seu `api_id` e `api_hash` (obtidos gratuitamente em [my.telegram.org](https://my.telegram.org) -> *API development tools*).
   - Faça login com seu número de telefone + código recebido no Telegram.
   - Clique em **Carregar meus grupos e canais** e importe seus cursos!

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
