# FOOTMOT Autonomous World – implementation notes

## Current repository baseline

- The deployed PWA is a single large `index.html` with inline application code.
- `footmot-data.json` is the current web data bundle and contains `players`, `clubs`, and `season`.
- `footmot-sync.js` handles authenticated Supabase synchronization.
- The current `main` save bundle contains 740 registered player profiles and 36 club records. Five domestic standings currently contain 29 club rows; World Intelligence now reports catalogue/table coverage gaps as read-only review findings rather than silently assuming every registered club is a current participant.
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

## AI World competition coverage review

- World Intelligence compares each club's declared `domesticLeague` with the current season's standings tables.
- It reports clubs that have league metadata but no row in the current table, table rows without a matching club record, league metadata mismatches, duplicate table entries, ambiguous duplicate club identities, and domestic leagues whose table is not loaded.
- A registered club absent from a current table is an informational review item, not an automatic data error: a club may be inactive or not participating in that season. Unknown table rows, league mismatches, duplicates and ambiguous identities receive higher review priority.
- Deterministic schedule fillers (for example, `League One · Đội 1`) are recognized separately when present in the saved league schedule or when generated for an active Manager Career appointment; they are not misreported as missing catalogue records.
- The report keeps source rows and counts for review, uses stable evidence-derived IDs, and never edits clubs, standings, fixtures or player data. Competition coverage insights are analytical diagnostics, not Newsroom stories.

## AI World event and Task Center foundations

- `ai/ai-world-events.js` extracts stable, deterministic event records from saved completed matches: match result, red-card match, hat-trick and high-scoring match.
- Event IDs are derived from the stored match ID and event category/player ID. Re-running extraction produces the same IDs.
- `ai/ai-operations-tasks.js` creates advisory review tasks from red-card and hat-trick events. Task records and user-selected statuses are stored under a separate localStorage key (`footmot_ai_tasks_v1`), not in the season payload.
- Task actions only record a review decision. The explicit lifecycle is `NEW → APPROVED → COMPLETED`, with `REJECTED` and `IGNORED` as terminal alternatives; an approved task may also be rejected or ignored before completion. Terminal tasks cannot be reopened through the current UI. “Completed” means the human review task is closed, not that FOOTMOT executed a transfer, player edit, match change or other core operation.
- The Task Center validates the local task-store shape, keeps records in a null-prototype in-memory dictionary, rejects inherited/fabricated task IDs and invalid state transitions, and reports localStorage write failures without claiming success. Malformed task rows are filtered from the advisory store.
- Current task storage is device-local. It is not yet synchronized across devices or backed by a server-side queue.
- The event detector and newsroom are rule-based, not an LLM. `ai/ai-world-news.js` turns supported event records into deterministic Vietnamese news drafts with stable IDs. Drafts are displayed locally in Operations Center; there is no external publishing step, model-backed writing or scheduled generation yet.
- News drafts are generated from saved league match history and active knockout-bracket details (quarter-final, semi-final, final, and each saved leg), including match results, red cards, hat-tricks and high-scoring matches. Bracket competition and leg/round labels are carried into the event. Duplicate match IDs across league and bracket sources are suppressed rather than linked to an arbitrary record. The extractor does not infer motives, tactical causes or other facts absent from the source event.

## Player impact and trait-event parity

- Match trait bonuses now accept explicit player pools. Domestic fixtures calculate team trait totals and opponent counters from players available for that fixture; knockout fixtures calculate them from the selected strongest XI. Injured, suspended and non-selected players no longer contribute passive match bonuses or counter traits in those flows.
- League and knockout simulations share one bounded trait-highlight allocator. It emits the same type=trait schema for attack, creation and defensive traits, with per-role event caps and the existing late-match window for “Nỗ lực đến cùng”. Trait highlights are evidence, not additional goals.
- AI World extracts trait_spotlight records from saved trait highlights and goal events carrying trait metadata. Newsroom drafts and review tasks retain match, competition and round/leg provenance.
- Numeric player IDs, including 0, are now treated as stable identities by hat-trick and trait-event extraction.
- The read-only Data Audit flags OVR >=88 players aged 23–34 who remain in generic starter/core statuses for human review. It deliberately excludes explicit rookie/veteran labels and does not rewrite player statuses or assign traits automatically.
- OVR continues to influence team strength and scorer weighting; Superstar status influences selection/appearance weighting; individual traits provide role-specific bonuses, counters and match highlights. These are separate levers rather than a rule that every high-OVR player must receive a trait.

## Validation performed

- Current snapshot was inspected: 220 players, 28 clubs and 139 saved league match-history records; all 139 match IDs were unique and all records passed the implemented field-presence checks. It contained 0 saved knockout detail objects in the three active bracket competitions.
- Event extraction from that snapshot produced 139 match-result events, 11 red-card events, 6 hat-trick events and 20 high-scoring events. The new knockout extraction path is covered separately by a synthetic two-leg quarter-final fixture; it preserves the competition, leg, match ID and source-event linkage.
- Event IDs were unique and stable across repeated runs. If a match ID is duplicated between any source records, all ambiguous copies are omitted.
- Task generation was idempotent across repeated sync calls (17 tasks in the current snapshot); changing one task status persisted separately.
- The source snapshot remained unchanged during event and task tests.
- Integration tests now also verify that two-leg knockout details produce separate, correctly linked AI World events, Newsroom drafts and Task Center tasks, and that a duplicate ID shared between league and knockout history is suppressed. These are module-level pipeline tests; a full browser end-to-end test, live-device cup workflow and cross-device sync test have not yet been performed.


## AI World Newsroom foundation

- `ai/ai-world-news.js` converts supported event records into concise Vietnamese draft headlines and summaries.
- Each draft retains its source event ID, match ID, competition and the supplied round/leg context so it can be traced back to league or knockout match details. The local schema accepts older rows that predate the round field and treats the missing label as empty.
- The generator is deterministic and does not publish content, call an LLM, or alter football data.
- Newsroom drafts are rendered in the Operations Center as drafts, not as published news.


- The draft-only Newsroom also accepts validated knockout performance insights: top scorer, top assist, goal-contribution leader, top-rated player, elite-profile performance and trait-event spotlight.
- Knockout insight validation checks the bracket-detail source, unique roster identities, sample sizes, competition context, score/evidence counters and trait-event samples before drafting. Missing historical trait names remain missing; the current player profile is not used to invent past trait activations.
- Each generated story keeps a stable World Intelligence source ID, competition and draft status. Aggregated knockout reports have no single match ID and are not assigned a fabricated one.
- Newsroom storage preserves user-edited headlines/bodies and never publishes automatically. These additions do not call an external model or mutate football data.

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

## Knockout engine regression pass (development branch)

- Consolidated red-card scoring effects into one post-event processing layer. The previous red-card effect in `addDrama()` was removed so it cannot stack with the later red-impact pass.
- A dismissed side is marked with an internal `counter` tactical shift from the dismissal minute. This is recorded in the match detail as `tacticalShifts`; the club's saved tactic is not changed and no modal is shown.
- The remaining red-card effect is bounded by the existing time-based 5–20% factor per dismissal, accumulated to a 35% cap for multiple dismissals on one side. It affects post-dismissal goal/chance conversion and extra-time goal chances.
- Red-card/injury discipline enforcement now precomputes the earliest off-pitch minute before filtering events. This makes same-minute ordering deterministic and preserves the second-yellow event that directly triggers a dismissal, while rejecting later actions by the dismissed player.
- Legacy penalty replay reconstruction now uses a bounded search for valid opening-five kick sequences and a deterministic sudden-death reconstruction. It no longer retries random logs up to 200,000 times. Impossible scorelines return no fabricated replay.
- The shootout hard-cap fallback now appends a balanced sudden-death pair, so both sides take the same number of kicks and the kick log matches the final shootout score.
- Match Integrity checks now compare penalty kick log totals with `pens.home/away`, validate kick side/outcome fields, and verify alternating kick order. It also inspects saved knockout bracket details (`legs` when available, otherwise `detail`) in the Operations Center. The current snapshot contains 0 saved knockout detail objects in each of its 3 bracket competitions, so no historical knockout details were available for retroactive validation yet.

