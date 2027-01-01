/* FOOTMOT AI Operations Core
 * Phase 1: deterministic, read-only data audit.
 * This module never mutates the supplied FOOTMOT snapshot.
 */
(function (root) {
  'use strict';

  function asArray(value) { return Array.isArray(value) ? value : []; }
  function isRecord(value) { return !!value && typeof value === 'object' && !Array.isArray(value); }
  function numeric(value) {
    if (value === null || value === undefined || typeof value === 'boolean' || (typeof value === 'string' && !value.trim())) return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  function duplicateValues(items, keyFn) {
    const seen = new Set(), duplicates = new Set();
    for (const item of items) {
      const key = keyFn(item);
      if (key == null || key === '') continue;
      if (seen.has(String(key))) duplicates.add(String(key));
      seen.add(String(key));
    }
    return [...duplicates];
  }

  function audit(snapshot) {
    const snapshotValid = !!snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot);
    const data = snapshotValid ? snapshot : {};
    const playersValid = Array.isArray(data.players);
    const clubsValid = Array.isArray(data.clubs);
    const seasonValid = !!data.season && typeof data.season === 'object' && !Array.isArray(data.season);
    const players = asArray(data.players);
    const clubs = asArray(data.clubs);
    const season = seasonValid ? data.season : {};
    const issues = [];

    // Missing or malformed root collections must never be reported as a clean audit.
    if (!snapshotValid) issues.push({ severity: 'critical', code: 'SNAPSHOT_INVALID', count: 1 });
    if (!playersValid) issues.push({ severity: 'critical', code: 'PLAYER_COLLECTION_INVALID', count: 1 });
    else if (!players.length) issues.push({ severity: 'critical', code: 'PLAYER_COLLECTION_EMPTY', count: 1 });
    if (!clubsValid) issues.push({ severity: 'critical', code: 'CLUB_COLLECTION_INVALID', count: 1 });
    else if (!clubs.length) issues.push({ severity: 'high', code: 'CLUB_COLLECTION_EMPTY', count: 1 });
    if (!seasonValid) issues.push({ severity: 'critical', code: 'SEASON_INVALID', count: 1 });
    else {
      if (!Array.isArray(season.matchHistory)) issues.push({ severity: 'high', code: 'MATCH_HISTORY_INVALID', count: 1 });
      if (!season.standings || typeof season.standings !== 'object' || Array.isArray(season.standings)) {
        issues.push({ severity: 'high', code: 'STANDINGS_INVALID', count: 1 });
      }
    }

    const duplicatePlayerIds = duplicateValues(players, p => p && p.id);
    const duplicateClubNames = duplicateValues(clubs, c => c && typeof c.name === 'string' ? c.name.trim().toLowerCase() : null);
    if (duplicatePlayerIds.length) issues.push({ severity: 'critical', code: 'DUPLICATE_PLAYER_ID', count: duplicatePlayerIds.length, samples: duplicatePlayerIds.slice(0, 10) });
    if (duplicateClubNames.length) issues.push({ severity: 'high', code: 'DUPLICATE_CLUB_NAME', count: duplicateClubNames.length, samples: duplicateClubNames.slice(0, 10) });
    const missingClubIdentity = clubs.filter(c => !c || typeof c !== 'object' || typeof c.name !== 'string' || !c.name.trim()).length;
    if (missingClubIdentity) issues.push({ severity: 'high', code: 'CLUB_IDENTITY_MISSING', count: missingClubIdentity });

    const missingPlayerIdentity = players.filter(p => !p || typeof p !== 'object' || p.id === null || p.id === undefined || !String(p.id).trim() || typeof p.name !== 'string' || !p.name.trim()).length;
    if (missingPlayerIdentity) issues.push({ severity: 'high', code: 'PLAYER_IDENTITY_MISSING', count: missingPlayerIdentity });

    const invalidRatings = players.filter(p => {
      const n = numeric(p && p.ovr);
      return n === null || n < 1 || n > 100;
    }).length;
    if (invalidRatings) issues.push({ severity: 'medium', code: 'PLAYER_OVR_INVALID', count: invalidRatings });

    // Review, do not auto-rewrite, elite player labels when OVR and age suggest a superstar profile.
    const superstarStatusSamples = players.filter(p => {
      if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
      const ovr = numeric(p.ovr), age = numeric(p.age);
      const status = typeof p.status === 'string' ? p.status.trim() : '';
      const trait = typeof p.trait === 'string' ? p.trait.trim() : '';
      // A meaningful assigned trait is an accepted elite-profile signal, even without the superstar label.
      return ovr !== null && ovr >= 88 && age !== null && age >= 23 && age < 35 &&
        !trait && (status === '' || status === 'Trụ cột' || status === 'Đá chính');
    }).map(p => (typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'Cầu thủ không rõ') +
      ' (OVR ' + numeric(p.ovr) + ')');
    if (superstarStatusSamples.length) issues.push({
      severity: 'medium',
      code: 'PLAYER_SUPERSTAR_STATUS_REVIEW',
      count: superstarStatusSamples.length,
      samples: superstarStatusSamples.slice(0, 10)
    });

    // OVR 88 is a consistency-review threshold, not a mandatory status rule.
    // Preserve existing labels because reputation, age and career context may matter.
    const superstarOvrSamples = players.filter(p => {
      if (!p || typeof p !== 'object' || Array.isArray(p)) return false;
      const ovr = numeric(p.ovr);
      return typeof p.status === 'string' && p.status.trim() === 'Siêu sao' &&
        ovr !== null && ovr < 88;
    }).map(p => (typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'Cầu thủ không rõ') +
      ' (OVR ' + numeric(p.ovr) + ')');
    if (superstarOvrSamples.length) issues.push({
      severity: 'medium',
      code: 'PLAYER_SUPERSTAR_OVR_REVIEW',
      count: superstarOvrSamples.length,
      samples: superstarOvrSamples.slice(0, 10)
    });

    const negativeStats = players.filter(p =>
      ['matches', 'goals', 'assists'].some(k => p && p[k] != null && (numeric(p[k]) === null || numeric(p[k]) < 0))
    ).length;
    if (negativeStats) issues.push({ severity: 'medium', code: 'PLAYER_STATS_INVALID', count: negativeStats });

    const matchHistory = asArray(season.matchHistory);
    const invalidMatchRecords = matchHistory.filter(m => !m || typeof m !== 'object' || Array.isArray(m)).length;
    if (invalidMatchRecords) issues.push({ severity: 'high', code: 'MATCH_RECORD_INVALID', count: invalidMatchRecords });
    const missingMatchIdentity = matchHistory.filter(m => {
      if (!m || typeof m !== 'object' || Array.isArray(m)) return false;
      const id = m.id !== null && m.id !== undefined ? m.id : m.matchId;
      return id === null || id === undefined || !String(id).trim();
    }).length;
    if (missingMatchIdentity) issues.push({ severity: 'high', code: 'MATCH_ID_MISSING', count: missingMatchIdentity });
    const matchIds = duplicateValues(matchHistory, m => {
      if (!m || typeof m !== 'object' || Array.isArray(m)) return null;
      const id = m.id !== null && m.id !== undefined ? m.id : m.matchId;
      return id === null || id === undefined || !String(id).trim() ? null : String(id).trim();
    });
    if (matchIds.length) issues.push({ severity: 'critical', code: 'DUPLICATE_MATCH_ID', count: matchIds.length, samples: matchIds.slice(0, 10) });


    // Compare saved assist totals with the complete event evidence available in
    // league and ghost history. Only report rows whose recorded appearances are
    // fully represented by rating samples in both sources; otherwise coverage
    // is incomplete and a difference could be a false positive.
    if (Array.isArray(season.matchHistory) && matchIds.length === 0 &&
        (season.ghostHistory === undefined || season.ghostHistory === null || Array.isArray(season.ghostHistory)) &&
        isRecord(season.playerSeasonStats)) {
      const playerRows = new Map();
      const ambiguousPlayerIds = new Set();
      for (const player of players) {
        if (!player || typeof player !== 'object' || Array.isArray(player)) continue;
        const id = player.id;
        if (!((typeof id === 'string' && id.trim()) ||
              (typeof id === 'number' && Number.isSafeInteger(id)))) continue;
        if (typeof id === 'string' && id.trim().startsWith('gen-')) continue;
        const key = String(id);
        if (playerRows.has(key)) ambiguousPlayerIds.add(key);
        else playerRows.set(key, player);
      }

      const evidence = new Map();
      const readHistory = [...season.matchHistory, ...asArray(season.ghostHistory)];
      for (const match of readHistory) {
        if (!isRecord(match) || !isRecord(match.ratings) || !Array.isArray(match.events)) continue;
        for (const id of Object.keys(match.ratings)) {
          if (!id.trim() || id.startsWith('gen-') || ambiguousPlayerIds.has(id)) continue;
          const row = evidence.get(id) || { appearances: 0, assists: 0 };
          row.appearances++;
          evidence.set(id, row);
        }
        for (const event of match.events) {
          if (!isRecord(event) || event.type !== 'goal') continue;
          const rawId = event.assistId;
          const key = typeof rawId === 'number' && Number.isSafeInteger(rawId)
            ? String(rawId)
            : (typeof rawId === 'string' && rawId.trim() ? rawId : null);
          if (key === null || key.startsWith('gen-') || ambiguousPlayerIds.has(key)) continue;
          const row = evidence.get(key) || { appearances: 0, assists: 0 };
          row.assists++;
          evidence.set(key, row);
        }
      }

      const mismatchSamples = [];
      let mismatchCount = 0;
      for (const [id, row] of evidence) {
        if (ambiguousPlayerIds.has(id)) continue;
        const saved = Object.prototype.hasOwnProperty.call(season.playerSeasonStats, id)
          ? season.playerSeasonStats[id] : null;
        if (!isRecord(saved)) continue;
        const matches = numeric(saved.matches);
        const assists = numeric(saved.assists);
        // Skip non-integer, invalid, or partially covered player-season rows.
        if (matches === null || !Number.isSafeInteger(matches) || matches < 0 ||
            assists === null || !Number.isSafeInteger(assists) || assists < 0 ||
            row.appearances !== matches) continue;
        if (row.assists === assists) continue;
        mismatchCount++;
        if (mismatchSamples.length < 10) {
          const player = playerRows.get(id);
          mismatchSamples.push({
            playerId: id,
            playerName: typeof player?.name === 'string' && player.name.trim() ? player.name.trim() : id,
            appearances: row.appearances,
            savedAssists: assists,
            historyAssists: row.assists,
            delta: row.assists - assists
          });
        }
      }
      if (mismatchCount) issues.push({
        severity: 'medium',
        code: 'PLAYER_ASSIST_HISTORY_MISMATCH',
        count: mismatchCount,
        samples: mismatchSamples,
        sources: ['season.matchHistory', 'season.ghostHistory', 'season.playerSeasonStats']
      });
    }

    // The per-player season ledger is a separate source from career totals.
    // Validate it when present, but keep older seasons without the field compatible.
    const playerStatsRoot = season.playerSeasonStats;
    if (playerStatsRoot != null) {
      if (typeof playerStatsRoot !== 'object' || Array.isArray(playerStatsRoot)) {
        issues.push({ severity: 'critical', code: 'PLAYER_SEASON_STATS_INVALID', count: 1 });
      } else {
        const rows = Object.entries(playerStatsRoot);
        const invalidRows = rows.filter(([playerId, row]) => !playerId.trim() || !row || typeof row !== 'object' || Array.isArray(row)).length;
        if (invalidRows) issues.push({ severity: 'high', code: 'PLAYER_SEASON_STATS_ROW_INVALID', count: invalidRows });

        const counterFields = ['matches', 'minutes', 'goals', 'assists', 'injured', 'suspended', 'yellowCards', 'redCards'];
        let invalidCounters = 0;
        let invalidRatings = 0;
        let ratingCountMismatches = 0;
        for (const [, row] of rows) {
          if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
          if (counterFields.some(field => {
            if (row[field] === undefined || row[field] === null) return false;
            const value = row[field];
            return typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0;
          })) invalidCounters++;

          if (row.ratings !== undefined && row.ratings !== null) {
            if (!Array.isArray(row.ratings) || Array.from(row.ratings).some(rating => {
              return typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0 || rating > 10;
            })) invalidRatings++;
          }

          const matches = numeric(row.matches);
          if (Array.isArray(row.ratings) && matches !== null &&
              Number.isSafeInteger(matches) && matches >= 0 && row.ratings.length > matches) {
            ratingCountMismatches++;
          }
        }
        if (invalidCounters) issues.push({ severity: 'medium', code: 'PLAYER_SEASON_COUNTER_INVALID', count: invalidCounters });
        if (invalidRatings) issues.push({ severity: 'medium', code: 'PLAYER_SEASON_RATINGS_INVALID', count: invalidRatings });
        if (ratingCountMismatches) issues.push({ severity: 'high', code: 'PLAYER_SEASON_RATING_COUNT_MISMATCH', count: ratingCountMismatches });
      }
    }

    const cupCounterFields = ['matches', 'goals', 'assists', 'yellow', 'red'];
    const cupIssueTotals = new Map();
    const addCupIssue = (severity, code, count) => {
      if (!count) return;
      const current = cupIssueTotals.get(code);
      cupIssueTotals.set(code, { severity, code, count: (current?.count || 0) + count });
    };
    function inspectCupPlayerRows(playerRows, prefix) {
      let invalidRows = 0, invalidCounters = 0, invalidRatings = 0, ratingCountMismatches = 0;
      for (const [playerId, row] of Object.entries(playerRows)) {
        if (!playerId.trim() || !isRecord(row)) {
          invalidRows++;
          continue;
        }
        if (cupCounterFields.some(field => {
          if (row[field] === undefined) return false;
          const value = row[field];
          return typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0;
        })) invalidCounters++;
        if (Object.prototype.hasOwnProperty.call(row, 'ratings')) {
          if (!Array.isArray(row.ratings) || Array.from(row.ratings).some(rating =>
            typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0 || rating > 10
          )) invalidRatings++;
        }
        const matches = row.matches;
        if (Array.isArray(row.ratings) && typeof matches === 'number' &&
            Number.isSafeInteger(matches) && matches >= 0 && row.ratings.length > matches) {
          ratingCountMismatches++;
        }
      }
      addCupIssue('high', prefix + '_ROW_INVALID', invalidRows);
      addCupIssue('medium', prefix + '_COUNTER_INVALID', invalidCounters);
      addCupIssue('medium', prefix + '_RATINGS_INVALID', invalidRatings);
      addCupIssue('high', prefix + '_RATING_COUNT_MISMATCH', ratingCountMismatches);
    }

    // Aggregate cup statistics: competition -> player ID -> contribution row.
    const cupStatsRoot = season.cupStats;
    if (cupStatsRoot != null) {
      if (!isRecord(cupStatsRoot)) {
        addCupIssue('critical', 'CUP_STATS_INVALID', 1);
      } else {
        let invalidCompetitions = 0;
        for (const [competition, playerRows] of Object.entries(cupStatsRoot)) {
          if (!competition.trim() || !isRecord(playerRows)) {
            invalidCompetitions++;
            continue;
          }
          inspectCupPlayerRows(playerRows, 'CUP_STATS');
        }
        addCupIssue('high', 'CUP_STATS_COMPETITION_INVALID', invalidCompetitions);
      }
    }

    // Reversal ledger: competition -> match ID -> player ID -> contribution row.
    // Missing ledgers remain compatible with older seasons and are not errors.
    const cupLedgerRoot = season.cupStatLedger;
    if (cupLedgerRoot != null) {
      if (!isRecord(cupLedgerRoot)) {
        addCupIssue('critical', 'CUP_STAT_LEDGER_INVALID', 1);
      } else {
        let invalidCompetitions = 0, invalidMatches = 0;
        for (const [competition, matchRows] of Object.entries(cupLedgerRoot)) {
          if (!competition.trim() || !isRecord(matchRows)) {
            invalidCompetitions++;
            continue;
          }
          for (const [matchId, contribution] of Object.entries(matchRows)) {
            if (!matchId.trim() || !isRecord(contribution)) {
              invalidMatches++;
              continue;
            }
            inspectCupPlayerRows(contribution, 'CUP_STAT_LEDGER');
          }
        }
        addCupIssue('high', 'CUP_STAT_LEDGER_COMPETITION_INVALID', invalidCompetitions);
        addCupIssue('high', 'CUP_STAT_LEDGER_CONTRIBUTION_INVALID', invalidMatches);
      }
    }
    // When both sources exist, reconcile the per-match reversal ledger with
    // the aggregate cup totals. Legacy seasons without a ledger remain valid.
    if (isRecord(cupLedgerRoot) && isRecord(cupStatsRoot)) {
      let aggregateMismatches = 0;
      for (const [competition, matchRows] of Object.entries(cupLedgerRoot)) {
        if (!isRecord(matchRows) || !Object.keys(matchRows).length) continue;
        const aggregate = new Map();
        let canReconcile = true;
        for (const contribution of Object.values(matchRows)) {
          if (!isRecord(contribution)) { canReconcile = false; break; }
          for (const [playerId, delta] of Object.entries(contribution)) {
            if (!isRecord(delta)) { canReconcile = false; break; }
            const current = aggregate.get(playerId) || {
              matches: 0, goals: 0, assists: 0, yellow: 0, red: 0, ratings: []
            };
            for (const field of cupCounterFields) {
              const value = delta[field] === undefined ? 0 : delta[field];
              if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 ||
                  !Number.isSafeInteger(current[field] + value)) {
                canReconcile = false;
                break;
              }
              current[field] += value;
            }
            if (!canReconcile) break;
            if (delta.ratings !== undefined) {
              if (!Array.isArray(delta.ratings) || delta.ratings.some(rating =>
                typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0 || rating > 10
              )) {
                canReconcile = false;
                break;
              }
              current.ratings.push(...delta.ratings);
            }
            aggregate.set(playerId, current);
          }
          if (!canReconcile) break;
        }
        if (!canReconcile) continue;
        const stored = cupStatsRoot[competition];
        if (!isRecord(stored)) {
          aggregateMismatches += Math.max(1, aggregate.size);
          continue;
        }
        const playerIds = new Set([...aggregate.keys(), ...Object.keys(stored)]);
        for (const playerId of playerIds) {
          const expected = aggregate.get(playerId) || {
            matches: 0, goals: 0, assists: 0, yellow: 0, red: 0, ratings: []
          };
          const actual = stored[playerId];
          if (!isRecord(actual)) { aggregateMismatches++; continue; }
          const countersMatch = cupCounterFields.every(field =>
            (actual[field] === undefined ? 0 : actual[field]) === expected[field]
          );
          const actualRatings = Array.isArray(actual.ratings) ? [...actual.ratings].sort((a,b)=>a-b) : [];
          const expectedRatings = [...expected.ratings].sort((a,b)=>a-b);
          const ratingsMatch = actualRatings.length === expectedRatings.length &&
            actualRatings.every((rating,index)=>rating===expectedRatings[index]);
          if (!countersMatch || !ratingsMatch) aggregateMismatches++;
        }
      }
      addCupIssue('high', 'CUP_STAT_LEDGER_AGGREGATE_MISMATCH', aggregateMismatches);
    }

    cupIssueTotals.forEach(issue => issues.push(issue));


    const standings = season.standings && typeof season.standings === 'object' ? season.standings : {};
    const report = {
      generatedAt: new Date().toISOString(),
      mode: 'read-only',
      summary: {
        players: players.length,
        clubs: clubs.length,
        matchHistory: matchHistory.length,
        competitionsWithStandings: Object.keys(standings).length,
        seasonId: season.seasonId || null,
        issueCount: issues.reduce((n, issue) => n + issue.count, 0),
        status: issues.some(x => x.severity === 'critical' || x.severity === 'high') ? 'review-required' : issues.length ? 'warning' : 'clean'
      },
      issues
    };
    return report;
  }

  const api = Object.freeze({ audit });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FOOTMOTOperationsCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
