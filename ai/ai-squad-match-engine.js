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

  function isWideRole(player) {
    return ['LW', 'RW', 'LM', 'RM', 'LB', 'RB', 'LWB', 'RWB'].includes(primaryPosition(player));
  }

  function roleRunningLoad(player, tactic = 'balanced') {
    const role = primaryPosition(player);
    const base = ({
      GK: 0.18,
      CB: 0.78, LCB: 0.78, RCB: 0.78,
      CDM: 0.98, CM: 1.05, CAM: 1.08,
      ST: 1.15, CF: 1.12, SS: 1.12,
      LW: 1.22, RW: 1.22, LM: 1.18, RM: 1.18,
      LB: 1.17, RB: 1.17, LWB: 1.24, RWB: 1.24
    })[role] || 1;
    const intensity = tactic === 'total' ? 1.16
      : tactic === 'press' ? 1.12
        : tactic === 'possession' ? 1.04 : 1;
    const stamina = Number(player?.stamina ?? player?.fitness ?? player?.condition ?? player?.energy);
    const fatigueFactor = Number.isFinite(stamina) && stamina >= 0 && stamina <= 100
      ? 0.82 + ((100 - stamina) / 100) * 0.36
      : 1;
    return base * intensity * fatigueFactor;
  }

  function isDevelopmentProspect(player, outgoing) {
    if (!player || !outgoing) return false;
    const age = Number(player.age);
    const ovr = Number(player.ovr);
    const potential = Number(player.potential);
    return Number.isFinite(age) && age >= 16 && age <= 21 &&
      Number.isFinite(ovr) && Number.isFinite(potential) &&
      potential >= ovr + 4 &&
      Math.abs(Number(outgoing.ovr || 0) - ovr) <= 6 &&
      positionFit(player, primaryPosition(outgoing)) >= 0.72;
  }

  function chooseBenchPlayer(bench, outgoing, intent, context = {}) {
    if (!Array.isArray(bench) || !bench.length || !outgoing) return null;
    const outGroup = positionGroup(outgoing);
    const outRole = primaryPosition(outgoing);
    const tactic = context.tactic || 'balanced';
    const highIntensity = ['press', 'total'].includes(tactic);
    const minute = Number(context.minute) || 0;
    const rank = player => {
      const group = positionGroup(player);
      const role = primaryPosition(player);
      const fit = positionFit(player, outRole);
      const quality = Number(player.ovr || 0) * 0.035;
      if (intent === 'injury') {
        return (group === outGroup ? 10 : group === 'mid' ? 4 : 2) + fit * 2 + quality;
      }
      if (intent === 'attack') {
        const attackingFit = ({
          ST: 4.4, CF: 4.2, SS: 4.0, LW: 4.1, RW: 4.1,
          CAM: 3.6, LM: 3.1, RM: 3.1, CM: 2.25, CDM: 1.55,
          LB: 0.65, RB: 0.65, LWB: 0.75, RWB: 0.75,
          CB: 0.3, LCB: 0.3, RCB: 0.3, GK: -100
        })[role] ?? 0;
        return attackingFit + fit * 3 + quality;
      }
      if (intent === 'defend') {
        const defensiveFit = ({
          CB: 4.35, LCB: 4.25, RCB: 4.25,
          LB: 4.0, RB: 4.0, LWB: 3.75, RWB: 3.75,
          CDM: 3.85, CM: 2.65, CAM: 1.65, LM: 1.35, RM: 1.35,
          ST: 0.45, CF: 0.45, SS: 0.45, LW: 0.55, RW: 0.55, GK: -100
        })[role] ?? 0;
        return defensiveFit + fit * 2.5 + quality;
      }

      let score = fit * 4 + (group === outGroup ? 1.1 : 0) + quality;
      if (highIntensity && isWideRole(player)) score += 0.65;
      if (minute >= 65 && highIntensity && isDevelopmentProspect(player, outgoing)) {
        score += 2.2 + Math.min(0.5, (Number(player.potential) - Number(player.ovr)) * 0.05);
      }
      return score;
    };
    return [...bench]
      .filter(player => player && player.id != null &&
        idKey(player) !== idKey(outgoing) &&
        (positionGroup(player) === 'gk') === (outGroup === 'gk'))
      .sort((a, b) => rank(b) - rank(a) ||
        Number(b.ovr || 0) - Number(a.ovr || 0) ||
        idKey(a).localeCompare(idKey(b)))[0] || null;
  }

  function chooseOutgoingPlayer(active, intent, context = {}) {
    const players = (Array.isArray(active) ? active : []).filter(Boolean);
    const outfield = players.filter(player => positionGroup(player) !== 'gk');
    if (!outfield.length && !players.some(player => positionGroup(player) === 'gk')) return null;
    const defenders = outfield.filter(player => positionGroup(player) === 'def');
    const midfielders = outfield.filter(player => positionGroup(player) === 'mid');
    const forwards = outfield.filter(player => positionGroup(player) === 'fwd');
    const wideDefenders = outfield.filter(player =>
      ['LB', 'RB', 'LWB', 'RWB'].includes(primaryPosition(player)));
    const centreBacks = defenders.filter(player =>
      ['CB', 'LCB', 'RCB'].includes(primaryPosition(player)));
    const defensiveMids = midfielders.filter(player => primaryPosition(player) === 'CDM');
    const centralMids = midfielders.filter(player => ['CM', 'CAM'].includes(primaryPosition(player)));
    const centralMcs = midfielders.filter(player => primaryPosition(player) === 'CM');
    const soleHoldingMidfielder = defensiveMids.length === 1;
    const soleCentralMidfielder = centralMcs.length === 1;
    const tactic = context.tactic || 'balanced';
    const difference = Number(context.difference) || 0;
    const minute = Number(context.minute) || 0;
    const bench = Array.isArray(context.bench) ? context.bench : [];
    const goalkeeper = players.find(player => positionGroup(player) === 'gk') || null;
    const backupGoalkeeper = bench
      .filter(player => positionGroup(player) === 'gk')
      .sort((a, b) => Number(b.ovr || 0) - Number(a.ovr || 0))[0] || null;
    // Goalkeepers remain a very rare tactical change: only consider one
    // during a late two-goal chase when the reserve is clearly stronger.
    const allowGoalkeeperChange = intent === 'attack' && minute >= 73 &&
      difference <= -2 && goalkeeper && backupGoalkeeper &&
      Number(backupGoalkeeper.ovr || 0) >= Number(goalkeeper.ovr || 0) + 12;

    const retentionCost = player => {
      const role = primaryPosition(player);
      let cost = ({
        CB: 1.0, LCB: 1.0, RCB: 1.0,
        CDM: 0.75,
        CM: 0.45,
        GK: allowGoalkeeperChange ? 0.25 : 4.5
      })[role] || 0;
      if (role === 'CDM' && soleHoldingMidfielder) cost += 0.75;
      if (role === 'CM' && soleCentralMidfielder) cost += 0.45;

      // Preserve the additional protection for elite/core players and captains
      // that was present in the earlier substitution-selection work.
      const status = String(player?.status || '').trim().toLowerCase();
      const statusPenalty = status.includes('siêu sao') ? 2.6
        : status.includes('trụ cột') ? 1.8
          : status.includes('lão tướng') ? -0.15 : 0;
      const captainPenalty = player?.isCaptain === true || player?.captain === true ? 0.35 : 0;

      // A role without a natural active or bench replacement is harder to
      // sacrifice. A CM is not treated as natural cover for a specialist CDM.
      const roleCandidates = [...outfield, ...bench].filter(candidate =>
        candidate && idKey(candidate) !== idKey(player)
      );
      const roleCoverCandidates = roleCandidates.filter(candidate => {
        const roles = String(candidate.position || '').split('/')
          .map(value => value.trim().toUpperCase());
        return roles.includes(role) ||
          (role !== 'CDM' && positionFit(candidate, role) >= 0.72);
      });
      const scarcityPenalty = roleCoverCandidates.length ? 0 : 0.55;

      // Keep a stronger starter when the available natural cover is materially
      // weaker, while still allowing tactical and fitness factors to act.
      const playerOvr = Number(player?.ovr || 0);
      const eliteOvrPenalty = playerOvr >= 90 ? 0.45 : playerOvr >= 88 ? 0.25 : 0;
      const bestCoverOvr = roleCoverCandidates.reduce(
        (best, candidate) => Math.max(best, Number(candidate.ovr || 0)),
        -Infinity
      );
      const coverGapPenalty = Number.isFinite(bestCoverOvr) && playerOvr > bestCoverOvr + 2
        ? Math.min(0.8, (playerOvr - bestCoverOvr - 2) * 0.08)
        : 0;

      cost += statusPenalty + captainPenalty + scarcityPenalty +
        eliteOvrPenalty + coverGapPenalty;
      const stamina = Number(player?.stamina ?? player?.fitness ?? player?.condition ?? player?.energy);
      if (Number.isFinite(stamina) && stamina >= 0 && stamina <= 55) {
        cost = Math.max(0, cost - 0.55);
      }
      return cost;
    };

    let preferred = outfield;
    if (intent === 'attack') {
      // Wide roles and forwards are normally refreshed first. A lone CDM,
      // centre-backs and the goalkeeper stay eligible, but carry more cost.
      preferred = [...wideDefenders, ...centralMids, ...forwards];
      if (difference <= -2) {
        preferred.push(...defensiveMids, ...centreBacks);
        if (allowGoalkeeperChange) preferred.push(goalkeeper);
      }
    } else if (intent === 'defend') {
      const attackingMids = midfielders.filter(player =>
        ['CAM', 'LM', 'RM'].includes(primaryPosition(player)));
      preferred = [...forwards, ...attackingMids, ...centralMids];
      // A team may still replace a centre-back to protect a lead when a
      // strong like-for-like reserve is available and the defensive line has cover.
      if (defenders.length >= 4) preferred.push(...centreBacks);
    }
    if (!preferred.length) preferred = outfield;
    if (allowGoalkeeperChange && !preferred.includes(goalkeeper)) preferred.push(goalkeeper);

    const outgoingScore = player => {
      const role = primaryPosition(player);
      const qualityPenalty = Number(player.ovr || 0) * 0.018;
      let priority = 0.5;
      if (intent === 'attack') {
        priority = ({
          ST: 3.9, CF: 3.8, SS: 3.7, LW: 4.0, RW: 4.0,
          LM: 3.5, RM: 3.5, CAM: 2.8,
          LB: 4.7, RB: 4.7, LWB: 4.6, RWB: 4.6,
          CDM: defensiveMids.length > 1 ? 2.2 : 1.0,
          CM: 2.7,
          CB: 0.65, LCB: 0.65, RCB: 0.65,
          GK: allowGoalkeeperChange ? 4.9 : -100
        })[role] ?? 0.5;
      } else if (intent === 'defend') {
        priority = ({
          ST: 4.7, CF: 4.6, SS: 4.5, LW: 4.0, RW: 4.0,
          LM: 3.6, RM: 3.6, CAM: 3.45, CM: 2.1, CDM: 1.4,
          CB: 1.0, LCB: 1.0, RCB: 1.0, GK: -100
        })[role] ?? 0.5;
      } else {
        const wideRefresh = ['press', 'total'].includes(tactic) && isWideRole(player) ? 0.12 : 0;
        priority = roleRunningLoad(player, tactic) + wideRefresh;
      }
      return priority - retentionCost(player) - qualityPenalty;
    };

    return [...new Set(preferred.filter(Boolean))].sort((a, b) =>
      outgoingScore(b) - outgoingScore(a) ||
      Number(a.ovr || 0) - Number(b.ovr || 0) ||
      idKey(a).localeCompare(idKey(b)))[0] || null;
  }

  function sortMatchEvents(events) {
    // Match actions stamped at minute M use the pre-change XI. Red cards,
    // injuries and substitutions update the active lineup from minute M+1.
    // Keep a yellow ahead of its linked second-yellow dismissal.
    const priority = event => event?.type === 'yellow' ? 0
      : event?.type === 'red' || event?.type === 'injury' ? 2
        : event?.type === 'substitution' ? 3 : 1;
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
    const sideIdentity = event => {
      const state = sideStates.find(item => sameSide(event, item.side));
      return state ? String(state.side.sideKey ?? state.side.eventKey ?? state.side.teamName) : String(event?.team ?? '');
    };
    const eventPlayerKey = (event, playerId) =>
      JSON.stringify([sideIdentity(event), Number(event?.minute) || 0, String(playerId ?? '')]);
    const sameMinuteRedOuts = new Set(events
      .filter(event => event?.type === 'red')
      .map(event => eventPlayerKey(event, event.playerId ?? event.scorerId)));
    const sameMinuteInjuries = new Set(events
      .filter(event => event?.type === 'injury')
      .map(event => eventPlayerKey(event, event.playerId ?? event.scorerId)));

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
        const outgoingId = event.playerOffId;
        const incomingId = event.playerOnId ?? event.playerId;
        const key = eventPlayerKey(event, outgoingId);
        const outgoingActive = active.some(player => idKey(player) === String(outgoingId ?? ''));
        const validInjuryReplacement = sameMinuteInjuries.has(key);
        const incoming = players.get(String(incomingId ?? ''));
        if (sameMinuteRedOuts.has(key) ||
            (!outgoingActive && !validInjuryReplacement) ||
            !incoming || active.some(player => idKey(player) === idKey(incoming))) return;
        remove(outgoingId);
        add(incomingId);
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

      // Goal ownership is determined by scorerId first. Other actor events
      // use playerId. Trait highlights must belong to an active player with
      // the exact trait and matching credited name; never pass stale metadata
      // into AI World just because the numeric player ID still exists.
      const actorId = event.type === 'goal'
        ? (event.scorerId ?? event.playerId)
        : (event.playerId ?? event.scorerId);
      let actor = actorId == null ? null : active.find(player =>
        idKey(player) === String(actorId)
      ) || null;

      if (event.type === 'trait') {
        const actorName = String(event.player || event.scorer || '').trim();
        if (!actor || !event.traitName || actor.trait !== event.traitName ||
            (actorName && actorName !== actor.name)) return;
      }

      if (actorId != null && !actor) {
        // Only goal/chance/penalty-miss actors can be reassigned. Cards and
        // fouls attributed to someone off the pitch are invalid, not actions
        // that may be transferred to the incoming substitute.
        if (!['goal', 'chance', 'penmiss'].includes(event.type)) return;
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
          if (event.type === 'trait' || event.type === 'goal') return;
          event.player = '';
          event.playerId = null;
        } else {
          // Trait highlights describe the original player's action; never
          // transfer them to a substitute, even when both share a trait.
          if (event.type === 'trait') return;
          actor = replacement;
          event.player = replacement.name;
          event.playerId = replacement.id;
          if (event.scorerId != null || event.type === 'goal') {
            event.scorer = replacement.name;
            event.scorerId = replacement.id;
          }
          if (event.type === 'goal') {
            event.traitName = null;
            event.traitDesc = null;
          }
        }
      }

      if (event.type === 'goal' && event.traitName &&
          (!actor || actor.trait !== event.traitName)) {
        event.traitName = null;
        event.traitDesc = null;
      }
      if (event.type === 'goal' && actor) {
        // Keep the display, player and scorer identifiers anchored to the
        // same active profile. Older events may carry only one of the IDs.
        event.player = actor.name;
        event.playerId = actor.id;
        event.scorer = actor.name;
        event.scorerId = actor.id;
      }

      if (event.assistId != null) {
        const assister = active.find(player => idKey(player) === String(event.assistId)) || null;
        const goalScorerId = event.type === 'goal'
          ? (event.scorerId ?? event.playerId)
          : null;
        if (!assister || (goalScorerId != null && idKey(assister) === String(goalScorerId))) {
          event.assistId = null;
          event.assist = null;
        }
      }
      output.push(event);
    });

    return sortMatchEvents(output);
  }
  // Build chronological snapshots of the actual players on the pitch.
  // A change logged at minute M applies from minute M+1, so another event
  // in the same displayed minute is resolved against the pre-change lineup.
  function buildMatchTimeline(options = {}) {
    const duration = Math.max(1, Math.floor(Number(options.duration) || 90));
    const phaseLength = Math.max(5, Math.floor(Number(options.phaseLength) || 15));
    const sideConfigs = ['home', 'away'].map(sideKey => {
      const source = options[sideKey] || {};
      const starters = Array.isArray(source.starters) ? source.starters.filter(Boolean) : [];
      const bench = Array.isArray(source.bench) ? source.bench.filter(Boolean) : [];
      const players = new Map([...starters, ...bench]
        .filter(player => player.id != null)
        .map(player => [String(player.id), player]));
      return {
        sideKey,
        eventKey: source.eventKey,
        teamName: source.teamName,
        active: [...starters],
        players
      };
    });
    const events = Array.isArray(options.events) ? options.events.filter(Boolean) : [];
    const changeEvents = events.filter(event =>
      event.type === 'substitution' || event.type === 'red' || event.type === 'injury'
    );
    const eventMinute = event => {
      const minute = Number(event.minute);
      return Number.isFinite(minute) ? Math.max(1, Math.floor(minute)) : 1;
    };
    const endMinute = Math.max(duration, ...events.map(eventMinute));
    const boundaries = new Set([1, endMinute + 1]);
    for (let minute = 1 + phaseLength; minute <= endMinute; minute += phaseLength) {
      boundaries.add(minute);
    }
    changeEvents.forEach(event => {
      const effectiveMinute = eventMinute(event) + 1;
      if (effectiveMinute > 1 && effectiveMinute <= endMinute) boundaries.add(effectiveMinute);
    });

    const sameTeam = (event, side) =>
      event.team === side.eventKey || event.team === side.sideKey || event.team === side.teamName;
    const remove = (side, id) => {
      if (id == null) return;
      const index = side.active.findIndex(player => String(player.id) === String(id));
      if (index >= 0) side.active.splice(index, 1);
    };
    const add = (side, id) => {
      if (id == null) return;
      const player = side.players.get(String(id));
      if (player && !side.active.some(current => String(current.id) === String(id))) {
        side.active.push(player);
      }
    };
    const groupedChanges = new Map();
    changeEvents.forEach(event => {
      const minute = eventMinute(event);
      if (!groupedChanges.has(minute)) groupedChanges.set(minute, []);
      groupedChanges.get(minute).push(event);
    });

    const orderedBoundaries = [...boundaries].sort((a, b) => a - b);
    const processedMinutes = new Set();
    const applyChangesBefore = startMinute => {
      const minutes = [...groupedChanges.keys()]
        .filter(minute => minute < startMinute && !processedMinutes.has(minute))
        .sort((a, b) => a - b);
      minutes.forEach(minute => {
        const changes = groupedChanges.get(minute);
        ['home', 'away'].forEach(sideKey => {
          const side = sideConfigs.find(item => item.sideKey === sideKey);
          const sideChanges = changes.filter(event => sameTeam(event, side));
          const sameMinuteSubOuts = new Set(sideChanges
            .filter(event => event.type === 'substitution')
            .map(event => String(event.playerOffId ?? '')));
          const sameMinuteRedOuts = new Set(sideChanges
            .filter(event => event.type === 'red')
            .map(event => String(event.playerId ?? event.scorerId ?? '')));
          // Dismissals and injuries are applied before substitutions. An
          // injury that is immediately replaced is handled by the substitution
          // itself, avoiding a false temporary man-down state.
          sideChanges.filter(event => event.type === 'red' || event.type === 'injury')
            .forEach(event => {
              const id = event.playerId ?? event.scorerId;
              if (event.type === 'injury' && sameMinuteSubOuts.has(String(id ?? ''))) return;
              remove(side, id);
            });
          sideChanges.filter(event => event.type === 'substitution').forEach(event => {
            const outgoingId = String(event.playerOffId ?? '');
            const incomingId = event.playerOnId ?? event.playerId;
            const outgoingActive = side.active.some(player => idKey(player) === outgoingId);
            const incoming = side.players.get(String(incomingId ?? ''));
            // A sending-off cannot be disguised as a substitution in the
            // same minute. Also reject stale/duplicate substitutions.
            if (sameMinuteRedOuts.has(outgoingId) || !outgoingActive || !incoming ||
                side.active.some(player => idKey(player) === idKey(incoming))) return;
            remove(side, outgoingId);
            add(side, incomingId);
          });
        });
        processedMinutes.add(minute);
      });
    };

    const segments = [];
    for (let index = 0; index < orderedBoundaries.length - 1; index++) {
      const fromMinute = orderedBoundaries[index];
      const toMinute = orderedBoundaries[index + 1] - 1;
      if (toMinute < fromMinute) continue;
      applyChangesBefore(fromMinute);
      const home = sideConfigs.find(side => side.sideKey === 'home').active;
      const away = sideConfigs.find(side => side.sideKey === 'away').active;
      segments.push({
        index: segments.length,
        fromMinute,
        toMinute,
        duration: toMinute - fromMinute + 1,
        homePlayers: [...home],
        awayPlayers: [...away],
        homePlayerIds: home.map(player => player.id),
        awayPlayerIds: away.map(player => player.id)
      });
    }
    return segments;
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
    const randomSource = typeof options.random === 'function' ? options.random : Math.random;
    const random = () => {
      const value = Number(randomSource());
      return Number.isFinite(value) ? Math.max(0, Math.min(0.999999999, value)) : 0;
    };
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
      let halftimeSubstitutionCount = 0;
      // Track actual on-pitch intervals instead of treating a substitute's
      // initial entry-to-full-time estimate as their final minutes. A player
      // can enter, then be injured or sent off before the match ends.
      const eventMinutes = events.map(event => Number(event?.minute)).filter(Number.isFinite);
      const matchEndMinute = Math.max(duration, ...eventMinutes);
      const appearanceIntervals = new Map();
      side.starters.forEach(player => {
        const key = idKey(player);
        if (key) appearanceIntervals.set(key, { enteredAt: 0, exitedAt: matchEndMinute });
      });
      const closeAppearance = (player, minute) => {
        const interval = appearanceIntervals.get(idKey(player));
        if (!interval) return;
        const value = Number(minute);
        const exitedAt = Math.max(interval.enteredAt,
          Math.min(matchEndMinute, Number.isFinite(value) ? value : interval.enteredAt));
        interval.exitedAt = Math.min(interval.exitedAt, exitedAt);
      };
      const startAppearance = (player, minute) => {
        const key = idKey(player);
        const value = Number(minute);
        if (!key || !Number.isFinite(value)) return;
        const enteredAt = Math.max(0, Math.min(matchEndMinute, value));
        appearanceIntervals.set(key, { enteredAt, exitedAt: matchEndMinute });
      };

      const openWindow = (minute, phase) => {
        // Half-time substitutions do not consume one of the three in-game windows.
        if (phase === 'halftime') return true;
        if (windows.some(value => Math.abs(value - minute) <= 5)) return true;
        if (windows.length >= maxWindows) return false;
        windows.push(minute);
        return true;
      };

      const addSubstitution = (minute, outgoing, incoming, reason, intent, phase = 'in_play') => {
        if (!outgoing || !incoming || used >= maxSubs) return false;
        const value = Number(minute);
        const substitutionMinute = Math.max(0, Math.min(matchEndMinute,
          Number.isFinite(value) ? value : matchEndMinute));
        if (substitutionMinute >= matchEndMinute) return false;
        const outIndex = active.findIndex(player => idKey(player) === idKey(outgoing));
        const benchIndex = bench.findIndex(player => idKey(player) === idKey(incoming));
        if (outIndex < 0 || benchIndex < 0 || !openWindow(substitutionMinute, phase)) return false;
        closeAppearance(outgoing, substitutionMinute);
        startAppearance(incoming, substitutionMinute);
        active.splice(outIndex, 1);
        bench.splice(benchIndex, 1);
        active.push(incoming);
        used++;
        if (phase === 'halftime') halftimeSubstitutionCount++;
        const youthOpportunity = intent === 'fresh' && isDevelopmentProspect(incoming, outgoing);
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
          positionOff: String(outgoing.position || ''),
          positionOn: String(incoming.position || ''),
          roleFit: Number(positionFit(incoming, primaryPosition(outgoing)).toFixed(2)),
          roleChange: positionFit(incoming, primaryPosition(outgoing)) >= 0.99
            ? 'Đúng vị trí'
            : positionFit(incoming, primaryPosition(outgoing)) >= 0.72
              ? 'Vai trò tương đương' : 'Đổi vai trò',
          reason: youthOpportunity ? 'Trao cơ hội cho cầu thủ trẻ' : reason,
          note: incoming.name + ' vào thay ' + outgoing.name + ' · ' +
            (youthOpportunity ? 'Trao cơ hội cho cầu thủ trẻ' : reason),
          tacticalIntent: intent,
          windowType: phase,
          developmentalOpportunity: youthOpportunity
        };
        substitutionEvents.push(event);
        substitutions.push(event);
        return true;
      };

      const continuationFrom = Math.max(1, Number(options.fromMinute) || 1);
      const rawPlannedOrders = Array.isArray(options.plannedSubstitutions?.[side.sideKey])
        ? options.plannedSubstitutions[side.sideKey] : [];
      const plannedOrders = rawPlannedOrders.map((order, index) => ({
        ...order,
        _index: index,
        minute: Number(order?.minute),
        playerOffId: String(order?.playerOffId ?? ''),
        playerOnId: String(order?.playerOnId ?? ''),
        intent: ['attack','defend','fresh'].includes(order?.intent) ? order.intent : 'fresh'
      })).sort((a,b)=>a.minute-b.minute||a._index-b._index);
      const hasManagerPlan = plannedOrders.length > 0;
      const plannedSubstitutionResults = [];
      const replayedEvents = new Set();
      if (options.preserveExistingSubstitutions === true) {
        const fixedEvents = events
          .filter(event => sameSide(event, side) &&
            (event.type === 'substitution' ||
              ((event.type === 'red' || event.type === 'injury') &&
                Number(event.minute) < continuationFrom)))
          .sort((a, b) =>
            Number(a.minute || 0) - Number(b.minute || 0) ||
            ((a.type === 'substitution') - (b.type === 'substitution'))
          );
        const fixedByMinute = new Map();
        fixedEvents.forEach(event => {
          const minute = Number(event.minute) || 1;
          if (!fixedByMinute.has(minute)) fixedByMinute.set(minute, []);
          fixedByMinute.get(minute).push(event);
        });
        fixedByMinute.forEach((minuteEvents, minute) => {
          const sameMinuteSubs = minuteEvents.filter(event => event.type === 'substitution');
          const substitutedOut = new Set(sameMinuteSubs.map(event => String(event.playerOffId ?? '')));
          minuteEvents.filter(event => event.type === 'red' || event.type === 'injury')
            .forEach(event => {
              const id = event.playerId ?? event.scorerId;
              if (event.type === 'injury' && substitutedOut.has(String(id ?? ''))) {
                replayedEvents.add(event);
                return;
              }
              const outgoing = active.find(player => idKey(player) === String(id ?? ''));
              if (!outgoing) {
                replayedEvents.add(event);
                return;
              }
              closeAppearance(outgoing, minute);
              active.splice(active.indexOf(outgoing), 1);
              replayedEvents.add(event);
            });
          sameMinuteSubs.forEach(event => {
            const outgoing = active.find(player =>
              idKey(player) === String(event.playerOffId ?? '')
            );
            const incoming = bench.find(player =>
              idKey(player) === String(event.playerOnId ?? event.playerId ?? '')
            );
            if (!outgoing || !incoming) {
              replayedEvents.add(event);
              return;
            }
            closeAppearance(outgoing, minute);
            startAppearance(incoming, minute);
            active.splice(active.indexOf(outgoing), 1);
            bench.splice(bench.indexOf(incoming), 1);
            active.push(incoming);
            used++;
            if (event.windowType === 'halftime') halftimeSubstitutionCount++;
            else if (!windows.some(value => Math.abs(value - minute) <= 5)) windows.push(minute);
            substitutions.push(event);
            replayedEvents.add(event);
          });
        });
      }

      const allRedEvents = events.filter(event => sameSide(event, side) && event.type === 'red');
      const exitEvents = events
        .filter(event => sameSide(event, side) &&
          (event.type === 'injury' || event.type === 'red') && !replayedEvents.has(event))
        .sort((a, b) => Number(a.minute || 0) - Number(b.minute || 0));
      const redDismissalMinutes = allRedEvents
        .map(event => Number(event.minute))
        .filter(Number.isFinite);

      // UEFA's 2023/24 profile places the three main substitution waves near
      // minutes 57, 73 and 83. An extra-time match gets one additional window.
      const halfTimeDifference = scoreDifference(
        events, side, sides.find(other => other !== side), 45, scoreContext
      );
      const intenseTactic = ['press', 'total'].includes(side.tactic);
      // A quarter of teams use their first substitution wave at half-time;
      // that replaces, rather than adds to, the later first wave around minute 57.
      const halftimeChance = Math.min(0.40,
        0.24 + (intenseTactic ? 0.04 : 0) + (Math.abs(halfTimeDifference) >= 2 ? 0.06 : 0)
      );
      const firstWaveAtHalfTime = random() < halftimeChance;
      const checkpoints = duration > 90
        ? [
            { minute: firstWaveAtHalfTime ? 46 : 57, phase: firstWaveAtHalfTime ? 'halftime' : 'first' },
            { minute: 73, phase: 'second' },
            { minute: 83, phase: 'third' },
            { minute: 105, phase: 'extra_time' }
          ]
        : [
            { minute: firstWaveAtHalfTime ? 46 : 57, phase: firstWaveAtHalfTime ? 'halftime' : 'first' },
            { minute: 73, phase: 'second' },
            { minute: 83, phase: 'third' }
          ];
      // Explicit manager orders must create their own timeline checkpoint.
      // Do not silently lose a 46' instruction just because the normal AI
      // first wave was randomly scheduled for 57' (or vice versa).
      const tacticalCheckpoints = new Map(
        checkpoints
          .filter(item => item.minute < duration && item.minute >= continuationFrom)
          .map(item => [item.minute, item])
      );
      plannedOrders.forEach(order => {
        const phaseByMinute = {
          46:'halftime',57:'first',73:'second',83:'third',105:'extra_time'
        };
        const phase = phaseByMinute[order.minute];
        if (phase && order.minute < duration && order.minute >= continuationFrom) {
          tacticalCheckpoints.set(order.minute,{minute:order.minute,phase});
        }
      });
      const timeline = [
        ...exitEvents.map(event => ({
          type: 'exit',
          minute: Math.max(1, Number(event.minute) || 1),
          event,
          phase: Number(event.minute) >= 45 && Number(event.minute) <= 46 ? 'halftime' : 'injury'
        })),
        ...[...tacticalCheckpoints.values()].map(item => ({
          type: 'tactical',
          minute: item.minute,
          phase: item.phase
        }))
      ].sort((a, b) =>
        a.minute - b.minute ||
        (a.type === 'exit' ? -1 : 1)
      );

      timeline.forEach(item => {
        if (item.type === 'exit') {
          const event = item.event;
          const outgoing = active.find(player =>
            idKey(player) === String(event.playerId ?? event.scorerId ?? '')
          );
          if (!outgoing) return;
          if (event.type === 'red') {
            closeAppearance(outgoing, item.minute);
            active.splice(active.indexOf(outgoing), 1);
            return;
          }
          const incoming = chooseBenchPlayer(bench, outgoing, 'injury', {
            tactic: side.tactic, minute: item.minute
          });
          if (!incoming || !addSubstitution(
            item.minute, outgoing, incoming, 'Chấn thương', 'injury', item.phase
          )) {
            closeAppearance(outgoing, item.minute);
            active.splice(active.indexOf(outgoing), 1);
          }
          return;
        }

        const ordersAtMinute = plannedOrders.filter(order => order.minute === item.minute);
        if (hasManagerPlan) {
          if (ordersAtMinute.length) {
            ordersAtMinute.forEach(order => {
              if (![46,57,73,83,105].includes(order.minute) ||
                  !order.playerOffId || !order.playerOnId ||
                  order.playerOffId === order.playerOnId) {
                plannedSubstitutionResults.push({ ...order, status:'skipped', reason:'invalid-order' });
                return;
              }
              const outgoing = active.find(player => idKey(player) === order.playerOffId);
              const incoming = bench.find(player => idKey(player) === order.playerOnId);
              if (!outgoing || !incoming) {
                plannedSubstitutionResults.push({
                  ...order,status:'skipped',
                  reason:!outgoing?'player-not-on-pitch':'player-not-on-bench'
                });
                return;
              }
              const applied = addSubstitution(
                item.minute,outgoing,incoming,'Theo kế hoạch HLV',order.intent,item.phase
              );
              plannedSubstitutionResults.push({
                ...order,status:applied?'applied':'skipped',
                reason:applied?null:'substitution-limit-or-window'
              });
              if (applied) {
                const event=substitutions[substitutions.length-1];
                event.managerPlanned=true;
                event.note=incoming.name+' vào thay '+outgoing.name+' · Theo chỉ đạo của HLV';
              }
            });
          }
          // A manager plan replaces automatic tactical waves for this side.
          // Injury/review/red-card exits above remain automatic safety handling.
          return;
        }
        if (!bench.length || used >= maxSubs || !active.length) return;
        const difference = scoreDifference(
          events, side, sides.find(other => other !== side), item.minute, scoreContext
        );
        let intent = 'fresh';
        if (difference < 0) intent = 'attack';
        else if (difference > 0) intent = 'defend';
        // A side playing with ten normally protects its shape; only a deficit
        // of two or more justifies prioritising extra attack over that response.
        const hasRedDismissal = redDismissalMinutes.some(redMinute => redMinute <= item.minute);
        if (hasRedDismissal && difference >= -1) intent = 'defend';

        const twoSubProbability = item.phase === 'first' || item.phase === 'halftime' ? 0.60
          : item.phase === 'second' ? 0.50
            : item.phase === 'third' ? 0.40 : 0.50;
        let count = random() < twoSubProbability ? 2 : 1;
        if (Math.abs(difference) >= 2 && item.phase !== 'extra_time') count = 2;

        // Tactical changes should be frequent but not mechanically guaranteed.
        if (random() > 0.98) return;
        const enteredThisWindow = new Set();
        for (let index = 0; index < count && used < maxSubs && bench.length; index++) {
          const context = { tactic: side.tactic, minute: item.minute, difference, bench };
          const candidates = active.filter(player => !enteredThisWindow.has(idKey(player)));
          const outgoing = chooseOutgoingPlayer(candidates, intent, context);
          const incoming = outgoing ? chooseBenchPlayer(bench, outgoing, intent, context) : null;
          if (!outgoing || !incoming || !addSubstitution(
            item.minute,
            outgoing,
            incoming,
            intent === 'attack'
              ? (primaryPosition(outgoing) === 'GK'
                ? 'Điều chỉnh thủ môn trong tình thế cần mạo hiểm'
                : 'Tăng cường tấn công')
              : intent === 'defend' ? 'Gia cố phòng ngự'
                : 'Làm mới đội hình',
            intent,
            item.phase
          )) break;
          enteredThisWindow.add(idKey(incoming));
        }
      });

      const minutes = Object.create(null);
      const playerById = new Map([...side.starters, ...side.bench]
        .filter(player => player && player.id != null)
        .map(player => [idKey(player), player]));
      const participantMap = new Map();
      appearanceIntervals.forEach((interval, key) => {
        const playedMinutes = Math.max(0, interval.exitedAt - interval.enteredAt);
        minutes[key] = playedMinutes;
        const player = playerById.get(key);
        // A player who entered at the final whistle has no appearance and
        // must not receive a rating or be eligible for a penalty shootout.
        if (player && playedMinutes > 0) participantMap.set(key, player);
      });
      sideResults[side.sideKey] = {
        starters: side.starters,
        bench: side.bench,
        activePlayers: active.filter(player => participantMap.has(idKey(player))),
        participants: [...participantMap.values()],
        substitutions,
        minutes,
        substitutionCount: used,
        substitutionWindows: windows,
        halftimeSubstitutionCount,
        plannedSubstitutionResults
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
    chooseOutgoingPlayer,
    buildMatchTimeline,
    runSubstitutionEngine,
    reconcileEventActors,
    sortMatchEvents
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FOOTMOTSquadMatchEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