### Regression results after the changes

- 5,000 completed knockout simulations were run using the actual current 220-player / 28-club roster data, cycling through all 28 clubs. The actual knockout function and its event, red-card, timing, shootout and discipline helpers were extracted from the application code. Surrounding app services (team strength, trait profile, trait-highlight generation and match ratings) were mocked; this is an isolated integration harness, not browser end-to-end testing.
- In those 5,000 runs: 0 score/event mismatches, 0 Match Integrity failures, 0 actions by a player after dismissal, 0 tactical-shift metadata mismatches, 0 penalty-log mismatches, 0 winner-resolution mismatches and 0 invalid event minutes. The sample included 710 red-card matches, 846 extra-time matches and 434 shootouts.
- 100,000 additional shootout runs produced 67 distinct penalty scorelines; every observed scoreline was reconstructible for replay (0 unsupported), and every kick log matched its returned score (0 mismatches). The longest observed shootout had 62 kicks, including the documented 60-kick cap plus one sudden-death pair.
- The saved non-knockout match history was re-audited: 139/139 records passed the current rules. The Operations Center UI script passed JavaScript syntax compilation after adding bracket-detail auditing.
- Still not completed: real-browser end-to-end tests, cross-device sync tests, and stress tests with the production trait/profile/rating services enabled. The harness results do not certify those areas.

## Match save, replay, rollback and synchronization safeguards

- Added a staged knockout simulation wrapper. It snapshots the participating players' season-stat rows and the two clubs' saved tactics, captures only the injury/suspension changes produced by the match as an availability journal, and restores the original rows/tactics before returning the preview. Prediction/odds calculations use this staged path and do not commit match effects.
- Availability journals preserve both numeric values and whether the `injured` / `suspended` properties existed before the match. Applying or reversing a journal preflights every affected player first; if any current state differs, the operation is rejected without partially applying the journal.
- Added a per-competition `cupStatLedger` keyed by stable match ID. A match contribution is added once, a duplicate application is rejected, and rollback prevalidates all counters and rating entries before subtracting. Empty player rows are removed after a full reversal.
- Ledger seeding from saved bracket details is an explicit pre-transaction step. The incremental update function does not rescan the live bracket during each subtraction; this avoids re-adding a match ledger entry while a multi-match rollback is still clearing its node.
- Knockout replay now uses a transaction snapshot of player availability stats, cup stats, cup ledger, bracket state and career totals. Replaying a first leg reverses its old second leg and all downstream knockout results first; replaying a second leg preserves the first leg. If any journal or ledger reversal fails, the pre-operation snapshot is restored.
- Editing a team or winner in an earlier bracket round invalidates dependent later-round results. Rollback order is final, affected semi-finals, then affected quarter-finals; feeder teams are recalculated only after invalidated winners have been cleared. Old matches without availability journals are deliberately preserved with an integrity warning instead of being guessed at or silently subtracted.
- Added a collision-resistant match-ID generator for regular and knockout match details. It combines a per-page sequence, timestamp and random/UUID suffix, and checks currently saved match-history and bracket details before returning an ID.
- Added a submission lock and rollback snapshot around league phase advancement. The snapshot includes the season plus club H2H and tactic fields, since the match engine may fill a missing default club tactic during simulation. Knockout simulation also has a submission lock to prevent double-click duplicate writes.
- The sync connector saves locally first, then schedules a cloud sync; it uses the `footmot_save` RPC with the previously observed `updated_at` revision and prompts on conflicting edits. A cloud write is not synchronous with `saveData()`; cross-device behavior still requires live-device testing.

### Replay and ledger regression results

- A full bracket fixture was constructed with actual FOOTMOT roster data (8 clubs): four two-leg quarter-finals, two two-leg semi-finals and one final (13 saved match details). The actual knockout simulator, staged wrapper, bracket synchronizer, cup ledger and `simulateBracketMatch()` replay flow were exercised; supporting team-strength, trait-profile, match-rating and browser/UI services were mocked.
- Replaying a quarter-final first leg reduced the active ledger from 13 entries to 7: the old first/second legs and all dependent semi-final/final matches were reversed, then one new first-leg detail was stored. Replaying its second leg resulted in 8 active quarter-final details, preserved the new first leg, and left both semi-finals and the final cleared for re-simulation.
- After both replay operations, all active detail IDs matched ledger IDs one-to-one (no orphan or missing entries), and every player's career matches/goals/assists delta matched the remaining cup-stat contribution.
- In a separate bracket invalidation run, changing a quarter-final winner cleared its dependent semi-final and final; 13 ledger entries reduced to 10 live details with no orphan ledger entries and zero aggregate-stat mismatches.
- Idempotency checks confirmed: first application succeeds, duplicate application is rejected without changing cup stats, and reversing the applied contribution removes the now-empty player rows.
- Journal checks confirmed staged simulation leaves season player stats and club tactics unchanged; forward then reverse restores the original state including absent `injured` / `suspended` properties. A deliberately mismatched player state caused reversal to return false without partially changing other players.
- A deliberate replay failure was also injected into the actual bracket replay flow. The before/after snapshots were equal for player stats, cup stats, ledger, bracket and career totals; the replay was aborted rather than partially committed.
- All 8 inline JavaScript blocks and the Operations Center UI script passed syntax compilation after these changes.
- Not yet performed: a real-browser test of localStorage/desktop file writes, actual Supabase cloud commits, realtime conflict handling, or a phone-to-computer / computer-to-phone round trip. The repository-level tests do not prove cloud synchronization under a real authenticated session.

- The cup-stat rollback preflight also verifies player career matches/goals/assists before subtraction. If a career total is too low to reverse safely, the transaction stops instead of silently clamping it to zero.
- `renderBracket()` now persists successful automatic bracket reconciliation locally when feeder/result state or saved match effects changed. It skips honour backfills while bracket integrity rollback is blocked. Cloud synchronization remains queued by the existing sync connector after local save.
### Cross-device sync and desktop durability review

- Desktop persistence now commits the complete `{ players, clubs, season }` payload to one `data/bundle.json` file using a same-directory temporary file, file flush, and rename. This avoids a partially updated three-file state becoming the next startup source of truth.
- Existing `players.json`, `clubs.json`, and `season.json` remain compatibility mirrors. Startup prefers the committed bundle; installations using the legacy three-file layout are migrated once on first load.
- Cloud pushes now verify that the returned RPC revision matches the subsequently fetched cloud row and that the stored payload hash matches the exact local snapshot. A mismatch schedules another sync pass rather than marking the device clean.
- Offline edits remain local-first. After connectivity returns, the existing revision/hash comparison decides whether the device can push, pull, or must ask the user to resolve a conflict. No automatic field-level merge is attempted.
- Important deployment dependency: safe simultaneous writers require the deployed `footmot_save` PostgreSQL RPC to compare `p_expected` and update the row in one database transaction, returning null when the expected revision is stale. The function definition and live two-device race have not yet been verified from this repository; client-side verification is not a substitute for an atomic database compare-and-swap.
- Not yet performed: Electron power-loss testing, browser offline/reconnect testing, and authenticated two-device Supabase race testing. Do not treat the sync path as production-verified until these are run against the deployed database function.

- Desktop startup now fails closed when the authoritative Electron data read throws (for example, a malformed bundle or unreadable data file). It does not silently fall back to potentially stale browser `localStorage`; the user is shown an explicit warning so the source can be inspected and backed up first.

- Added `supabase/diagnostics/inspect-footmot-save.sql`, a read-only Supabase SQL Editor diagnostic that returns the deployed `footmot_save` definition/signature, relevant table columns and constraints/indexes, plus RLS state and policies. The deployed function was subsequently inspected: it uses `SELECT ... FOR UPDATE`, checks `p_expected` against the locked row's `updated_at`, returns null on a stale revision, and performs backup plus update in the same function transaction. The live `footmot_data` primary key is `owner_id`; backup `owner_id` defaults to `auth.uid()`, and the authenticated backup INSERT policy checks `auth.uid() = owner_id`.

