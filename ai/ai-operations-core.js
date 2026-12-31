/* FOOTMOT AI Operations Core
 * Phase 1: deterministic, read-only data audit.
 * This module never mutates the supplied FOOTMOT snapshot.
 */
(function (root) {
  'use strict';

  function asArray(value) { return Array.isArray(value) ? value : []; }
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

    const isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value);
    const cupCounterFields = ['matches', 'goals', 'assists', 'yellow', 'red'];
    function inspectCupPlayerRows(playerRows, prefix) {
      let invalidRows = 0, invalidCounters = 0, invalidRatings = 0, ratingCountMismatches = 0;
      for (const [playerId, row] of Object.entries(playerRows)) {
        if (!playerId.trim() || !isRecord(row)) {
          invalidRows++;
          continue;
        }
        if (cupCounterFields.some(field => {
          if (row[field] === undefined) return false;
          const value = numeric(row[field]);
          return value === null || !Number.isSafeInteger(value) || value < 0;
        })) invalidCounters++;
        if (Object.prototype.hasOwnProperty.call(row, 'ratings')) {
          if (!Array.isArray(row.ratings) || Array.from(row.ratings).some(rating => {
            const value = numeric(rating);
            return value === null || value < 0 || value > 10;
          })) invalidRatings++;
        }
        const matches = numeric(row.matches);
        if (Array.isArray(row.ratings) && matches !== null &&
            Number.isSafeInteger(matches) && matches >= 0 && row.ratings.length > matches) {
          ratingCountMismatches++;
        }
      }
      if (invalidRows) issues.push({ severity: 'high', code: prefix + '_ROW_INVALID', count: invalidRows });
      if (invalidCounters) issues.push({ severity: 'medium', code: prefix + '_COUNTER_INVALID', count: invalidCounters });
      if (invalidRatings) issues.push({ severity: 'medium', code: prefix + '_RATINGS_INVALID', count: invalidRatings });
      if (ratingCountMismatches) issues.push({ severity: 'high', code: prefix + '_RATING_COUNT_MISMATCH', count: ratingCountMismatches });
    }

    // Aggregate cup statistics: competition -> player ID -> contribution row.
    const cupStatsRoot = season.cupStats;
    if (cupStatsRoot != null) {
      if (!isRecord(cupStatsRoot)) {
        issues.push({ severity: 'critical', code: 'CUP_STATS_INVALID', count: 1 });
      } else {
        let invalidCompetitions = 0;
        for (const [competition, playerRows] of Object.entries(cupStatsRoot)) {
          if (!competition.trim() || !isRecord(playerRows)) {
            invalidCompetitions++;
            continue;
          }
          inspectCupPlayerRows(playerRows, 'CUP_STATS');
        }
        if (invalidCompetitions) issues.push({ severity: 'high', code: 'CUP_STATS_COMPETITION_INVALID', count: invalidCompetitions });
      }
    }

    // Reversal ledger: competition -> match ID -> player ID -> contribution row.
    // Missing ledgers remain compatible with older seasons and are not errors.
    const cupLedgerRoot = season.cupStatLedger;
    if (cupLedgerRoot != null) {
      if (!isRecord(cupLedgerRoot)) {
        issues.push({ severity: 'critical', code: 'CUP_STAT_LEDGER_INVALID', count: 1 });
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
        if (invalidCompetitions) issues.push({ severity: 'high', code: 'CUP_STAT_LEDGER_COMPETITION_INVALID', count: invalidCompetitions });
        if (invalidMatches) issues.push({ severity: 'high', code: 'CUP_STAT_LEDGER_CONTRIBUTION_INVALID', count: invalidMatches });
      }
    }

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
