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
    ['standings', 'playerSeasonStats', 'cupStats', 'cupStatLedger'].forEach(field => {
      if (Object.prototype.hasOwnProperty.call(season, field)) {
        archive[field] = cloneValue(season[field]);
      }
    });

    return archive;
  }

  const api = Object.freeze({ createArchiveSnapshot });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FOOTMOTSeasonHistory = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