## Supabase RPC inspection and timestamp-ordering proposal

- The live `public.footmot_save(jsonb, timestamptz, text, text)` definition was inspected in Supabase SQL Editor. It is `SECURITY INVOKER` (`prosecdef = false`) and uses `search_path = public`.
- The function performs a row-level `FOR UPDATE` lock, compares the supplied expected revision with the locked row's `updated_at`, and returns null when the revision is stale. For the first insert, it uses `ON CONFLICT DO NOTHING` and returns null if another transaction created the row first. These are the core database-side compare-and-swap safeguards; this is stronger evidence than the earlier repository-only assumption.
- Live schema checks confirmed `footmot_data` has `PRIMARY KEY (owner_id)`. `footmot_backups.owner_id` is NOT NULL with default `auth.uid()`. The authenticated RLS policies allow users to read/insert only their own backups, and the function's backup INSERT omits owner_id intentionally because the default supplies it.
- A subtle timestamp-ordering risk remains: the live function initializes `stamp := clock_timestamp()` before waiting for `SELECT ... FOR UPDATE`. A transaction delayed on that row lock can therefore potentially write a revision timestamp captured before the transaction it waited for. This can make revision timestamps non-monotonic even though the row lock and expected-revision check prevent a stale writer from blindly overwriting a newer row.
- Added `supabase/diagnostics/proposed-footmot-save-timestamp-fix.sql` as a review-only proposal. It moves timestamp generation until after the row lock and expected-revision check for existing rows, and uses `greatest(clock_timestamp(), cur.updated_at + interval '1 microsecond')` so the new revision is strictly later than the locked revision. It retains the inspected function signature, invoker/RLS model, backup insert and compare-and-swap behavior. It is NOT an applied migration and must not be run without explicit review and a backup/rollback plan.
- Still not performed: authenticated concurrent-writer race testing, lost-response testing, browser offline/reconnect round trips, and Electron durability/power-loss testing. Static syntax checks do not certify these behaviors.


## Additional sync-path review (read-only audit)

- Reviewed the complete current `footmot-sync.js` flow after inspecting the deployed RPC.
- The client snapshots the local payload before starting a push, backs up the remote payload locally, calls the CAS RPC with the fetched `updated_at`, then reads back and verifies both revision and payload hash. If the server returns null for a stale revision, the client schedules another sync pass rather than marking the local state clean.
- A save that occurs while a sync is busy sets the retry flag; the current sync pass is followed by another pass. Local edits remain local-first.
- Risk requiring a real-device test: `pull(remote)` awaits backup operations before applying the fetched remote snapshot. The UI checks for active form controls/overlays before starting a pull, but a user edit could theoretically begin during those asynchronous backup operations. The current flow does not establish a global edit lock around the complete pull transaction. Do not claim this race is eliminated until it is either guarded in code and tested or shown not to be reachable through the UI.
- Recovery-path test still required: simulate a cloud RPC commit whose response is lost, then verify the next sync recognizes the identical cloud payload and does not present a false conflict or duplicate destructive write.
- Additional real-device tests required: concurrent authenticated writes from two sessions; editing while a pull is preparing backups; offline edits followed by reconnect; restore while the other device has newer data; and Electron save failure during pull.
- No production SQL function or RLS policy has been changed. The timestamp proposal remains a review-only file.


## Pull and restore asynchronous-edit guards

- Updated `pull(remote)` to snapshot and hash the local payload before backup awaits. Immediately before applying the remote snapshot, it rechecks the live payload hash and active editor/overlay state. If local data changed or an editor opened during the backup wait, it aborts the pull, leaves local state untouched, and schedules another sync pass so the newer local revision is handled as a conflict.
- Updated `restore(...)` with the same pre-apply guard after local/cloud backup writes. If local data changed or an editor opened while backups were being prepared, restore aborts before applying the selected backup.
- These guards close the identified asynchronous backup-preparation window. They do not replace integration tests, and they do not prove protection against every possible edit during the subsequent persistence operation. Real browser/Electron interaction tests remain required.


## Cloud-push snapshot guard

- Updated `push(remote, reason)` to refuse a push while an editor is active. After the asynchronous local backup of the remote snapshot, it re-hashes the current in-memory payload and checks editor state again before calling `footmot_save`.
- If local state changed during backup preparation, the RPC is not called; the user receives a clear retry message and the existing cloud revision is left untouched.
- This prevents the specific stale-snapshot window before the RPC call. It cannot cancel a local edit that begins after the RPC has already been sent; the subsequent local-save sync and database compare-and-swap still need integration testing for that interleaving.


## Final-apply window: serialized edit gate implemented; integration validation remains open

- The original race was that `applyLocal()` awaited Electron persistence while ordinary user actions could still mutate the old in-memory objects. Hash checks alone did not close that whole interval.
- A shared edit barrier has since been implemented in `footmot-sync.js`. Known asynchronous mutation workflows are tracked from the start of the sync script, before Supabase library loading or other startup waits.
- Before a remote apply, the barrier lets already-started mutation workflows finish while the UI remains usable. It does not wait while holding the local-write queue, avoiding deadlock with workflows that await `saveData()`.
- If the local snapshot differs from the pre-backup revision after those workflows finish, the remote apply aborts before writing. Once workflows are idle and no editor/overlay is active, the app installs a visible busy overlay, makes existing body children inert, blocks user input events, and rejects newly invoked tracked mutation entry points.
- The barrier is held across the serialized durable write and in-memory commit, and is always released in `finally`. A final payload/editor check remains as defense against unexpected programmatic changes.
- This is a meaningful application-level safeguard, not a substitute for live integration testing. Browser/Electron UI behavior, accessibility/inert behavior across supported devices, and mutations introduced by future code must still be tested.

## Mutation-entry-point inventory for the sync edit gate

A follow-up audit of the current `index.html` shows that the write surface is broader than the main player/club forms. The gate must account for all of these categories before it can be considered complete:

- Startup and storage lifecycle: `loadData()`, `saveData()`, `resetDefaultData()`, and migration/default-data paths.
- Player and club CRUD: `savePlayer()`, `deletePlayer()`, `saveClub()`, `deleteClub()`, plus position changes and drag/drop ordering (`setMainPos()`, `dropPlayer()`, `swapPlayers()`).
- Season and standings: player season-stat/rating handlers, standings editor, season change and age-confirmation flows, phase advancement, season close/summary, and reset operations.
- Match and knockout workflows: match simulation, bracket team/winner/leg changes, replay/rollback transactions, cup-stat and availability-ledger updates, and career-stat edits.
- Derived-data writers: automatic ranking/reconciliation, honour/award backfills, market/transfer updates, and other helpers that mutate `SEASON`, `PLAYERS`, or `CLUBS` before calling `saveData()`.
- UI-originated mutations are not limited to modal Save buttons: there are inline handlers, drag/drop events, direct field handlers, and asynchronous workflows that may mutate state before their eventual save.

This inventory began as a scope map, not proof that every write path had been exhaustively traced. The subsequent implementation uses two admission layers: known asynchronous mutation entry points are tracked until completion, while synchronous user-driven mutations are blocked at the document event boundary during remote commit. The tracked async set is recorded in the **Application-wide remote-apply edit barrier** section below.

The current application frequently mutates shared objects in place before calling `saveData()`; therefore, locking only the save function or only disabling visible Save buttons would be insufficient. The implemented gate waits for active tracked workflows to finish, revalidates the expected snapshot, then holds the UI barrier across the full asynchronous persistence window in `applyLocal()`, releasing it in `finally`. This is the current safeguard; any newly added async mutation path must be added to the tracker, and any newly added synchronous UI mutation path must remain event-driven or receive explicit gate admission. Re-run the source audit and extend regression tests whenever the write surface changes.


## Serialized local persistence and guarded remote apply

