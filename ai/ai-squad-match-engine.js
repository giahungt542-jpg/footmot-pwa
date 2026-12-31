/* FOOTMOT squad selection and in-match substitution engine.
 * Pure, deterministic where possible; shared by league and knockout fixtures.
 */
(function (root) {
  'use strict';

  const FORMATIONS = Object.freeze({
    '4-3-3': ['LB CB CB RB', 'CM CDM CM', 'LW ST RW'],
    '4-2-3-1': ['LB CB CB RB', 'CDM CDM', 'LW CAM RW', 'ST'],
    '4-4-2': ['LB CB CB RB', 'LM CM CM RM', 'ST ST'],
    '3-5-2': ['CB CB CB', 'LWB CM CDM CM RWB', 'ST ST'],
    '3-4-3': ['CB CB CB', 'LM CM CM RM', 'LW ST RW'],
    '4-1-4-1': ['LB CB CB RB', 'CDM', 'LM CM CM RM', 'ST'],
    '4-2-4': ['LB CB CB RB', 'CDM CM', 'LW ST ST RW']
  });

  const idKey = player => player && player.id != null ? String(player.id) : '';
  const primaryPosition = player => String(player?.position || '').split('/')[0].trim().toUpperCase();

  function positionGroup(value) {
    const pos = typeof value === 'string' ? value.split('/')[0].trim().toUpperCase() : primaryPosition(value);
    if (pos === 'GK') return 'gk';
    if (/^(CB|LB|RB|LWB|RWB|RCB|LCB)$/.test(pos)) return 'def';
    if (/^(CDM|CM|CAM|LM|RM)$/.test(pos)) return 'mid';
    if (/^(ST|CF|SS|LW|RW)$/.test(pos)) return 'fwd';
    return 'mid';
  }

  function positionFit(player, role) {
    const roles = String(player?.position || '').split('/').map(value => value.trim().toUpperCase());
    const expected = String(role || '').trim().toUpperCase();
    if (roles.includes(expected)) return 1;
    if (roles.some(value => positionGroup(value) === positionGroup(expected))) return 0.72;
    return 0.22;
  }

  function selectStartingXI(players, options = {}) {
    const pool = (Array.isArray(players) ? players : [])
      .filter(player => player && player.id != null);
    const formation = Object.prototype.hasOwnProperty.call(FORMATIONS, options.formation)
      ? options.formation : '4-3-3';
    const slots = ['GK', ...FORMATIONS[formation].flatMap(row => row.split(/\s+/).filter(Boolean))];
    const preferredIds = Array.isArray(options.preferredIds) ? options.preferredIds : [];
    const used = new Set();
    const starters = [];

    slots.forEach((role, index) => {
      const preferredKey = preferredIds[index] == null ? '' : String(preferredIds[index]);
      let selected = preferredKey
        ? pool.find(player => idKey(player) === preferredKey && !used.has(idKey(player)))
        : null;
      if (!selected) {
        selected = pool
          .filter(player => !used.has(idKey(player)))
          .sort((a, b) => {
            const score = player => Number(player.ovr || 0) * positionFit(player, role);
            return score(b) - score(a) || Number(b.ovr || 0) - Number(a.ovr || 0);
          })[0] || null;
      }
      if (selected) {
        starters.push(selected);
        used.add(idKey(selected));
      }
    });

    return {
      formation,
      slots,
      starters,
      // Match-only emergency fillers are never substitute options.
      bench: pool.filter(player =>
        !used.has(idKey(player)) && !String(player.id).startsWith('gen-')
      )
    };
  }

  function sameSide(event, side) {
    const team = String(event?.team ?? '');
    return team === String(side.eventKey ?? '') ||
      team === String(side.sideKey ?? '') ||
      team === String(side.teamName ?? '');
  }

  function scoreDifference(events, side, opposingSide, minute, scoreContext = {}) {
    let own = Number(scoreContext?.[side.sideKey] || 0);
    let opponent = Number(scoreContext?.[opposingSide?.sideKey] || 0);
    (Array.isArray(events) ? events : []).forEach(event => {
      if (event?.type !== 'goal' || Number(event.minute || 0) > minute) return;
      if (sameSide(event, side)) own++;
      else if (sameSide(event, opposingSide)) opponent++;
    });
    return own - opponent;
  }

  function chooseBenchPlayer(bench, outgoing, intent) {
    if (!bench.length) return null;
    const outGroup = positionGroup(outgoing);
    const rank = player => {
      const group = positionGroup(player);
      if (intent === 'injury') return (group === outGroup ? 10 : group === 'mid' ? 4 : 2) + positionFit(player, primaryPosition(outgoing)) * 2;
      if (intent === 'attack') return ({ fwd: 8, mid: 5, def: 1, gk: -20 })[group] + positionFit(player, primaryPosition(outgoing)) + Number(player.ovr || 0) * 0.025;
      if (intent === 'defend') return ({ def: 8, mid: 5, fwd: 1, gk: -20 })[group] + positionFit(player, primaryPosition(outgoing)) + Number(player.ovr || 0) * 0.025;
      return (group === outGroup ? 7 : group === 'mid' ? 4 : 2) + positionFit(player, primaryPosition(outgoing)) + Number(player.ovr || 0) * 0.025;
    };
    return [...bench].sort((a, b) => rank(b) - rank(a) || Number(b.ovr || 0) - Number(a.ovr || 0))[0] || null;
  }

  function chooseOutgoingPlayer(active, intent) {
    const outfield = active.filter(player => positionGroup(player) !== 'gk');
    if (!outfield.length) return null;
    const defenders = outfield.filter(player => positionGroup(player) === 'def');
    const midfielders = outfield.filter(player => positionGroup(player) === 'mid');
    const forwards = outfield.filter(player => positionGroup(player) === 'fwd');
    let preferred = outfield;

    if (intent === 'attack') {
      preferred = defenders.length > 3 ? defenders : midfielders.length > 2 ? midfielders : outfield;
    } else if (intent === 'defend') {
      preferred = forwards.length > 1 ? forwards : midfielders.length > 2 ? midfielders : outfield;
    } else {
      preferred = [...midfielders, ...forwards];
      if (!preferred.length) preferred = outfield;
    }

    return [...preferred].sort((a, b) =>
      Number(a.ovr || 0) - Number(b.ovr || 0) ||
      idKey(a).localeCompare(idKey(b))
    )[0] || null;
  }

  function sortMatchEvents(events) {
    const priority = event => event?.type === 'red' || event?.type === 'injury' ? 0
      : event?.type === 'substitution' ? 1 : 2;
    return events.sort((a, b) =>
      Number(a?.minute || 0) - Number(b?.minute || 0) ||
      priority(a) - priority(b)
    );
  }

  function reconcileEventActors(events, sides) {
    const sideStates = sides.map(side => ({
      side,
      active: [...side.starters],
      players: new Map([...side.starters, ...side.bench].map(player => [idKey(player), player]))
    }));
    const output = [];

    sortMatchEvents([...events]).forEach(event => {
      const state = sideStates.find(item => sameSide(event, item.side));
      if (!state) {
        output.push(event);
        return;
      }
      const { active, players } = state;
      const remove = id => {
        const key = id == null ? '' : String(id);
        const index = active.findIndex(player => idKey(player) === key);
        if (index >= 0) active.splice(index, 1);
      };
      const add = id => {
        const player = players.get(String(id ?? ''));
        if (player && !active.some(current => idKey(current) === idKey(player))) active.push(player);
      };

      if (event.type === 'substitution') {
        remove(event.playerOffId);
        add(event.playerOnId);
        output.push(event);
        return;
      }
      if (event.type === 'red' || event.type === 'injury') {
        const dismissedOrInjured = event.playerId ?? event.scorerId;
        if (!active.some(player => idKey(player) === String(dismissedOrInjured ?? ''))) return;
        remove(dismissedOrInjured);
        output.push(event);
        return;
      }

      const actorId = event.playerId ?? event.scorerId;
      if (actorId != null && !active.some(player => idKey(player) === String(actorId))) {
        const oldPlayer = players.get(String(actorId));
        const oldGroup = positionGroup(oldPlayer);
        const replacement = [...active]
          .filter(player => positionGroup(player) !== 'gk' || oldGroup === 'gk')
          .sort((a, b) => {
            const score = player => (positionGroup(player) === oldGroup ? 10 : 0) +
              positionFit(player, primaryPosition(oldPlayer)) * 2 + Number(player.ovr || 0) * 0.01;
            return score(b) - score(a);
          })[0] || null;

        if (!replacement) {
          if (event.type === 'trait') return;
          if (event.type === 'goal') return;
          event.player = '';
          event.playerId = null;
        } else {
          event.player = replacement.name;
          if (event.playerId != null) event.playerId = replacement.id;
          if (event.scorerId != null || event.type === 'goal') {
            event.scorer = replacement.name;
            event.scorerId = replacement.id;
          }
          if (event.type === 'trait' && event.traitName && replacement.trait !== event.traitName) {
            event.traitName = null;
            event.traitDesc = null;
          }
        }
      }

      if (event.assistId != null && !active.some(player => idKey(player) === String(event.assistId))) {
        event.assistId = null;
        event.assist = null;
      }
      output.push(event);
    });

    return sortMatchEvents(output);
  }

  function runSubstitutionEngine(options = {}) {
    const events = Array.isArray(options.events) ? options.events.map(event => ({ ...event })) : [];
    const sides = [options.home, options.away].filter(Boolean).map(side => ({
      sideKey: side.sideKey,
      eventKey: side.eventKey,
      teamName: side.teamName,
      tactic: side.tactic || 'balanced',
      starters: Array.isArray(side.starters) ? [...side.starters] : [],
      bench: Array.isArray(side.bench) ? [...side.bench] : []
    }));
    const duration = Math.max(90, Number(options.duration) || 90);
    const maxSubs = Math.max(0, Number(options.maxSubstitutions ?? 5));
    const maxWindows = Math.max(0, Number(options.maxWindows ?? 3));
    const random = typeof options.random === 'function' ? options.random : Math.random;
    const substitutionEvents = [];
    const sideResults = {};
    const scoreContext = options.scoreContext && typeof options.scoreContext === 'object'
      ? options.scoreContext : {};

    sides.forEach(side => {
      const active = [...side.starters];
      const bench = [...side.bench];
      const substitutions = [];
      const windows = [];
      let used = 0;

      const openWindow = minute => {
        if (windows.some(value => Math.abs(value - minute) <= 5)) return true;
        if (windows.length >= maxWindows) return false;
        windows.push(minute);
        return true;
      };

      const addSubstitution = (minute, outgoing, incoming, reason, intent) => {
        if (!outgoing || !incoming || used >= maxSubs || !openWindow(minute)) return false;
        const outIndex = active.findIndex(player => idKey(player) === idKey(outgoing));
        const benchIndex = bench.findIndex(player => idKey(player) === idKey(incoming));
        if (outIndex < 0 || benchIndex < 0) return false;
        active.splice(outIndex, 1);
        bench.splice(benchIndex, 1);
        active.push(incoming);
        used++;
        const event = {
          minute,
          team: side.eventKey ?? side.sideKey ?? side.teamName,
          type: 'substitution',
          player: incoming.name,
          playerId: incoming.id,
          playerOn: incoming.name,
          playerOnId: incoming.id,
          playerOff: outgoing.name,
          playerOffId: outgoing.id,
          reason,
          note: incoming.name + ' vào thay ' + outgoing.name + ' · ' + reason,
          tacticalIntent: intent
        };
        substitutionEvents.push(event);
        substitutions.push(event);
        return true;
      };

      const exitEvents = events
        .filter(event => sameSide(event, side) &&
          (event.type === 'injury' || event.type === 'red') &&
          (event.type !== 'red' || !event.of))
        .sort((a, b) => Number(a.minute || 0) - Number(b.minute || 0));

      const checkpoints = duration > 90 ? [60, 70, 80, 100, 112] : [60, 70, 80];
      const timeline = [
        ...exitEvents.map(event => ({ type: 'exit', minute: Math.max(1, Number(event.minute) || 1), event })),
        ...checkpoints.filter(minute => minute < duration).map(minute => ({ type: 'tactical', minute }))
      ].sort((a, b) => a.minute - b.minute || (a.type === 'exit' ? -1 : 1));

      timeline.forEach(item => {
        if (item.type === 'exit') {
          const event = item.event;
          const outgoing = active.find(player => idKey(player) === String(event.playerId ?? event.scorerId ?? ''));
          if (!outgoing) return;
          if (event.type === 'red') {
            active.splice(active.indexOf(outgoing), 1);
            return;
          }
          const incoming = chooseBenchPlayer(bench, outgoing, 'injury');
          if (!incoming || !addSubstitution(item.minute, outgoing, incoming, 'Chấn thương', 'injury')) {
            active.splice(active.indexOf(outgoing), 1);
          }
          return;
        }

        if (!bench.length || used >= maxSubs || !active.length) return;
        const difference = scoreDifference(events, side, sides.find(other => other !== side), item.minute, scoreContext);
        let intent = null, count = 0;

        if (item.minute === 60) {
          if (difference <= -2) { intent = 'attack'; count = 2; }
          else if (difference < 0) { intent = 'attack'; count = 1; }
          else if (difference >= 2) { intent = 'defend'; count = 1; }
        } else if (item.minute === 70) {
          if (difference < 0) { intent = 'attack'; count = difference <= -2 ? 2 : 1; }
          else if (difference > 0) { intent = 'defend'; count = 1; }
          else if (['press', 'total'].includes(side.tactic)) { intent = 'fresh'; count = 1; }
        } else if (item.minute === 80) {
          if (difference < 0) { intent = 'attack'; count = 1; }
          else if (difference > 0) { intent = 'defend'; count = 1; }
          else if (duration > 90) { intent = 'fresh'; count = 1; }
        } else if (difference < 0) {
          intent = 'attack'; count = 1;
        } else if (difference > 0) {
          intent = 'defend'; count = 1;
        } else if (['press', 'total'].includes(side.tactic)) {
          intent = 'fresh'; count = 1;
        }

        if (!intent || random() > 0.92) return;
        for (let index = 0; index < count && used < maxSubs && bench.length; index++) {
          const outgoing = chooseOutgoingPlayer(active, intent);
          const incoming = outgoing ? chooseBenchPlayer(bench, outgoing, intent) : null;
          if (!outgoing || !incoming || !addSubstitution(item.minute, outgoing, incoming,
            intent === 'attack' ? 'Tăng cường tấn công' :
              intent === 'defend' ? 'Gia cố phòng ngự' : 'Làm mới đội hình', intent)) break;
        }
      });

      const minutes = {};
      side.starters.forEach(player => { minutes[idKey(player)] = duration; });
      events.forEach(event => {
        if (!sameSide(event, side) || (event.type !== 'red' && event.type !== 'injury')) return;
        const key = String(event.playerId ?? event.scorerId ?? '');
        if (Object.prototype.hasOwnProperty.call(minutes, key)) {
          minutes[key] = Math.min(minutes[key], Math.max(1, Number(event.minute) || duration));
        }
      });
      substitutions.forEach(event => {
        const offKey = String(event.playerOffId);
        const onKey = String(event.playerOnId);
        minutes[offKey] = Math.min(Number(minutes[offKey] ?? duration), Number(event.minute));
        minutes[onKey] = Math.max(1, duration - Number(event.minute));
      });
      const participants = [...side.starters, ...substitutions.map(event =>
        bench.find(player => idKey(player) === String(event.playerOnId)) ||
        side.bench.find(player => idKey(player) === String(event.playerOnId))
      ).filter(Boolean)];
      sideResults[side.sideKey] = {
        starters: side.starters,
        bench: side.bench,
        activePlayers: active,
        participants,
        substitutions,
        minutes,
        substitutionCount: used,
        substitutionWindows: windows
      };
    });

    const withSubs = sortMatchEvents([...events, ...substitutionEvents]);
    const reconciled = reconcileEventActors(withSubs, sides);
    return { events: reconciled, sides: sideResults };
  }


  const FIRST_NAMES = Object.freeze([
    'Luca','Mateo','Elias','Noah','Milan','Theo','Alex','Rafael','Nico','Adrian',
    'Jonas','Leon','Marco','Enzo','Dario','Hugo','Kai','Sandro','Felix','Iker',
    'Marek','Tomas','Ruben','Dani','Mika','Aiden','Robin','Stefan','Victor','Andre'
  ]);
  const LAST_NAMES = Object.freeze([
    'Moretti','Silva','Novak','Rossi','Muller','Costa','Petrov','Santos','Garcia','Weber',
    'Bennett','Kovac','Fischer','Romano','Keller','Nielsen','Marin','Alves','Duarte','Meyer',
    'Popov','Kramer','Soler','Lind','Varga','Sato','Hansen','Lopes','Bauer','Ibrahim'
  ]);
  const POSITION_OPTIONS = Object.freeze({
    gk: ['GK'],
    def: ['CB','CB','CB','LB','RB','LWB','RWB','CB'],
    mid: ['CM','CDM','CM','CAM','CM','CDM','LM','RM','CAM'],
    fwd: ['ST','LW','RW','ST','CF','SS','LW','RW','ST']
  });
  const LEAGUE_NATIONALITY = Object.freeze({
    'Premier League': ['Anh','🏴'],
    'La Liga': ['Tây Ban Nha','🇪🇸'],
    'Serie A': ['Ý','🇮🇹'],
    'Bundesliga': ['Đức','🇩🇪'],
    'Ligue 1': ['Pháp','🇫🇷'],
    'Eredivisie': ['Hà Lan','🇳🇱'],
    'Primeira Liga': ['Bồ Đào Nha','🇵🇹']
  });

  function stableHash(value) {
    let hash = 2166136261;
    for (const char of String(value)) {
      hash ^= char.charCodeAt(0);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function createDepthPlayers(club, existingPlayers, requestedSize) {
    if (!club || typeof club.name !== 'string' || !club.name.trim()) return [];
    const existing = Array.isArray(existingPlayers) ? existingPlayers.filter(Boolean) : [];
    const target = Math.max(18, Math.min(28,
      Math.floor(Number(requestedSize || club.size || 22) || 22)
    ));
    if (existing.length >= target) return [];

    const targets = {
      gk: 2,
      def: Math.max(6, Math.round(target * 0.29)),
      mid: Math.max(7, Math.round(target * 0.32))
    };
    targets.fwd = target - targets.gk - targets.def - targets.mid;
    const counts = { gk: 0, def: 0, mid: 0, fwd: 0 };
    const positionCounts = Object.create(null);
    existing.forEach(player => {
      const group = positionGroup(player);
      counts[group] = (counts[group] || 0) + 1;
      const pos = primaryPosition(player);
      positionCounts[pos] = (positionCounts[pos] || 0) + 1;
    });

    const slug = club.name.toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'club';
    const nationality = LEAGUE_NATIONALITY[club.domesticLeague] || ['Quốc tế','🌍'];
    const created = [];
    const existingIds = new Set(existing.map(idKey));
    let index = existing.length;
    while (existing.length + created.length < target) {
      const group = ['gk','def','mid','fwd'].sort((a, b) =>
        (targets[b] - counts[b]) - (targets[a] - counts[a])
      )[0];
      const positionOptions = POSITION_OPTIONS[group];
      const position = [...positionOptions].sort((a, b) =>
        (positionCounts[a] || 0) - (positionCounts[b] || 0) ||
        POSITION_OPTIONS[group].indexOf(a) - POSITION_OPTIONS[group].indexOf(b)
      )[0];
      const seed = stableHash(club.name + ':' + (index + 1));
      const id = 'auto-squad-' + slug + '-' + (index + 1);
      if (existingIds.has(id)) {
        index++;
        continue;
      }
      const first = FIRST_NAMES[seed % FIRST_NAMES.length];
      const last = LAST_NAMES[(seed >>> 8) % LAST_NAMES.length];
      const strength = Number(club.powerRating || 74);
      const ovr = Math.max(61, Math.min(78, Math.round(strength - 12 + ((seed >>> 16) % 10))));
      const valueNum = Math.max(1, Math.round(Math.pow(Math.max(1, ovr - 54), 1.55) / 10));
      const name = first + ' ' + last;
      created.push({
        id,
        name,
        club: club.name,
        position,
        nationality: nationality[0],
        flag: nationality[1],
        ovr,
        valueNum,
        valueLabel: valueNum + 'M',
        matches: 0,
        goals: 0,
        assists: 0,
        age: 18 + ((seed >>> 4) % 10),
        status: ovr >= 74 ? 'Trụ cột' : 'Tân binh',
        trophies: [],
        bio: 'Cầu thủ bổ sung chiều sâu đội hình, được tạo tự động từ hệ thống đội hình FOOTMOT.',
        trait: '',
        transfers: [],
        careerSeed: 0,
        rosterGenerated: true
      });
      existingIds.add(id);
      counts[group]++;
      positionCounts[position] = (positionCounts[position] || 0) + 1;
      index++;
    }
    return created;
  }

  const api = {
    FORMATIONS,
    createDepthPlayers,
    positionGroup,
    positionFit,
    selectStartingXI,
    runSubstitutionEngine,
    reconcileEventActors,
    sortMatchEvents
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FOOTMOTSquadMatchEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
