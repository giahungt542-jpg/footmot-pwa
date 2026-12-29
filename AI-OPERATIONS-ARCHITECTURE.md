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

## AI World event and Task Center foundations

- `ai/ai-world-events.js` extracts stable, deterministic event records from saved completed matches: match result, red-card match, hat-trick and high-scoring match.
- Event IDs are derived from the stored match ID and event category/player ID. Re-running extraction produces the same IDs.
- `ai/ai-operations-tasks.js` creates advisory review tasks from red-card and hat-trick events. Task records and user-selected statuses are stored under a separate localStorage key (`footmot_ai_tasks_v1`), not in the season payload.
- Task actions only record the user's choice (approved/rejected/ignored). Approval does not trigger a transfer, player edit, match change or other core operation.
- Current task storage is device-local. It is not yet synchronized across devices or backed by a server-side queue.
- The event detector and newsroom are rule-based, not an LLM. `ai/ai-world-news.js` turns supported event records into deterministic Vietnamese news drafts with stable IDs. Drafts are displayed locally in Operations Center; there is no external publishing step, model-backed writing or scheduled generation yet.
- News drafts are generated from stored match results, red-card records, hat-tricks and high-scoring matches. They do not infer motives, tactical causes or other facts absent from the source event.

## Validation performed

- Current snapshot was inspected: 220 players, 28 clubs and 139 saved match-history records.
- Event extraction produced 139 match-result events, 11 red-card events, 6 hat-trick events and 20 high-scoring events.
- Event IDs were unique and stable across repeated runs.
- Task generation was idempotent across repeated sync calls (17 tasks in the current snapshot); changing one task status persisted separately.
- The source snapshot remained unchanged during event and task tests.
- These are module-level tests. A full browser end-to-end test and cross-device sync test have not yet been performed.


## AI World Newsroom foundation

- `ai/ai-world-news.js` converts supported event records into concise Vietnamese draft headlines and summaries.
- Each draft retains its source event ID and match ID so it can be traced back to saved data.
- The generator is deterministic and does not publish content, call an LLM, or alter football data.
- Newsroom drafts are rendered in the Operations Center as drafts, not as published news.


## AI Assistant context foundation

- `ai/ai-assistant-context.js` provides read-only player and club lookup plus player comparison data from the currently loaded snapshot.
- The Operations Center exposes a basic search panel for players and clubs. It displays only fields present in FOOTMOT data.
- This is a grounded retrieval/context layer, not a conversational LLM. Tactical interpretation, natural-language reasoning, external model integration and backend authorization remain future work.


## Player and club analytics foundation

- `ai/ai-analytics-engine.js` computes player reports from saved season statistics and rating sequences: average rating, last-five versus previous-five rating trend, goals/assists, contribution per 90 minutes when minutes are available, and disciplinary/injury counters.
- Club reports use the stored league table and club roster to show rank, W/D/L, goal difference, last-five form, average roster OVR, top-rated players and leading scorers.
- Rankings are explicit about the selected metric and omit records where that metric is unavailable. No hidden score is presented as an objective football truth.
- The Operations Center Analyst panel displays these reports from the currently loaded snapshot. It is deterministic and read-only; recommendations remain evidence-led and no player/club attributes are changed.
- Limitations: the stored player season stats may include generated squad IDs that do not map to named players; these are not silently converted into named-player claims. Club power rating is shown as a stored value, not independently validated. A club's top scorers are based on season-stat records joined to the current roster.

## Match integrity and knockout shootout validation

- `ai/ai-match-integrity.js` audits saved match-detail objects without changing them. It checks score/event consistency, participating-team references, dismissal discipline, penalty-result consistency where shootout data exists, and duplicate event identifiers.
- The auditor is wired into Operations Center as a read-only report. On the current saved `season.matchHistory` snapshot, all 139 records passed the implemented checks. This result is limited to those checks and does not certify the full match simulator.
- The knockout shootout fallback was corrected so that, if the simulator reaches its hard cap while still level, the final deciding kick is appended to the kick log as well as reflected in the score. This prevents a score/log mismatch in that rare fallback path.
- Validation: 100,000 isolated shootout runs with a fixed 72% kick-success probability produced zero mismatches between the returned score and the recorded kick log. A forced all-miss edge case also produced a recorded deciding kick and a matching 0–1 score.
- Full end-to-end knockout match stress testing (including red-card tactical behavior, extra time, aggregate ties and penalties) has not yet been completed. Do not treat the module-level checks above as a substitute.