- Added a shared local-write queue in `footmot-sync.js`. Normal `saveData()` persistence and cloud/backup `applyLocal()` commits now pass through the same queue, preventing those durable writes from racing one another.
- `applyLocal()` snapshots and hashes the current local payload before writing the incoming snapshot. After the asynchronous Electron write completes, it checks both the in-memory payload hash and active-editor state again before swapping the global data references.
- If local data changed or an editor became active during that write, the incoming snapshot is not installed. The latest local in-memory payload is written back to durable storage and the remote apply is aborted with an explicit error.
- The final validation and in-memory reference swap contain no intervening `await`, so browser event handlers cannot interleave between those two synchronous operations.
- At this stage this narrowed the final-apply window but was not yet a complete application-wide mutation gate. The later **Application-wide remote-apply edit barrier** section below records the subsequent gate implementation and its regression coverage.
- Required tests: delayed Electron write with a user edit during the delay; editor opened during the delay; failed incoming write; failed repair write; normal local save queued behind a pull; restore while a local save is pending; and browser localStorage quota/write failure. Verify both in-memory and on-disk payloads after each case.


## Queue-wait race guard and regression coverage

- Extended `applyLocal(d, expectedLocalHash)` so cloud pulls and backup restores pass the hash captured before their asynchronous backup preparation.
- The expected hash is checked again inside the serialized write queue, immediately when the queued commit starts. If a local edit happens after the caller's pre-queue check but while the operation waits behind an earlier write, the remote apply aborts before writing the incoming cloud/backup payload.
- Both `pull()` and `restore()` now pass their pre-backup snapshot hash into `applyLocal()`; direct callers without a precondition remain supported for controlled uses.
- Added seven Node regression tests that execute the actual extracted production `applyLocal()` and queue implementation in an isolated VM: successful web apply; edit during delayed Electron IPC; editor opened during delayed IPC; failed Electron write; browser storage quota failure; a normal persistence task queued after apply; and a local edit made while apply is itself waiting in the queue.
- GitHub Actions run 54 (commit `37d208784b3fd24d4658601bc0d7d9604d4c7a93`) completed successfully. Standalone JavaScript syntax checks, all seven regression tests, and inline `index.html` script syntax checks passed.
- The regression suite verifies the focused persistence/apply behavior, not full browser UI event coverage, multi-device Supabase races, network loss, or real Electron filesystem/power-loss behavior. The app-wide edit gate described above remains an open requirement.


## Application-wide remote-apply edit barrier

- `trackMutationWorkflow()` is installed immediately after the sync status control is created, before loading the Supabase JS library and before waiting for application data. This matters because the page is interactive while those startup waits occur.
- The tracked asynchronous entry points are the current data-mutating workflows: default reset; player save/delete; club delete; league-phase advance/reset; season close; sandbox close; knockout simulation; Ballon d'Or selection/reveal/rejudge; transfer proposal accept/reject/manual transfer; youth-player creation; and the private asynchronous Hall-of-Fame editor handler.
- A separate synchronous tracker now covers the direct mutation entry points: player season-stat/rating changes; club-position refresh and lineup position/drag-drop changes; club save; standings save and automatic ranking; season change/age-confirmation; sandbox creation; bracket-leg changes; and transfer-proposal generation.
- Asynchronous wrappers keep a workflow counted until its returned promise settles. Synchronous wrappers preserve the original return value and release their active count in the same call stack. Both kinds reject direct calls while the remote-apply lock is held. Normal UI event handlers are also stopped by the document-level capture barrier.
- A source audit of the current page's async functions and synchronous writer entry points informed these lists; it is not a permanent guarantee against future code additions. Re-run this audit whenever new mutation handlers are introduced.
- `beginRemoteApplyGate()` waits for active tracked workflows before taking the lock, while still allowing their confirmation dialogs to be used. After the workflows drain, it revalidates the expected local snapshot and active-editor state before locking.
- The lock displays a clear status overlay, marks existing body children inert, blocks click/pointer/touch/keyboard/input/change/submit/drag events at capture phase, and rejects direct calls to tracked mutation functions. It restores prior inert, scroll, and aria-busy state when released.
- `applyLocal()` acquires the UI gate before joining `localWriteQueue`. It must not wait for active workflows from inside that queue: an active workflow may itself be awaiting `saveData()`, which would otherwise deadlock behind the current queue item. The expected hash is checked again after earlier queued saves have settled.
- Added 14 Node regression tests that execute the actual extracted production queue, gate, tracking, and `applyLocal()` code in an isolated VM. Coverage includes successful web apply; delayed Electron IPC with local edits; editor activation during IPC; Electron and localStorage write failures with gate release; normal save queueing; a local edit while remote apply waits in the queue; draining an in-flight async workflow; aborting after that workflow changes the local snapshot; blocking UI events and new tracked mutations during commit; verifying that all listed async and sync mutation entry points are wrapped; confirming synchronous wrappers preserve return values and reject direct calls while locked; confirming an in-flight mutation can finish a queued local save without deadlocking remote apply; and refusing an apply before writing whenever an editor is already open.
- GitHub Actions run 90 (push) for commit `6a3050b5ba585de1ed942eabb1a56402c8ade00e` completed successfully. JavaScript syntax checks, all 14 regression tests, and inline `index.html` script checks passed.
- The VM tests do not prove behavior in a real browser/Electron renderer, on touch devices, during OS-level process termination, or across simultaneous Supabase clients. The local apply barrier is now implemented, but those integration scenarios remain required before release readiness.

## Electron preload bridge and filesystem integration tests

- A repository audit found that `main.js` configured `webPreferences.preload = path.join(__dirname, 'preload.js')`, but the branch did not contain `preload.js`. Without that file, the renderer could not receive the `window.footmot` API that its desktop load/save/reset paths rely on.
- Added `preload.js` using Electron's `contextBridge.exposeInMainWorld()`. It exposes only `loadData()`, `saveData(data)`, and `resetData(data)`, mapped to the existing `load-data`, `save-data`, and `reset-data` IPC handlers. It does not expose `ipcRenderer`, `require`, filesystem access, or a generic IPC channel API.
- The current `main.js` BrowserWindow settings already specify `contextIsolation: true` and `nodeIntegration: false`; the preload test verifies those settings and that the referenced preload file exists.
- Added `tests/electron-storage.integration.test.cjs`. Its tests execute the actual `main.js` IPC handler code in an isolated VM while using a real temporary filesystem directory. They verify preload-to-main IPC routing; a renderer-style save/load/reset round trip; atomic bundle creation and legacy mirrors; bundle precedence over stale legacy files; migration from the legacy three-file layout; fail-closed behavior for corrupt bundles; preservation of the previous bundle and temp-file cleanup after a simulated atomic rename failure; best-effort legacy mirror failure; and rejection of invalid payloads without overwriting valid data.
- These are process-boundary and filesystem integration tests with mocked Electron objects, not a launch of the packaged Electron binary or a real Chromium renderer. They substantially improve coverage of the actual main-process handlers and real filesystem behavior, but live Electron startup, physical-device browser behavior, service-worker update behavior, and simultaneous real Supabase clients remain unverified.
- GitHub Actions runs 98 (push) and 99 (pull request) for commit `4e33a13e5ddb7bdec402c7efd4ed5949f9be0d7b` completed successfully. Across the sync-gate and Electron integration suites, all 25 Node tests passed; standalone and inline JavaScript syntax checks also passed.

## Electron OAuth bridge correction and browser UI persistence coverage

