# FOOTMOT Autonomous World – implementation notes

## Current repository baseline

- The deployed PWA is a single large `index.html` with inline application code.
- `footmot-data.json` is the current web data bundle and contains `players`, `clubs`, and `season`.
- `footmot-sync.js` handles authenticated Supabase synchronization.
- `main.js` is the Electron desktop main process; it reads split files under `data/`. It is not the browser app's main JavaScript bundle.
- The current repository tree does not contain a server/backend or scheduled worker. GitHub Pages alone cannot run background jobs while the app is closed.

## Safety architecture

1. Keep Match Engine and World Engine deterministic. They remain the source of truth for scores, standings, player statistics and season progression.
2. AI receives minimized, versioned context and may return analysis, news drafts and suggested tasks only.
3. AI has no write credentials for core football data.
4. Human approval remains mandatory for transfers, player attribute edits, club changes and other consequential operations.
5. Store AI news, tasks, job runs and audit logs separately from the core season payload.
6. Use idempotent event IDs and job keys so retries cannot duplicate matches, statistics or news.
7. Run background work in a server-side scheduler/worker, not in the browser or service worker.

## Phase 1 module

`ai/ai-operations-core.js` is a pure, deterministic, read-only audit helper. It accepts a snapshot and returns a report. It does not write to localStorage, Supabase, or the supplied object.

This is groundwork, not the full autonomous system. The UI integration, server-side scheduler, model provider, authentication/authorization and end-to-end tests remain separate implementation stages. No AI API key should be placed in frontend files.
