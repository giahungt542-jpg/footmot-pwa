# FOOTMOT Manager Career — consolidated specification

This document is the acceptance baseline for Manager Career. Preserve all existing FOOTMOT functionality and the current match-viewing experience. Extend the existing match engine; do not create a second Career-only engine.

## 1. Match control
- The manager may directly control every fixture played by their club: home and away, domestic league, cup, Champions League/play-offs, Global Club WC, and any other enabled competition.
- Before a fixture, offer the existing live match-viewing flow or Quick Simulation. Both resolve through the same match engine/rules and produce the same class of match result, statistics, player events and table updates.
- Do not rebuild or remove the current match screen. Quick Simulation is an additional route that skips presentation, not a separate result generator.
- Keep the pre-match starting XI and bench selection.

## 2. Tactics
Initial formations: 4-3-3, 4-4-2, 4-2-3-1 and 3-5-2.
Independent controls: mentality (attacking/balanced/defensive), pressing (high/medium/low), attack focus (wide/central), counterattack (on/off).
- Choices must affect match-engine behaviour and carry contextual trade-offs. Effects depend on player attributes, traits, stamina, formation and opponent tactics.
- High pressing increases pressure/ball recovery but costs stamina and leaves space; low block preserves shape/stamina but reduces high turnovers; attacking mentality increases chance creation and counter exposure; defensive mentality reduces space and chance creation; wide/central focus depends on suitable players and opponent shape; counterattacking trades some possession/control for transition threat.
- Preserve base player OVR. Calculate a separate effective OVR for the selected position. Natural position has no penalty; suitable secondary position has a smaller penalty; unfamiliar position has a larger penalty. Avoid a single flat penalty.
- In-match changes: substitutions, formation, mentality, pressing, attack focus and counterattack.
- Maximum five players substituted per match. Count distinct players entering the pitch, not the number of UI edits; prevent a sixth substitution through every interaction path. Preserve any competition-specific rules already modelled if they are stricter.

## 3. Transfers and contracts
- Transfer windows: summer and January only. No completed permanent transfers outside these windows.
- Valuation and wage expectations use OVR, age, traits, remaining contract and role/position context. Youth potential and suitable high-quality traits can increase value; short remaining contract should reduce leverage/value.
- Buying: enquiry -> selling club accepts/rejects/counters -> negotiate wage and squad role -> player accepts/rejects -> final finance/FFP/roster validation -> complete and persist.
- A fee agreement does not force the player to join.
- Selling: list player -> receive real AI club offers -> accept/reject -> player negotiates/decides -> final validation -> update squad, budget, wages and contract.
- No player leaves merely because of an automatic random transfer; require a valid offer and completed process.
- Squad size must remain 18–30 players with at least two goalkeepers. Validate outgoing and incoming deals against the final roster; never allow a deal to strand the club below these limits.
- Retain the established simplified FFP model: wages + annualised transfer fees + agent fees, controlled around 70% of club revenue. Block deals that cannot be funded or breach the configured FFP limit; do not create invalid debt.
- Retain the existing season transfer-deal cap if already configured; do not silently change it.

### Contract renewals
- Add renewal negotiation before expiry: proposed term, wage and squad role; player may accept, reject or counter.
- Track expiry and renewal status. Avoid instant free departures caused by missing contract checks.
- AI clubs may approach eligible players only through a valid offer/contract process. Renewal and transfer negotiations must not overwrite each other.

## 4. Scouting, watchlist and youth
Scouting is distinct from Watchlist and Youth Academy.
- Recruit/manage multiple scouts with salary cost, ability, region/league expertise and position/age evaluation strengths. Club finances and reputation constrain scout quality and number.
- Assign scouts to regions/countries/leagues and filters (age, position, prospect/first-team/young prospect). Jobs take simulated time; no instant complete global knowledge.
- Reports include player, age, position, club, estimated OVR/potential, observed traits, strengths/weaknesses, tactical fit, estimated fee/wage and confidence/uncertainty. Better scouts and longer observation improve confidence.
- Discover young prospects at smaller/less visible clubs; not every high-potential player is automatically visible.
- Flow: assignment -> candidate report -> deeper observation -> Watchlist -> updated report -> enquiry/negotiation.
- Watchlist tracks already-known targets; it does not replace discovery.
- AI clubs also scout and compete for prospects according to finances, squad needs and reputation. Clubs with squad OVR above 80, especially above 84, have a meaningful but non-guaranteed advantage attracting high-performing prospects from smaller clubs.
- Youth Academy is a separate future system for developing the user's own academy players; do not conflate it with external scouting.