- A follow-up source audit traced the desktop GitHub OAuth path end-to-end. footmot-sync.js called window.footmotAuth.login(data.url), and main.js registered the github-login IPC handler, but the checked-in preload did not expose footmotAuth. This left desktop OAuth disconnected even though the data IPC bridge was present.
- Added a separate, narrow footmotAuth.login(url) bridge in preload.js, mapped only to the existing github-login handler. The renderer still receives no generic IPC surface, ipcRenderer, filesystem API or Node integration; the main-process URL allowlist remains the validation boundary.
- Added a regression test that verifies the OAuth bridge name, its single exposed method, and the exact github-login IPC mapping. Existing data bridge tests continue to assert that the data API exposes only load/save/reset.
- The current Chromium smoke test exercises real browser UI player creation, local persistence across reload, player-directory navigation, editing an existing player, saving the edited name, and persistence of that edit after another reload. It also checks for uncaught page errors.
- Scope boundary: Chromium tests exercise the web renderer, not Electron's actual packaged runtime. Electron main/preload tests use mocked Electron objects and a real temporary filesystem. A real Electron binary launch, desktop OAuth round trip, physical-device testing and live multi-client Supabase race testing remain outstanding.

## Desktop packaging foundation

- Added a pinned npm manifest with Electron 35.7.5 and electron-builder 26.0.12, plus a Windows x64 NSIS installer script.
- The installer is per-user by default, allows choosing the installation directory, creates Start Menu/Desktop shortcuts, and explicitly keeps application data when the app is uninstalled.
- The packaging allowlist includes the renderer, main/preload processes, sync module, seed data, manifest, icons and AI modules. Test fixtures, diagnostics and repository-only documentation are not included in the installed app.
- Important persistence correction: a packaged Electron app must not write into its installation directory or the read-only ASAR archive. Packaged builds now resolve the data directory under Electron's OS-specific `app.getPath('userData')`; unpackaged development continues using the repository-local `data/` directory. The explicit `FOOTMOT_DATA_DIR` override remains available for isolated tests.
- Added a regression test for the packaged userData path and packaging-manifest checks. These validate configuration and path selection, not an actual generated Windows installer.
- Release gate still required: run the Windows x64 packaging job, inspect the generated installer and installed file layout, then launch the installed app and verify data persistence across app restart and uninstall/reinstall behavior. No installer is being represented as built or signed yet.

## Real Electron runtime smoke test

- CI now installs the Electron runtime and launches a temporary isolated copy of the app under Xvfb. The test passes `--no-sandbox` only to this isolated CI launch because the hosted runner does not configure Chromium's SUID sandbox helper; the production BrowserWindow configuration is unchanged.
- The launched app loads the checked-in preload and verifies both exposed bridges. Through the real renderer-to-main IPC path it saves, reads and resets a representative data bundle, then the test verifies the resulting bundle on disk in a temporary directory.
- The first real-runtime attempt correctly exposed the hosted runner's SUID sandbox configuration issue. The test-only launch flag resolved it; it does not disable sandboxing for normal desktop launches.
- Earlier focused validation snapshot (commit `51d567f0d24c468836c142568c2341d8e6bc8ed9`): 30/30 Node tests passed, 0 failures, 0 skipped; Chromium browser smoke passed; real Electron binary smoke passed; 8 inline scripts passed syntax checks. The more recent 173-test validation and the added real league-phase browser smoke are recorded in the dated sync-validation sections below.
- The OAuth regression suite now covers both rejection of non-allowlisted authorization URLs and a positive loopback callback roundtrip. The test injects the external-browser launch and sends a synthetic authorization code to `127.0.0.1:54321`; it validates callback handling only, not a real GitHub account, Supabase authorization exchange, or token persistence.
- Scope boundary remains: this is a real Electron binary launch and local IPC/storage roundtrip, but not a packaged installer test, a full interactive desktop UI workflow, a live GitHub OAuth exchange, or a live multi-device Supabase concurrency test.

## Task Center lifecycle and storage hardening (30 December 2026)

- Added a constrained task state machine: new tasks can be approved, rejected or ignored; approved tasks can be completed, rejected or ignored; rejected, ignored and completed tasks are terminal.
- The UI now exposes “Đánh dấu hoàn tất” only for approved tasks. The action only closes the advisory review record and never executes a football-data mutation.
- Task IDs must be non-empty strings from supported world-event types. Stored records are schema-filtered, keyed in a null-prototype in-memory dictionary and accessed using own-property checks to avoid inherited-key confusion.
- Repeated event sync remains idempotent and preserves the user's saved status/timestamps. Failed localStorage writes return an error instead of a success result.

## Newsroom draft persistence and editing

- `ai/ai-world-news-storage.js` stores Newsroom drafts separately from the season payload under the device-local key `footmot_ai_news_drafts_v1`.
- On render, newly detected event drafts are added only when their stable draft ID is not already present. Existing user edits are not replaced by regenerated source text.
- Users can edit a headline/body, save the edit, reopen the app and recover the saved draft, or explicitly delete a draft. Saved edits are marked `EDITED`; generated entries remain `DRAFT`.
- Storage reads validate the version, collection, draft fields, timestamps, maximum count and unique IDs. Malformed or unreadable storage is reported and never silently reset or overwritten. Storage quota/write errors are surfaced to the UI.
- This storage is local to the current browser/Electron profile. It is not synced to Supabase or other devices, and drafts are not published externally. Export/backup and cross-device recovery remain future work.
- Regression tests cover first-time seeding, idempotent generation, edit persistence across reload, corruption/duplicate rejection, storage failures and explicit deletion.

## Desktop one-time backup regression coverage (30 December 2026)

- The production `backupOnce()` helper copies into a temporary sibling directory and renames the completed copy into place. A failed/partial copy is cleaned up and does not publish a destination that would block a later retry.
- Regression tests execute the actual production helper in an isolated VM against a temporary filesystem. They verify backup placement beside writable data, preservation of an existing backup, cleanup after an injected mid-copy failure, and successful retry on the next invocation.
- The failure is logged without preventing app startup. Tests do not simulate OS power loss, abrupt process termination at every filesystem boundary, simultaneous first-run instances, disk-full conditions, permission changes, or restore-from-backup UX; these remain separate release checks.


## Desktop OAuth cancellation and overlapping PKCE-flow guard (30 December 2026)

- The loopback callback now distinguishes successful authorization from provider denial/cancellation. A callback without an authorization code no longer displays a success message, and the error surfaced to the renderer prefers `error_description`, then the provider's `error` code.
- The renderer now serializes desktop login attempts. A second click while a PKCE callback is pending is ignored, preventing a new sign-in attempt from replacing the verifier used by the first pending flow. The guard is released in `finally`, so a later retry remains possible after either success or failure.
- Added an HTTP loopback regression test for the provider-denial response and a focused renderer test proving duplicate clicks do not start a second flow and a new attempt can start after failure.
- These tests exercise the callback and concurrency guards with synthetic responses. They do not establish a real GitHub account sign-in, Supabase token exchange/refresh, account recovery, or the exact redirect allowlist behavior of the live project; those remain end-to-end release checks.


## Supabase RPC validation and read-only diagnostics hardening (30 December 2026)

- The proposed `footmot_save` SQL now checks that `players` is an array before calling `jsonb_array_length`, then checks non-empty players and array-typed clubs in separate statements. This avoids passing malformed JSON container types to an array-only function.
- Added static regression tests that keep the diagnostic SQL read-only and verify it continues to inspect the RPC definition, table constraints, RLS state/policies, and effective ACLs.
- Added static ordering checks for the proposed RPC: authenticated owner check, owner-scoped row lock, expected-revision comparison, post-lock revision timestamp, backup insertion, then data update.
- Important: `proposed-footmot-save-timestamp-fix.sql` remains a review-only proposal. No production Supabase schema, RPC, policy, grant, or user data was modified by this work. The diagnostics must be run against the live project by an authorized owner before any database change is considered.


## Sync push failure-path regression coverage (30 December 2026)

