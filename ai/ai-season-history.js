/* FOOTMOT Season History
 * Pure snapshot builder for completed-season archives.
 * The function only reads the supplied season and roster; it never mutates them.
 */
(function (root) {
  'use strict';

  function isRecord(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function cloneValue(value) {
    if (value === undefined) return undefined;
    if (typeof structuredClone === 'function') return structuredClone(value);
    return JSON.parse(JSON.stringify(value));
  }

  function optionalNumber(value) {
    if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
  }

  function playerSnapshot(player) {
    return {
      id: cloneValue(player.id),
      name: typeof player.name === 'string' ? player.name : '',
      clubAtSeasonEnd: typeof player.club === 'string' ? player.club : null,
      nationality: typeof player.nationality === 'string' ? player.nationality : null,
      position: typeof player.position === 'string' ? player.position : null,
      age: optionalNumber(player.age),
      ovr: optionalNumber(player.ovr)
    };
  }

  function createArchiveSnapshot(input) {
    const options = isRecord(input) ? input : {};
    const season = isRecord(options.season) ? options.season : {};
    const players = Array.isArray(options.players) ? options.players : [];

    const archive = {
      snapshotVersion: 1,
      seasonId: season.seasonId ?? null,
      leagues: {},
      brackets: cloneValue(isRecord(season.brackets) ? season.brackets : {}),
      matchHistory: cloneValue(Array.isArray(season.matchHistory) ? season.matchHistory : []),
      ghostHistory: cloneValue(Array.isArray(season.ghostHistory) ? season.ghostHistory : []),
      playerSnapshots: players
        .filter(player => isRecord(player) &&
          ((typeof player.id === 'string' && player.id.trim() !== '') ||
            (typeof player.id === 'number' && Number.isFinite(player.id))))
        .map(playerSnapshot)
    };

    // These domains are optional on legacy saves. Preserve them when present,
    // including explicit null, rather than fabricating empty historical data.
    ['standings', 'playerSeasonStats', 'cupStats', 'cupStatLedger', 'managerCareerStats'].forEach(field => {
      if (Object.prototype.hasOwnProperty.call(season, field)) {
        archive[field] = cloneValue(season[field]);
      }
    });

    return archive;
  }

  // Match the application's player-ID contract: numeric IDs are stringified,
  // but non-empty string IDs are preserved byte-for-byte. Trimming a saved ID
  // here would make career history disagree with the live season ledger.
  function normalizePlayerId(value) {
    if (typeof value === 'string') return value.trim() ? value : null;
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    return null;
  }

  function getPlayerStatRow(root, playerKey) {
    if (!isRecord(root) || !Object.prototype.hasOwnProperty.call(root, playerKey)) return null;
    const row = root[playerKey];
    return isRecord(row) ? cloneValue(row) : null;
  }

  function summarizeCupStats(root, playerKey) {
    if (!isRecord(root)) return null;
    const totals = { matches: 0, goals: 0, assists: 0, yellow: 0, red: 0, ratings: [] };
    const competitions = [];
    let invalid = false;

    for (const [competition, playerRows] of Object.entries(root)) {
      if (!competition.trim() || !isRecord(playerRows)) {
        invalid = true;
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(playerRows, playerKey)) continue;
      const row = playerRows[playerKey];
      if (!isRecord(row)) {
        invalid = true;
        continue;
      }
      competitions.push(competition);
      for (const field of ['matches', 'goals', 'assists', 'yellow', 'red']) {
        const value = row[field] === undefined ? 0 : row[field];
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 ||
            !Number.isSafeInteger(totals[field] + value)) {
          invalid = true;
          continue;
        }
        totals[field] += value;
      }
      if (row.ratings !== undefined) {
        if (!Array.isArray(row.ratings) || Array.from(row.ratings).some(rating =>
          typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0 || rating > 10
        )) {
          invalid = true;
        } else {
          totals.ratings.push(...row.ratings);
        }
      }
    }

    if (invalid) {
      return { available: false, invalid: true, competitions };
    }
    if (!competitions.length) return { available: false, invalid: false, competitions: [] };
    return { available: true, invalid: false, competitions, ...totals };
  }

  function buildPlayerTimeline(input) {
    const options = isRecord(input) ? input : {};
    const season = isRecord(options.season) ? options.season : {};
    const playerKey = normalizePlayerId(options.playerId);
    if (playerKey === null) {
      return { rows: [], archiveCount: 0, unavailableArchiveCount: 0 };
    }

    const archives = Array.isArray(season.history) ? season.history : [];
    const labelCounts = new Map();
    archives.forEach(archive => {
      const label = String(archive?.seasonId ?? archive?.id ?? '').trim();
      if (label) labelCounts.set(label, (labelCounts.get(label) || 0) + 1);
    });
    const labelOccurrences = new Map();
    const rows = [];
    let unavailableArchiveCount = 0;

    archives.forEach((archive, index) => {
      if (!isRecord(archive)) {
        unavailableArchiveCount++;
        return;
      }
      const label = String(archive.seasonId ?? archive.id ?? '').trim() || 'Mùa không xác định';
      const occurrence = (labelOccurrences.get(label) || 0) + 1;
      labelOccurrences.set(label, occurrence);
      const occurrenceCount = labelCounts.get(label) || 1;
      const snapshots = Array.isArray(archive.playerSnapshots) ? archive.playerSnapshots : [];
      const matches = snapshots.filter(row => isRecord(row) && normalizePlayerId(row.id) === playerKey);
      const player = matches.length === 1 ? cloneValue(matches[0]) : null;
      const ambiguousSnapshot = matches.length > 1;
      if (ambiguousSnapshot) {
        unavailableArchiveCount++;
        return;
      }
      const stats = getPlayerStatRow(archive.playerSeasonStats, playerKey);
      if (!player && !stats) {
        if (!isRecord(archive.playerSeasonStats) && !Array.isArray(archive.playerSnapshots)) {
          unavailableArchiveCount++;
        }
        return;
      }
      rows.push({
        isCurrent: false,
        archiveIndex: index + 1,
        seasonId: label,
        displayLabel: occurrenceCount > 1 ? label + ' · Bản lưu ' + occurrence + '/' + occurrenceCount : label,
        duplicateSeasonLabel: occurrenceCount > 1,
        clubAtSeasonEnd: player?.clubAtSeasonEnd || null,
        playerSnapshot: player,
        stats,
        cupStats: summarizeCupStats(archive.cupStats, playerKey),
        ambiguousSnapshot
      });
    });

    const currentStats = getPlayerStatRow(season.playerSeasonStats, playerKey);
    rows.push({
      isCurrent: true,
      archiveIndex: null,
      seasonId: String(season.seasonId ?? '').trim() || 'Mùa hiện tại',
      displayLabel: (String(season.seasonId ?? '').trim() || 'Mùa hiện tại') + ' · Đang diễn ra',
      duplicateSeasonLabel: false,
      clubAtSeasonEnd: null,
      playerSnapshot: null,
      stats: currentStats,
      cupStats: summarizeCupStats(season.cupStats, playerKey),
      ambiguousSnapshot: false
    });

    return {
      rows,
      archiveCount: archives.length,
      unavailableArchiveCount
    };
  }

  const api = Object.freeze({ createArchiveSnapshot, buildPlayerTimeline });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FOOTMOTSeasonHistory = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