## 5. Fitness, availability and matchday squad
- Connect existing fatigue, injuries, suspensions and card bans to fixture load, pressing and availability. Preserve existing systems and avoid duplicate state.
- Validate starting XI and bench against formation, eligible players and goalkeeper coverage. Warn clearly and prevent impossible line-ups, but do not silently alter the user's tactical choices.
- Substitution AI (when AI manages a side) should consider score, fatigue, role and tactical need; avoid excessive GK/CB/CM/CDM substitutions while not forbidding necessary changes. Losing teams lean more attacking; winning teams more defensive; high-running wide roles can rotate. Protect key holding midfielders from indiscriminate removal.

## 6. Save and career history
- Autosave after completed matches and completed transfers/renewals/loans. Never mark an in-progress negotiation as a completed transaction.
- Export/import save with schema/version metadata and validation. Preserve club, players, line-up, tactics, finance, contracts, fixtures, results, table and season progress.
- Keep a recoverable backup before import. Invalid/incompatible files must not overwrite the current save. Support safe cross-device use (phone and desktop).
- Record manager career history, seasons, clubs, trophies, league finishes and manager record; retain player and competition statistics. Transfer history can remain in the existing transaction ledger and must not restore a removed transfer-history screen without an explicit product decision.

## 7. Competition and career continuity
- Preserve full domestic seasons and all enabled competitions.
- Global Club WC runs every season with 20 real clubs only; do not add fictional filler clubs.
- Champions League includes the agreed play-off path; the user club competes on the same qualification and match rules as AI clubs and is not auto-qualified.
- Prevent overlapping/missing fixtures and duplicate season/player records.
- Player OVR may rise/fall after each season using the existing development system; use those changes to refresh market valuations. Trait distribution/effects must remain position-appropriate. For players OVR 86+, target roughly 40–55% with a fitting trait, not random trait assignment.
- Manager may change clubs only after receiving and accepting a real club offer. After dismissal, smaller clubs may offer jobs; no arbitrary free club selection.
- Board objectives, budget and job security influence dismissal. AI World simulates clubs, players, competitions, transfers, managers, news and global events consistently with stored results.
- AI may analyse and propose changes but must not silently alter important user-controlled data.

## 8. Delivery phases and acceptance gates
### Phase 1 — foundation
Club selection, career creation, one full domestic season, all user-club fixtures controllable, existing live view + quick simulation, tactics and five substitutions, transfer buying/selling, windows, budgets/FFP, roster validation, renewals foundation, autosave/export/import, matchday XI/bench.
Acceptance: complete season; correct table/results; tactics materially affect the same match engine; transfers follow every negotiation step; save round-trip and invalid import tests pass; regression suite confirms old features remain intact.

### Phase 2 — multi-season world
Multiple seasons, OVR/trait development, Champions League/play-offs, annual 20-real-club Global Club WC, fixture integrity, evolving clubs/players, scout assignments/reports and prospect development/market competition.
Acceptance: seasons roll over correctly; OVR changes are plausible; competitions run to the final; AI and user compete under equivalent rules; no duplicate/lost data over multiple seasons.

### Phase 3 — complete football world
Board objectives, budgets, manager ratings/dismissals, job offers and career moves, full AI World and global news/events, expanded AI scouting.
Acceptance: AI World persists over seasons; manager career moves only through offers; news/events match actual game state; regression and long-run simulation tests pass.

## 9. Preservation and engineering rules
- Do not delete or rewrite the existing match-viewing system.
- Do not alter player, trait or club source data except through deliberate, validated game events.
- Do not create a separate Career match engine.
- Live view and quick simulation use the same engine and deterministic inputs/state.
- No autonomous AI mutation of important user data.
- Each phase must pass unit, integration, long-run and regression tests before the next phase begins. UI completion alone is not acceptance.
- Prioritise data integrity, stable mobile/desktop behaviour and backwards-compatible saves over speed.