- Added regression coverage proving that a failed pre-push device backup prevents the compare-and-swap RPC from running.
- Added coverage proving that an RPC error never advances local sync metadata.
- Added coverage for an unavailable post-commit cloud readback: the request may already have committed remotely, but the local device is not marked synchronized until the returned revision and payload can be confirmed.
- Together with the pull/apply tests, the suite covers backup-before-apply ordering, device/cloud backup failures, local edits during backup, stale snapshot rejection, atomic local apply/rollback, compare-and-swap conflicts, and confirmation mismatches.
- Validation on commit `63bcb3f6ca3432154418a7854bc629fffb334874`: both GitHub Actions push run `52776706486` and pull-request run `52776719688` completed successfully. Each run passed all 173 Node tests (0 failures, 0 skipped), the real Chromium PWA smoke test, the real Electron preload/IPC smoke test, and syntax checks for all 9 inline application scripts.
- Scope remains limited to automated/offline validation. The tests do not replace a real GitHub OAuth sign-in, a live Supabase authorization-code/token exchange, concurrent edits across two real user devices, or restore/upgrade QA on the user's own Windows installation.

- Extended the real Chromium smoke test to reset only its isolated in-browser seed league and execute the production first-phase simulation. It verifies all participating standings rows reach 7 played matches, real match-history records are created, the phase snapshot is stored, the next phase marker advances to GĐ2, and the same state is present in the durable local bundle. This test passed on commit `1aa2fadc2652ad3b3d95198d38b85adbfc9f63e1`; both push run `52777620709` and pull-request run `52777629282` completed successfully with 173/173 tests passing.


## Match-event realism and dismissal integrity (31 December 2026)

- Added the shared pure helper module `ai/ai-match-event-engine.js`, used by both league and knockout match simulation.
- Goal-scorer selection now soft-limits repeated scoring: after a player has scored twice, the weighted selector usually prefers a teammate with fewer goals; hat-tricks remain possible rather than being hard-capped.
- Card assignment now balances independent card incidents between the two teams. Knockout second-yellow generation is admitted only when it does not push the incident-count imbalance beyond the configured bound; direct reds avoid players who have already been booked. Independent card incidents are spaced by at least two simulated minutes, while the second yellow and its linked red dismissal remain at the same minute.
- League second cautions are scheduled after the player's earlier yellow, with a minimum five-minute gap. The linked dismissal remains attached to the second yellow for audits and discipline handling.
- A real match-integrity smoke test exposed a subtle field mismatch: goal events identify scorers with `scorerId`, while the former dismissal filter only checked `playerId`. The shared discipline helper now checks both identifiers, removes goal/other actions after a dismissal, and clears assists credited to an already-dismissed player. Deterministic unit tests cover post-dismissal scorer filtering, assist removal, and preserving the second-yellow/red pair.
- The new helper is included in the PWA service-worker shell cache; the offline smoke test verifies that it can still be fetched with the network disabled.
- Extended the isolated Chromium smoke test to run a complete three-phase league season and 12 production knockout simulations. It audits score/event agreement, team card balance, card spacing, second-yellow linkage and post-dismissal actions without changing user data.
- Validation on final code/test commit `c8c4bbd0dd14c92335c5fe4c5af8aa4c79d7fef6`: GitHub Actions push run `52866082249` and pull-request run `52866086646` both completed successfully with 186/186 tests passing, 0 failures and 0 skipped tests. The Chromium PWA boot, full-season simulation, 12-match knockout smoke and offline service-worker smoke all passed.
- Windows desktop packaging for the matching runtime code at commit `54e8439497c46127178407a05316c9421fc167f1` completed successfully in run `52866074795`. The x64 NSIS installer was silently installed, the installed app was launched, the Electron IPC smoke marker was confirmed, and the expected durable bundle was read back. Uploaded installer artifact ID: `18289235552`.
- This is automated validation, not a substitute for watching a broad sample of match highlights/gameplay on a real user's save. Live OAuth, multi-device sync and restore/upgrade checks remain separate release gates.


## Red-card rarity and numerical-advantage tactics (31 December 2026)

- Centralized red-card probability settings in `ai/ai-match-event-engine.js`. League/direct red is 1.8% per match and second-yellow dismissal is 1.2%; knockout/C1 direct red is 2.0% and second-yellow dismissal is 1.8%. The combined configured probability is therefore about 3.0% per league match and 3.8% per knockout match, before eligibility constraints for a second yellow. Yellow-card frequency remains governed by the league/competition yellow-card distributions.
- Applied the league rates to real league matches and ghost/filler match simulation, and the knockout rates to C1 and other knockout simulations. A second-yellow dismissal requires an earlier caution for the same player; the second yellow and linked red remain a single dismissal incident at the same minute.
- Direct-red allocation in knockout games now checks the actual event log before assigning a side, so a final direct-red incident cannot push the two teams' primary card-incident counts beyond the two-card balance guard. Existing yellow balancing and minimum spacing remain in place.
- Added a shared dismissal profile. The dismissed team switches its effective tactic to `counter` (a deeper, more defensive block); its attack factor decreases with the time remaining. The opponent receives higher pressure, chance-creation and goal-conversion factors, with the effect stronger when the dismissal occurs earlier.
- Both simulation engines now reflect that advantage in the event log: a limited share of the short-handed side's later goals become chances; the opponent can convert a higher share of existing chances, receives extra pressure chances, and has a higher chance of assists on its post-dismissal goals. These additions are deliberately bounded so a red card does not force an automatic goal or guarantee a win.
- League match history and knockout match detail now display tactical shifts and added pressure chances. Match event notes are escaped before rendering.
- Extended deterministic regression tests for configured rates, early-versus-late tactical severity, low-block behavior, opponent pressure, chance conversion, assist creation and the no-red control case. The Chromium smoke test also runs the production knockout engine and a synthetic red-card transition using the real browser-loaded module.
- Validation on current code/test commit `d2591fa4a2155944a8f28569b0f723694fac48c4`: GitHub Actions push run `52869559158` and pull-request run `52869568033` both succeeded with 190/190 tests passing, 0 failures and 0 skipped. Chromium boot, full league season, 12 knockout simulations, red-card tactical smoke and offline PWA shell checks passed.
- Windows x64 packaging for the matching application-code revision `9ebf672c67d427836d1cac39af8bbcd19ae1f36a` completed successfully in run `52869549404`. The installer was silently installed and the installed app launched; the Electron runtime/IPC smoke marker and persisted bundle checks passed. Artifact ID: `18288824306`. The later `d2591fa4` commit only added regression-test coverage.
- This calibration is an explicit simulation design choice, not a claim that real-world red-card frequency is identical across all competitions. Continue monitoring distributions across many simulated seasons before release; real-save gameplay review remains a separate QA step.
## Dismissal identifier edge cases (31 December 2026)

- Hardened the shared match-event helpers to consistently resolve dismissed actors from either `playerId` or `scorerId`, normalize numeric/string identifiers, and preserve valid zero-valued IDs.
- The same normalization is used when deduplicating red-card tactical state and when selecting eligible outfield players for generated pressure events. Duplicate dismissal records for the same player no longer inflate the dismissed-player count; a player dismissed later remains eligible before the recorded dismissal minute.
- Added regression coverage for scorerId-only dismissal records, assists credited to dismissed players, numeric/string ID equivalence, duplicate dismissals and both teams receiving dismissals in one match.
- Validation on test commit `7b781439744bcd8a1f9fd7951fcb9b3dedf69693`: push run `52872179626` and pull-request run `52872186591` both completed successfully with 192/192 tests passing, 0 failures and 0 skipped tests.
- The Chromium production PWA/offline tests and full-season/12-match knockout smoke remain part of that workflow. Windows x64 packaging for the matching application-code revision `9331fc6dce2d47a4e7cde3a7ce2ada261d87d0d6` completed successfully in run `52872159435`; the installer was installed and launched in the runner, and its Electron IPC and persisted-bundle checks passed. Artifact ID: `18291213681`.
- These automated checks do not replace real-save gameplay review, a real GitHub OAuth/Supabase authorization flow, or a Windows install/upgrade check on the user's own computer.


## World Intelligence 1.0

