# Simple Code

> **Coding is Simple.** — A free, no-login AI coding web app.

Simple Code is a browser-based code editor with an integrated AI assistant and a real server-side execution engine. Write, run, and get AI help on your code — all in one place, no account required.

## Features

- **Full code editor** — syntax-aware textarea with tab support, status bar, and file/folder tree
- **AI assistant** — powered by [OpenRouter](https://openrouter.ai) (`cohere/north-mini-code:free`), reads your current file for context
- **Real execution** — runs Python, Node.js, TypeScript, Bash, and HTML files on the server with a live terminal (SSE streaming, stdin support)
- **Markdown preview** — toggle between edit and rendered preview for `.md` files
- **File management** — create, rename, delete files and folders; undo any deletion within 15 seconds
- **Persistent storage** — files saved to browser localStorage; no login needed
- **Free forever** — uses a free AI model, no paywalls

## Stack

| Layer | Tech |
|-------|------|
| Server | Express 5, Node.js 24, TypeScript |
| Build | esbuild |
| DB (future) | PostgreSQL + Drizzle ORM |
| AI | OpenRouter API |
| Frontend | Vanilla JS, single HTML file |

## Getting Started

```bash
# Install dependencies
pnpm install

# Start the dev server
pnpm --filter @workspace/api-server run dev
```

Then open `http://localhost:8080` (or the Replit preview pane).

## Environment Variables

Copy `.env.example` to `.env` and fill in your values:

```bash
cp .env.example .env
```

| Variable | Description |
|----------|-------------|
| `OPENROUTER_API_KEY` | Your OpenRouter API key (get one free at openrouter.ai) |
| `SESSION_SECRET` | Random string for session signing |

## Project Structure

```
artifacts/
  api-server/       # Express API + static HTML frontend
    src/
      routes/       # API route handlers (run, stream, etc.)
      app.ts        # Express app setup
    public/
      index.html    # Entire frontend (single file)
lib/                # Shared TypeScript libraries
scripts/            # Utility scripts
```

## License

MIT — see [LICENSE](LICENSE)