- `ai/ai-world-intelligence.js` produces a deterministic, read-only intelligence report from the currently loaded snapshot.
- League pulse reports the saved table leader, runner-up and points gap. When the table has no explicit `points` field, points are calculated from saved wins and draws (3 points per win, 1 per draw).
- Club-form signals use the order of `season.matchHistory` and only include matches with complete, non-negative integer scores, competition and match IDs. Signals include a three-match winning streak, five-match unbeaten run, three clean sheets, or a change of at least five points between two adjacent five-match windows.
- Player momentum compares two non-overlapping samples of five valid ratings. A signal is created only when at least ten rating values exist and the average changes by at least 0.6 points. Player identity must exist in the current roster; unknown generated IDs are not assigned guessed names.
- Each insight has a stable ID and evidence fields identifying its source table, relevant match IDs, score sequence or rating samples. The UI displays the finding and its data provenance.
- This module is not a language model, does not make predictions or causal claims, does not call external services, and never writes to player, club, table, match, or season records. Its findings are bounded by the saved data and match-history ordering.


## World Intelligence Newsroom integration 1.1

- The Newsroom accepts a bounded allowlist of World Intelligence finding types: league pulse, winning streak, unbeaten run, clean sheets, form rise/drop, and player rating rise/fall.
- Each draft uses the stable World Intelligence insight ID as its source event ID. The headline and body are taken directly from the deterministic insight title and summary; a finding is rejected unless it includes a recognized FOOTMOT source-table marker.
- Drafts are stored through the existing device-local Newsroom store. Existing edit-preservation, source-drift warnings, deletion tombstones, and read-back verification remain in place.
- The Operations Center combines match events and intelligence findings into the draft-only Newsroom. League/player insights are labelled as season-analysis sources rather than being assigned a fabricated match ID.
- The Newsroom does not publish externally, infer causes, call an LLM, or alter match/season data. Users must review/edit a draft before any use outside the app.
- The service-worker shell is version 7 so existing offline clients receive the updated Newsroom template code on activation.



## AI World player contribution stories 1.2

- World Intelligence adds league-level player goal and assist leaders from current roster records whose club maps to the domestic league and whose saved season counters are valid non-negative integers.
- A leader story includes the statistic type, positive leader value, tied player identities, club names, and the number of player profiles with usable data. Missing counters are not silently treated as zero.
- Player rating momentum uses exactly the latest ten consecutive rating entries. Any missing, sparse, out-of-range, or otherwise invalid value in that ten-entry window suppresses the trend; duplicate roster IDs are treated as ambiguous and are not used for player momentum.
- Repeated match IDs are suppressed before club form analysis. A new streak after a break receives a fresh source ID so a deleted or old Newsroom draft cannot block a genuinely new storyline.
- Newsroom accepts player goal/assist leader stories only when the evidence source is the saved player-season ledger, the leader value is a positive integer, and a non-empty leader evidence list is supplied.
- These findings remain deterministic, read-only, and draft-only. They do not edit player records, award statistics, or publish stories outside the device.

## Match substitutions and evidence-backed super-sub reporting

- The shared squad match engine now schedules its first substitution wave either at half-time or near minute 57, followed by waves near minutes 73 and 83. Half-time is an alternative first wave, not an extra automatic window. Extra-time fixtures receive an additional late window while retaining the caller's existing five-/six-substitute and three-/four-window limits.
- The score state informs substitution intent: trailing teams prioritize attacking options; leading teams prioritize defensive cover; level matches use fresh-player rotation. Injury replacements preserve role fit, and red-card dismissals never create a replacement.
- Fresh-player selection estimates running load by role (wide forwards, wing-backs and full-backs, central midfielders and strikers) and by high-intensity tactics such as pressing and total football. This is a role-based proxy, not a claim that the current player schema contains measured GPS or stamina data.
- High-intensity teams may rotate wide and forward roles more often. A young prospect is eligible for a development opportunity only when the saved roster contains one unambiguous player ID, the age is 16–21, potential exceeds OVR by at least four points, the quality gap is limited, and the replacement fits the outgoing role. The match event records the opportunity; it does not award a permanent ability boost.
- AI World reads saved substitution and goal events to identify substitute goal/assist contributions. A one-match impact story requires the player to be on the pitch during the contribution. A season-level super-sub story requires at least three substitute appearances, at least three goal contributions, and contributions in at least two distinct matches.
- Substitute stories are read-only and carry evidence from match.events. Ambiguous duplicate roster IDs and synthetic gen-* identities are excluded; a player's age is used only when one unique roster profile supports it. Newsroom validates the evidence and keeps every story as a local draft.
- The substitution engine does not assume every substitution is successful or goal-producing. It preserves player-count legality, appearance minutes, substitution limits and the no-replacement rule after a red card. Changes are covered by dedicated regression tests alongside the existing league/knockout integration suite.
- Match scoring is rebuilt from a chronological active-XI timeline in 15-minute phases, split again at substitutions, injuries and dismissals. A change displayed at minute M applies from minute M+1; each phase uses the players actually on the pitch, their role/OVR profile, available traits, team tactics and numerical advantage. The old starting-XI open-play sample is replaced rather than stacked with a second substitution-scoring modifier. Set-piece goals are retained, while red-card low-block tactics continue to affect later phases without double-applying the legacy scoring conversion.
- Pre-match lineup previews use read-only availability and tactic lookups. Opening a preview must not create or normalize season-stat rows, persist an inferred club tactic, or otherwise mutate the saved season. The PWA cache revision is advanced when the app shell receives this match-engine behavior.



## Manager Career foundation (incremental rollout)
- The next Manager Career slice introduces a pure deterministic 38-round fixture-calendar module for a 20-team domestic league. It generates 380 fixtures with stable season/league/round/home/away IDs, exactly 10 matches per round, every club appearing once per round, and a home/away reversal for every pair across the two legs. Validation rejects duplicate fixture IDs, repeated teams in a round, malformed team lists and unbalanced pairings.
- The fixture module is deliberately precached and independently tested but is not yet connected to live season state or match simulation. The integration step must reconcile the existing league schedule/filler teams, preserve prior results, and enforce one-time fixture transitions before the calendar is exposed in the HLV UI.


- The first slice stores one active manager appointment and a capped history in `SEASON.managerCareer`. The profile travels with the existing `{ players, clubs, season }` save bundle and its backup/sync path.
- `ai/ai-manager-career.js` is deterministic and side-effect-free. It validates exact club identity, current domestic-league membership and a zero-played league before accepting an appointment; it refuses a second simultaneous job and records resignation history.
- The UI adds a Manager tab and a “Trở thành HLV” action on club profiles. The permission contract reserves lineup, tactics, substitutions and direction of the managed club's matches, while excluding edits to player profiles, OVR, traits, results, other clubs and global season data.
- This is only the appointment/profile foundation. It does not yet simulate fixtures, alter league tables, create wages/contracts, award board trust or change the transfer market. Those systems will be added in separate validated stages.
- Season rollover mutates the existing `SEASON` object and resets selected competition fields rather than replacing the whole object, so this profile is retained. Regression tests cover eligibility, one-job exclusivity, resignation history and least-privilege permissions.


## Manager Career foundation — first implementation slice

- `ai/ai-manager-career.js` stores a versioned manager profile under `SEASON.managerCareer`, including the active club, domestic league, appointment season/date, and a bounded history of previous jobs. The domain module is deterministic and does not mutate its input snapshot.
- Appointment eligibility is checked against the selected club's unique record and its actual domestic-league standings. Every row in that league must have a valid `played` count of zero, and its `phaseByLeague` marker must be phase 1 (or absent, which defaults to phase 1). Progress in a different domestic league does not block an otherwise eligible appointment.
- Appointment and resignation use the same durable persistence/rollback helper as season mutations. Both workflows are registered with the application-wide remote-apply mutation tracker.
- The HLV tab and club-detail action expose the saved appointment profile. Ineligible clubs are visibly disabled; the current season is not reset to enable a late appointment.
- This slice does **not** yet simulate the manager's 38 domestic fixtures, build a match-by-match season schedule, provide an in-match control UI, or enforce the full manager permission boundary across every player/club editor. Those are explicit follow-up stages. The current dashboard states these limits and appointment itself does not create match results.
- Wages/contracts, board objectives/confidence, competitive transfer bidding, revenue accounting and FFP are not implemented by this slice. Do not infer or fabricate financial values until the all-club contract model is designed and migrated.


- The legacy squad/formation editor is now reachable from the HLV dashboard but is restricted to the appointed club during an active career. Its pre-existing local formation save remains device-local in `footmot-squads-v1`; Match Engine already reads that formation, but cross-device lineup synchronization remains a separate follow-up.
- The unrestricted global transfer window is hidden and its open/generate/accept/reject/manual deal handlers fail closed while a Manager Career appointment is active. A manager-specific market is not yet implemented, so the player cannot use generic transfers as a substitute.

## Manager Career permission boundary — first enforcement pass

- ai/ai-manager-career.js now exposes authorize(): without an active appointment it preserves existing app behavior; with an appointment it applies least-privilege checks. Only lineup management, tactics, substitutions and direct management of the appointed club's matches are declared as manager capabilities. Unknown, global-edit and other-club capabilities are not granted.
- The main player CRUD entry points reject profile/OVR/trait edits and deletions while a manager appointment is active. Club CRUD similarly rejects edits and deletion, and non-managed club cards no longer expose those controls during an appointment.
- Manual standings/result editing, rating/stat overrides, trait-role edits, bracket-team edits and manual knockout winner selection are blocked at their mutation entry points. The related global controls are disabled or hidden to make the restriction visible; the guards remain in place even if a stale UI or direct click reaches a handler.
- The manager retains the existing coaching surface for the appointed club: tactic changes and lineup ordering are checked against the managed club. Repositioning a player's master profile is still treated as a global player-profile edit, not a lineup action.
- Bulk phase simulation is blocked only when the selected domestic league is the manager's league, because the existing 7/24/38-phase flow would otherwise simulate the managed club's fixtures without the user. Other domestic leagues can still be advanced by AI World. A knockout fixture involving the managed club is held rather than auto-simulated until the Manager Career match controller is connected.
- The PWA shell cache is advanced to footmot-v18 so installed clients refresh the updated permission behavior.
- This is a first enforcement pass over the major editor, season, standings and knockout paths—not a claim that every mutation route or the full 38-round/cup match experience is finished. Continue the mutation-surface audit and add tests as each new manager workflow is connected.

## Manager Career domestic matchday — first playable round flow

- The dedicated deterministic fixture calendar is stored inside the active Manager Career record and is validated against the current season and domestic league. Its 38 rounds use the exact existing Match Engine home/away rotation.
- A matchday can only start with exactly ten outstanding fixtures for the earliest pending round and exactly one fixture for the appointed club. The round's ten pairings and home/away order are checked against the Match Engine schedule before simulation.
- Before any results are generated, all twenty teams must have a unique row and their played count must equal the previous completed round. Existing match-history fixture IDs are checked to prevent duplicate rounds.
- The manager sees both starting lineups, formations and the bench before confirming the round. The manager's saved, save-backed XI and tactic are used for that club's match. The manager can also save up to five pre-planned substitutions across half-time and three in-play windows; the Match Engine validates and applies them chronologically, while injury/red-card exits remain automatic safety handling. Fully interactive live substitutions and tactical intervention during the match are still a later stage and are disclosed before kickoff.
- The other nine matches in the round are simulated by AI in the same transaction. Real-team matches pass through the existing Match Engine and update standings, player-season statistics, availability/injury/suspension state, head-to-head and match history. Synthetic filler-vs-filler games continue to use the same lightweight score path as AI World.
- Each played match detail is tagged with its stable fixture ID. Duplicate history and duplicate match-stat ledger writes abort the whole round. The immutable fixture calendar, match history, standings and related season data are committed together with strict persistence and rollback on failure.
- The manager's match replay opens only after the round is durably saved. If the replay UI fails, the saved result remains intact and the user is told that only the replay failed.
- This first playable flow covers domestic league matchdays only. Knockout/cup/Champions League control, live user-driven substitutions and tactical changes during a match, board objectives/confidence, contracts, wages, budgets, transfers and FFP remain staged work. The PR remains Draft and must not be described as the complete Manager Career mode.

## Manager Career board objectives and confidence — domestic league

- A board plan is created at appointment using the appointed club's current team strength. The domestic target scales by strength: elite teams are expected to challenge for the title, strong teams target the top four, then top six/top ten/top fourteen, while weaker teams target survival.
- The short-term objective is at least one win in each rolling five-match window. The result window, completed/failed windows, season target and confidence are stored in the same save as the manager appointment.
- Board confidence changes from the manager's result, current league position relative to the club's target, completion of five-match objectives, and the user-selected prestige opponent. The confidence value is bounded; dismissal risk only appears after confidence falls to a very low threshold and at least two five-match windows have failed. A single poor run does not automatically dismiss the manager.
- Because the current club data has no authoritative derby/rivalry metadata, the HLV chooses one domestic opponent as a prestige rival. FOOTMOT labels it as a manager-selected prestige match, not an official derby. Its W/D/L record and confidence impact are tracked in the board plan.
- The final domestic target is assessed when the manager completes round 38. This board system is domestic-only for now; continental/cup objectives will be connected when managed knockout fixtures are playable.

- Manager Career knockout fixtures now use the appointed club's saved XI/tactic and saved substitution orders for quarter-finals, semi-finals and finals. The actual home/away orientation is previewed and must be explicitly confirmed for either leg.
- A managed knockout result is immutable from the manager UI: a completed leg cannot be rerolled, and a malformed bracket with downstream results is rejected rather than silently deleting match history. Existing cup-stat and injury/suspension journals remain handled by the bracket transaction.
- Knockout substitution instructions are forwarded to the same shared substitution engine used by league fixtures. The managed side follows the saved plan while the opponent remains AI-controlled; injury and dismissal safety handling remains automatic. The replay reports applied/skipped planned orders.


## Global player contracts, club finance and FFP foundation

- Every existing player receives a deterministic initial contract during save migration: annual/weekly wage, signing season, contract term and expiry. Valid saved contracts are preserved; moving a player through an approved transfer updates the club and creates the new club contract.
- Every club receives a season finance record with estimated revenue, transfer budget, annual wage budget, cash, annual wage bill, transfer-fee amortization, agent fees and FFP status. The baseline is derived from club strength/value and domestic-league context.
- Legacy transfer budgets are synchronized once with the new club-finance baseline only when the current season has no completed deals. If the save already contains completed transfers, its remaining budgets are preserved and reflected in the finance view.
- The simplified FOOTMOT FFP rule is `(annual wages + annual transfer amortization + annual agent fees) / annual revenue <= 70%`. Transfer fees are amortized over the new contract term and agent fees are amortized over the same period. FFP checks are performed before a deal is committed.
- Transfer acceptance updates the incoming player's contract, buyer/seller transfer budgets, buyer cash, annual wage bill, amortization and agent-fee ledger in one rollback-protected transaction. A deal that exceeds the transfer budget, wage budget or FFP limit is rejected.
- Finance is displayed in player profiles, club profiles and the active Manager Career dashboard. Manual salary negotiation, contract renewal/expiry decisions, board-granted budget negotiations, competing bids and richer club revenue streams remain future stages; the current wages and budgets are a deterministic foundation, not a fully negotiated market.


- Expired player contracts are marked as expired at season rollover and stop contributing to the club's annual wage bill. The transfer market treats those players as free agents: they can move on a zero-fee contract, while charging a transfer fee for an expired player is rejected. The receiving club still must pass wage-budget and FFP checks.
- Finance initialization is idempotent across reloads and seasons. The budget map is synchronized once per season; existing completed deals preserve the remaining budget, while a new season receives a fresh baseline. Contract/finance refresh is also triggered for newly created players and clubs.


- Board confidence first shows a dismissal warning at 15/100 or lower after at least two failed five-match windows. Actual termination is deliberately stricter: confidence must be 5/100 or lower after at least three failed windows. The dismissal is committed with the completed round, and career history records it separately from voluntary resignation.
