/* FOOTMOT match-event balancing helpers.
 * Pure helpers used by both league and knockout match simulation.
 */
(function(root){
  'use strict';

  function chooseCardSide(homeCount, awayCount, random = Math.random) {
    const home = Math.max(0, Number(homeCount) || 0);
    const away = Math.max(0, Number(awayCount) || 0);
    if (home - away >= 2) return 'away';
    if (away - home >= 2) return 'home';
    return random() < 0.5 ? 'home' : 'away';
  }

  function chooseGoalScorer(pool, events, team, pickWeighted, random = Math.random) {
    if (!Array.isArray(pool) || !pool.length || typeof pickWeighted !== 'function') return null;
    const goals = new Map();
    (Array.isArray(events) ? events : []).forEach(event => {
      if (!event || event.type !== 'goal' || event.team !== team) return;
      const id = event.scorerId ?? event.playerId;
      if (id != null) goals.set(String(id), (goals.get(String(id)) || 0) + 1);
    });

    const selected = pickWeighted(pool);
    if (!selected || selected.id == null) return selected;
    const ownGoals = goals.get(String(selected.id)) || 0;
    if (ownGoals < 2) return selected;

    const alternatives = pool.filter(player =>
      player && player.id != null &&
      String(player.id) !== String(selected.id) &&
      (goals.get(String(player.id)) || 0) < 2
    );
    if (!alternatives.length) return selected;

    // A scorer can still complete a hat-trick; the probability simply falls
    // after a brace, and falls further after a hat-trick.
    const keepSameScorerChance = ownGoals >= 3 ? 0.06 : 0.20;
    if (random() < keepSameScorerChance) return selected;
    return pickWeighted(alternatives) || selected;
  }

  function spaceCardEvents(events, minGap = 2) {
    if (!Array.isArray(events) || events.length < 2) return events;
    const gap = Math.max(1, Math.floor(Number(minGap) || 2));
    const cards = events
      .filter(event => event && (event.type === 'yellow' || (event.type === 'red' && !event.of)))
      .sort((a, b) => (Number(a.minute) || 1) - (Number(b.minute) || 1));
    if (cards.length < 2) return events;

    const original = cards.map(event => Math.max(1, Math.min(120, Math.round(Number(event.minute) || 1))));
    const planned = original.slice();
    for (let i = 1; i < planned.length; i++) {
      if (planned[i] - planned[i - 1] < gap) planned[i] = planned[i - 1] + gap;
    }
    if (planned[planned.length - 1] > 120) {
      planned[planned.length - 1] = 120;
      for (let i = planned.length - 2; i >= 0; i--) {
        planned[i] = Math.min(planned[i], planned[i + 1] - gap);
      }
    }
    if (planned[0] < 1) {
      const shift = 1 - planned[0];
      for (let i = 0; i < planned.length; i++) planned[i] += shift;
    }

    cards.forEach((card, index) => {
      const oldMinute = Number(card.minute) || 1;
      const newMinute = planned[index];
      if (oldMinute === newMinute) return;
      const linked = events.filter(event =>
        event && event.type === 'red' && event.of &&
        (event.of === card ||
          (event.of.type === 'yellow' &&
           event.of.playerId === card.playerId &&
           event.of.team === card.team &&
           Number(event.of.minute) === oldMinute))
      );
      card.minute = newMinute;
      linked.forEach(event => {
        event.minute = newMinute;
        if (event.of && event.of !== card) event.of.minute = newMinute;
      });
    });
    return events;
  }


  function enforceRedCardDiscipline(events) {
    if (!Array.isArray(events)) return [];
    events.sort((a, b) => (Number(a?.minute) || 0) - (Number(b?.minute) || 0));
    const firstOff = new Map();
    const secondYellowEvents = new Set(
      events.filter(event => event?.type === 'red' && event.of).map(event => event.of)
    );

    events.forEach(event => {
      if (!event || (event.type !== 'red' && event.type !== 'injury')) return;
      const actorId = event.playerId ?? event.scorerId;
      if (actorId == null || actorId === '') return;
      const key = String(actorId);
      const minute = Number(event.minute);
      const old = firstOff.get(key);
      if (!old || minute < old.minute ||
          (minute === old.minute && event.type === 'red' && old.type !== 'red')) {
        firstOff.set(key, { minute, type: event.type, event });
      }
    });

    const cleaned = [];
    for (const event of events) {
      if (!event || typeof event !== 'object') continue;
      if (event.type === 'red' || event.type === 'injury') {
        const actorId = event.playerId ?? event.scorerId;
        const dismissal = actorId != null ? firstOff.get(String(actorId)) : null;
        if (dismissal?.event === event) cleaned.push(event);
        continue;
      }

      const minute = Number(event.minute);
      const actorId = event.playerId ?? event.scorerId;
      const dismissal = actorId != null && actorId !== '' ? firstOff.get(String(actorId)) : null;
      if (dismissal && minute >= dismissal.minute && !secondYellowEvents.has(event)) continue;

      if (event.type === 'goal' && event.assistId != null && event.assistId !== '') {
        const assistOff = firstOff.get(String(event.assistId));
        if (assistOff && minute >= assistOff.minute) {
          event.assist = null;
          event.assistId = null;
        }
      }
      cleaned.push(event);
    }
    return cleaned;
  }


  const RED_CARD_PROBABILITIES = Object.freeze({
    league: Object.freeze({ direct: 0.018, secondYellow: 0.012 }),
    knockout: Object.freeze({ direct: 0.020, secondYellow: 0.018 })
  });

  function redCardProbabilities(mode = 'league') {
    const selected = RED_CARD_PROBABILITIES[mode] || RED_CARD_PROBABILITIES.league;
    return { direct: selected.direct, secondYellow: selected.secondYellow };
  }

  function resolveMatchSide(team, homeTeam, awayTeam) {
    if (team === 'home' || team === homeTeam) return 'home';
    if (team === 'away' || team === awayTeam) return 'away';
    return null;
  }

  function buildRedCardTacticalState(events, options = {}) {
    const homeTeam = options.homeTeam ?? 'home';
    const awayTeam = options.awayTeam ?? 'away';
    const homeTactic = options.homeTactic || 'balanced';
    const awayTactic = options.awayTactic || 'balanced';
    const maxMinute = Math.max(1, Number(options.maxMinute) || 90);
    const redAt = { home: null, away: null };
    const redCounts = { home: 0, away: 0 };
    const seen = new Set();

    (Array.isArray(events) ? events : []).forEach((event, index) => {
      if (!event || event.type !== 'red') return;
      const side = resolveMatchSide(event.team, homeTeam, awayTeam);
      if (!side) return;
      const rawPlayerId = event.playerId ?? event.scorerId;
      const playerId = rawPlayerId != null && rawPlayerId !== ''
        ? String(rawPlayerId)
        : `minute-${event.minute}-${index}`;
      const key = `${side}:${playerId}`;
      if (seen.has(key)) return;
      seen.add(key);
      redCounts[side]++;
      const minute = Math.max(1, Math.min(maxMinute, Number(event.minute) || maxMinute));
      redAt[side] = redAt[side] === null ? minute : Math.min(redAt[side], minute);
    });

    const effects = {
      home: { attackFactor: 1, defensiveTendency: 1, pressureFactor: 1, chanceFactor: 1, goalFactor: 1 },
      away: { attackFactor: 1, defensiveTendency: 1, pressureFactor: 1, chanceFactor: 1, goalFactor: 1 }
    };

    ['home', 'away'].forEach(side => {
      if (redAt[side] === null) return;
      const opponent = side === 'home' ? 'away' : 'home';
      const remaining = Math.max(0, Math.min(1, (maxMinute - redAt[side]) / maxMinute));
      const severity = Math.min(0.48, 0.10 + 0.20 * remaining + 0.04 * Math.max(0, redCounts[side] - 1));
      effects[side].attackFactor = Math.max(0.55, 1 - severity * 0.65);
      effects[side].defensiveTendency = 1 + severity * 0.70;
      effects[opponent].pressureFactor = 1 + severity * 0.85;
      effects[opponent].chanceFactor = 1 + severity * 0.70;
      effects[opponent].goalFactor = 1 + severity * 0.35;
    });

    const tacticalShifts = ['home', 'away'].filter(side => redAt[side] !== null).map(side => ({
      side,
      team: side === 'home' ? homeTeam : awayTeam,
      minute: redAt[side],
      from: side === 'home' ? homeTactic : awayTactic,
      to: 'counter',
      reason: 'red_card',
      defensiveTendency: effects[side].defensiveTendency,
      opponentPressureFactor: effects[side === 'home' ? 'away' : 'home'].pressureFactor
    }));

    return { redAt, redCounts, effects, tacticalShifts, maxMinute };
  }

  function applyRedCardTacticalEffects(events, options = {}) {
    if (!Array.isArray(events)) return { redAt: { home: null, away: null }, redCounts: { home: 0, away: 0 }, effects: null, tacticalShifts: [], addedEvents: 0 };
    const homeTeam = options.homeTeam ?? 'home';
    const awayTeam = options.awayTeam ?? 'away';
    const homePlayers = Array.isArray(options.homePlayers) ? options.homePlayers : [];
    const awayPlayers = Array.isArray(options.awayPlayers) ? options.awayPlayers : [];
    const maxMinute = Math.max(1, Number(options.maxMinute) || 90);
    const random = typeof options.random === 'function' ? options.random : Math.random;
    const pickScorer = typeof options.pickScorer === 'function'
      ? options.pickScorer
      : pool => pool[Math.floor(random() * pool.length)];
    const pickAssister = typeof options.pickAssister === 'function'
      ? options.pickAssister
      : pool => pool[Math.floor(random() * pool.length)];
    const state = buildRedCardTacticalState(events, { ...options, homeTeam, awayTeam, maxMinute });
    const initialEvents = [...events];
    let addedEvents = 0;

    const playersFor = side => side === 'home' ? homePlayers : awayPlayers;
    const teamFor = side => side === 'home' ? homeTeam : awayTeam;
    const activeOutfield = (side, minute) => playersFor(side).filter(player =>
      player && player.id != null &&
      !/^GK/i.test(String(player.position || '')) &&
      !events.some(event =>
        event &&
        String(event.playerId ?? event.scorerId ?? '') === String(player.id) &&
        (event.type === 'red' || event.type === 'injury') &&
        Number(event.minute) <= minute
      )
    );

    ['home', 'away'].forEach(side => {
      const dismissedAt = state.redAt[side];
      if (dismissedAt === null) return;
      const opponent = side === 'home' ? 'away' : 'home';
      const remaining = Math.max(0, Math.min(1, (maxMinute - dismissedAt) / maxMinute));

      // A side reduced to ten keeps fewer players forward; a small share of
      // its post-dismissal goals become chances rather than finished goals.
      const ownGoalFailure = Math.min(0.24, 0.06 + 0.12 * remaining);
      initialEvents.forEach(event => {
        if (!event || event.type !== 'goal' ||
            resolveMatchSide(event.team, homeTeam, awayTeam) !== side ||
            Number(event.minute) <= dismissedAt) return;
        if (random() >= ownGoalFailure) return;
        event.type = 'chance';
        event.player = event.player || event.scorer;
        event.playerId = event.playerId ?? event.scorerId;
        event.note = 'Cơ hội không thành bàn khi đội chủ động lùi sâu phòng ngự';
        delete event.scorer;
        delete event.scorerId;
        delete event.assist;
        delete event.assistId;
      });

      // The team with eleven can convert a larger share of its existing
      // dangerous chances after the dismissal.
      const existingChanceConversion = Math.min(0.22, 0.07 + 0.12 * remaining);
      initialEvents.forEach(event => {
        if (!event || event.type !== 'chance' ||
            resolveMatchSide(event.team, homeTeam, awayTeam) !== opponent ||
            Number(event.minute) <= dismissedAt ||
            (event.playerId ?? event.scorerId) == null ||
            random() >= existingChanceConversion) return;
        event.type = 'goal';
        event.scorer = event.scorer || event.player;
        event.scorerId = event.scorerId ?? event.playerId;
        event.note = 'Tận dụng lợi thế hơn người';
      });

      // The team with eleven gains more pressure and a better chance to turn
      // existing unassisted attacks into combination play.
      const assistChance = Math.min(0.82, 0.45 + 0.20 * remaining);
      initialEvents.forEach(event => {
        if (!event || event.type !== 'goal' || (event.assistId != null && event.assistId !== '') ||
            resolveMatchSide(event.team, homeTeam, awayTeam) !== opponent ||
            Number(event.minute) <= dismissedAt || random() >= assistChance) return;
        const scorerId = event.scorerId ?? event.playerId;
        const mates = activeOutfield(opponent, Number(event.minute)).filter(player => String(player.id) !== String(scorerId));
        const assister = mates.length ? pickAssister(mates, event, opponent) : null;
        if (assister) {
          event.assist = assister.name;
          event.assistId = assister.id;
        }
      });

      const timeLeft = maxMinute - dismissedAt;
      if (timeLeft < 2) return;
      const extraChanceCount = 1 + (random() < 0.25 + 0.30 * remaining ? 1 : 0);
      for (let i = 0; i < extraChanceCount; i++) {
        const span = Math.max(1, timeLeft - 1);
        const minute = dismissedAt + 1 + Math.floor(random() * span);
        const candidates = activeOutfield(opponent, minute);
        if (!candidates.length) continue;
        const scorer = pickScorer(candidates, opponent, minute);
        if (!scorer) continue;
        const pressureEvent = {
          minute,
          team: teamFor(opponent),
          type: 'chance',
          player: scorer.name,
          playerId: scorer.id,
          note: 'Ép sân và tạo thêm cơ hội nhờ lợi thế hơn người'
        };
        const convertChance = 0.05 + 0.10 * remaining;
        if (random() < convertChance) {
          pressureEvent.type = 'goal';
          pressureEvent.scorer = scorer.name;
          pressureEvent.scorerId = scorer.id;
          pressureEvent.note = 'Tận dụng lợi thế hơn người';
          if (random() < 0.70 + 0.10 * remaining) {
            const mates = candidates.filter(player => String(player.id) !== String(scorer.id));
            const assister = mates.length ? pickAssister(mates, pressureEvent, opponent) : null;
            if (assister) {
              pressureEvent.assist = assister.name;
              pressureEvent.assistId = assister.id;
            }
          }
        }
        events.push(pressureEvent);
        addedEvents++;
      }
    });

    return { ...state, addedEvents };
  }


  function appendTraitHighlightEvents(events, options = {}) {
    if (!Array.isArray(events)) return 0;
    const traits = options.traits && typeof options.traits === 'object' ? options.traits : {};
    const isDefenseTrait = typeof options.isDefenseTrait === 'function' ? options.isDefenseTrait : () => false;
    const buildHighlight = typeof options.buildHighlight === 'function' ? options.buildHighlight : null;
    if (!buildHighlight) return 0;

    const randomSource = typeof options.random === 'function' ? options.random : Math.random;
    const random = () => {
      const value = Number(randomSource());
      return Number.isFinite(value) ? Math.max(0, Math.min(0.999999999, value)) : 0;
    };
    const shuffle = list => {
      const copy = [...list];
      for (let index = copy.length - 1; index > 0; index--) {
        const next = Math.floor(random() * (index + 1));
        [copy[index], copy[next]] = [copy[next], copy[index]];
      }
      return copy;
    };
    const maxPerSide = Number.isFinite(Number(options.maxPerSide))
      ? Math.max(0, Math.floor(Number(options.maxPerSide)))
      : 2;
    const pickPartner = typeof options.pickPartner === 'function'
      ? options.pickPartner
      : (pool, playerId) => {
          const mates = pool.filter(player => player && player.id != null && String(player.id) !== String(playerId));
          return mates.length ? mates[Math.floor(random() * mates.length)] : null;
        };

    let added = 0;
    for (const side of ['home', 'away']) {
      const pool = Array.isArray(options[side + 'Players']) ? options[side + 'Players'].filter(Boolean) : [];
      const emitCategory = (category, eligible) => {
        let count = 0;
        for (const player of shuffle(pool)) {
          if (count >= maxPerSide) break;
          if (player.id == null || !player.trait || !Object.prototype.hasOwnProperty.call(traits, player.trait) ||
              !eligible(player)) continue;

          const chance = category === 'defense' || player.trait === 'Nỗ lực đến cùng' ? 0.35 : 0.30;
          if (random() >= chance) continue;
          const minute = category === 'attack' && player.trait === 'Nỗ lực đến cùng'
            ? 70 + Math.floor(random() * 21)
            : 1 + Math.floor(random() * 90);
          const partner = pickPartner(pool, player.id, side);
          let action;
          try {
            action = buildHighlight(player.trait, player.name || 'Cầu thủ', partner && partner.name || '', minute);
          } catch (_) {
            continue;
          }
          if (!action || typeof action.desc !== 'string' || !action.desc.trim() || action.isGoal || action.isAssist) continue;

          events.push({
            minute,
            team: side,
            type: 'trait',
            player: player.name || 'Cầu thủ',
            playerId: player.id,
            traitName: player.trait,
            traitDesc: action.desc.trim()
          });
          count++;
          added++;
        }
      };

      emitCategory('attack', player =>
        (!isDefenseTrait(player.trait) || player.trait === 'Bậc thầy không chiến') &&
        player.trait !== 'Bậc thầy chạy chỗ'
      );
      emitCategory('defense', player =>
        (isDefenseTrait(player.trait) && player.trait !== 'Bậc thầy không chiến') ||
        player.trait === 'Bậc thầy chạy chỗ'
      );
    }
    return added;
  }

  // Apply a small, bounded scoring effect to opportunities occurring after
  // substitutions. This is the first staged-scoring layer: later chances are
  // evaluated against the actual personnel changes instead of the starting XI.
  function applySubstitutionImpact(events, options = {}) {
    if (!Array.isArray(events) || !events.length) return 0;
    const homeTeam = options.homeTeam ?? 'home';
    const awayTeam = options.awayTeam ?? 'away';
    const playersBySide = {
      home: new Map((Array.isArray(options.homePlayers) ? options.homePlayers : [])
        .filter(player => player && player.id != null).map(player => [String(player.id), player])),
      away: new Map((Array.isArray(options.awayPlayers) ? options.awayPlayers : [])
        .filter(player => player && player.id != null).map(player => [String(player.id), player]))
    };
    const sideOf = team => {
      if (team === 'home' || team === homeTeam) return 'home';
      if (team === 'away' || team === awayTeam) return 'away';
      return null;
    };
    const roleOf = value => String(value || '').split('/')[0].trim().toUpperCase();
    const attackValue = role => ({
      GK: 0.10, CB: 0.78, LCB: 0.78, RCB: 0.78,
      LB: 0.88, RB: 0.88, LWB: 0.98, RWB: 0.98,
      CDM: 0.95, CM: 1.03, CAM: 1.10, LM: 1.05, RM: 1.05,
      LW: 1.12, RW: 1.12, ST: 1.15, CF: 1.14, SS: 1.10
    })[role] ?? 1;
    const defenseValue = role => ({
      GK: 1.20, CB: 1.16, LCB: 1.16, RCB: 1.16,
      LB: 1.04, RB: 1.04, LWB: 1.00, RWB: 1.00,
      CDM: 1.13, CM: 1.02, CAM: 0.88, LM: 0.90, RM: 0.90,
      LW: 0.86, RW: 0.86, ST: 0.75, CF: 0.76, SS: 0.78
    })[role] ?? 0.9;
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const impacts = { home: [], away: [] };
    const substitutionCandidates = [];
    let converted = 0;

    events.filter(event => event && event.type === 'substitution')
      .sort((a, b) => Number(a.minute || 0) - Number(b.minute || 0))
      .forEach(event => {
        const side = sideOf(event.team);
        if (!side) return;
        const incoming = playersBySide[side].get(String(event.playerOnId ?? event.playerId ?? ''));
        const outgoing = playersBySide[side].get(String(event.playerOffId ?? ''));
        const inRole = roleOf(event.positionOn || incoming?.position);
        const outRole = roleOf(event.positionOff || outgoing?.position);
        if (!inRole || !outRole) return;
        const qualityDelta = clamp(
          (Number(incoming?.ovr || 0) - Number(outgoing?.ovr || 0)) / 100,
          -0.15, 0.15
        );
        const intent = event.tacticalIntent || 'fresh';
        const attackingIntent = intent === 'attack' ? 0.020 : intent === 'fresh' ? 0.008 : 0;
        const defensiveIntent = intent === 'defend' ? 0.020 : 0;
        const attackDelta = clamp(
          (attackValue(inRole) - attackValue(outRole)) * 0.10 +
          qualityDelta * 0.30 + attackingIntent,
          -0.06, 0.08
        );
        const defenseDelta = clamp(
          (defenseValue(inRole) - defenseValue(outRole)) * 0.10 +
          qualityDelta * 0.25 + defensiveIntent,
          -0.06, 0.08
        );
        const minute = Number(event.minute) || 0;
        impacts[side].push({ minute, attack: attackDelta, defense: defenseDelta });
        substitutionCandidates.push({ side, minute, incoming, event, attackDelta });
      });

    // A limited share of strong attacking changes also create a new chance
    // later in the same appearance. Only one such chance can be added per side.
    if (options.generateAttackingChances === true) {
      const maxMinute = Math.max(1, Number(options.maxMinute) || 90);
      const createdBySide = { home: 0, away: 0 };
      substitutionCandidates
        .sort((a, b) => a.minute - b.minute)
        .forEach(candidate => {
          const { side, minute, incoming, event, attackDelta } = candidate;
          if (!incoming || incoming.id == null || event.substitutionChanceAttempted ||
              createdBySide[side] >= 1 || event.tacticalIntent !== 'attack' || attackDelta < 0.025) return;
          event.substitutionChanceAttempted = true;
          const chanceProbability = clamp(attackDelta * 1.25, 0, 0.12);
          const chanceRoll = Number(
            typeof options.random === 'function' ? options.random() : Math.random()
          );
          if (!Number.isFinite(chanceRoll) || chanceRoll >= chanceProbability) return;

          const nextExit = events
            .filter(other => other && sideOf(other.team) === side && Number(other.minute) > minute)
            .filter(other =>
              (other.type === 'substitution' &&
                String(other.playerOffId ?? '') === String(incoming.id)) ||
              ((other.type === 'injury' || other.type === 'red') &&
                String(other.playerId ?? other.scorerId ?? '') === String(incoming.id))
            )
            .reduce((next, other) => Math.min(next, Number(other.minute) || maxMinute), maxMinute);
          const lastMinute = Math.min(maxMinute, nextExit - 1);
          if (lastMinute <= minute) return;
          const span = lastMinute - minute;
          const minuteRoll = Number(
            typeof options.random === 'function' ? options.random() : Math.random()
          );
          const generatedMinute = minute + 1 + Math.floor(
            clamp(Number.isFinite(minuteRoll) ? minuteRoll : 0, 0, 0.999999) * span
          );
          events.push({
            minute: generatedMinute,
            team: event.team,
            type: 'chance',
            player: incoming.name || event.playerOn || 'Cầu thủ vào sân',
            playerId: incoming.id,
            note: 'Tạo cơ hội sau điều chỉnh tấn công từ băng ghế dự bị',
            createdBySubstitution: true
          });
          createdBySide[side]++;
        });
    }

    // Defensive upgrades can also prevent a share of open-play goals
    // that occur later in the match. Set-piece outcomes remain untouched.
    events.forEach(event => {
      if (options.preventionEnabled === false ||
          !event || event.type !== 'goal' || event.set || event.substitutionDefenseEvaluated) return;
      const attackingSide = sideOf(event.team);
      if (!attackingSide) return;
      const defendingSide = attackingSide === 'home' ? 'away' : 'home';
      const minute = Number(event.minute) || 0;
      const defensiveBoost = impacts[defendingSide]
        .filter(item => item.minute <= minute)
        .reduce((total, item) => total + item.defense, 0);
      const preventionChance = clamp(defensiveBoost * 0.60, 0, 0.08);
      if (preventionChance <= 0) return;
      event.substitutionDefenseEvaluated = true;
      if (typeof options.canPrevent === 'function' &&
          !options.canPrevent(event, attackingSide, events)) return;
      const randomValue = Number(
        typeof options.random === 'function' ? options.random() : Math.random()
      );
      if (!Number.isFinite(randomValue) || randomValue >= preventionChance) return;
      const scorerId = event.scorerId ?? event.playerId;
      const scorerName = event.scorer || event.player || '';
      event.type = 'chance';
      event.player = scorerName;
      if (scorerId != null) event.playerId = scorerId;
      delete event.scorer;
      delete event.scorerId;
      delete event.assist;
      delete event.assistId;
      event.note = 'Cơ hội bị ngăn chặn sau khi đối thủ gia cố phòng ngự bằng thay người';
      event.preventedBySubstitution = true;
      event.substitutionImpactEvaluated = true;
    });

    events.forEach(event => {
      if (options.conversionEnabled === false ||
          !event || event.type !== 'chance' || event.set ||
          event.substitutionImpactApplied || event.substitutionImpactEvaluated) return;
      const side = sideOf(event.team);
      if (!side) return;
      const minute = Number(event.minute) || 0;
      const ownAttack = impacts[side]
        .filter(item => item.minute <= minute)
        .reduce((total, item) => total + item.attack, 0);
      const opponent = side === 'home' ? 'away' : 'home';
      const opponentDefense = impacts[opponent]
        .filter(item => item.minute <= minute)
        .reduce((total, item) => total + item.defense, 0);
      const netImpact = ownAttack - opponentDefense;
      const conversionChance = clamp(netImpact, 0, 0.10);
      event.substitutionImpactEvaluated = true;
      if (conversionChance <= 0) return;
      const randomValue = Number(
        typeof options.random === 'function' ? options.random() : Math.random()
      );
      if (!Number.isFinite(randomValue) || randomValue >= conversionChance) return;
      const scorerId = event.playerId ?? event.scorerId;
      if (scorerId == null) return;
      const player = playersBySide[side].get(String(scorerId));
      if (typeof options.canScore === 'function' &&
          !options.canScore(scorerId, player, event, side, events)) return;
      const scorerName = player?.name || event.player || '';
      if (!scorerName) return;
      event.type = 'goal';
      event.player = scorerName;
      event.scorer = scorerName;
      event.scorerId = scorerId;
      event.note = 'Cơ hội được chuyển hóa sau tác động của những điều chỉnh nhân sự';
      event.substitutionImpactApplied = true;
      event.substitutionImpact = Number(conversionChance.toFixed(4));
      converted++;
    });
    return converted;
  }

  function sortTimelineEvents(events) {
    return (Array.isArray(events) ? events : [])
      .map((event, index) => ({ event, index }))
      .sort((a, b) =>
        (Number(a.event?.minute) || 0) - (Number(b.event?.minute) || 0) ||
        a.index - b.index
      )
      .map(entry => entry.event);
  }

  function activePlayersAt(sideResult, minute, moment = 'after') {
    const timeline = Array.isArray(sideResult?.lineupTimeline) ? sideResult.lineupTimeline : [];
    if (!timeline.length) {
      return Array.isArray(sideResult?.activePlayers)
        ? [...sideResult.activePlayers]
        : Array.isArray(sideResult?.starters) ? [...sideResult.starters] : [];
    }
    const target = Math.max(0, Number(minute) || 0);
    let selected = timeline[0];
    for (const entry of timeline) {
      const at = Number(entry?.minute) || 0;
      if (at < target) {
        selected = entry;
        continue;
      }
      if (at > target || moment === 'before') break;
      selected = entry;
    }
    return Array.isArray(selected?.players) ? [...selected.players] : [];
  }

  function defaultTimelineActor(players, event) {
    const roleScore = player => {
      const position = String(player?.position || '').split('/')[0].trim().toUpperCase();
      const attack = ({ ST: 5, CF: 4.8, SS: 4.6, LW: 4.5, RW: 4.5, CAM: 3.9,
        LM: 3.4, RM: 3.4, CM: 2.8, CDM: 2.2, LB: 1.3, RB: 1.3, CB: 0.8,
        LCB: 0.8, RCB: 0.8, GK: -100 })[position] ?? 1;
      return attack + Number(player?.ovr || 0) * 0.025;
    };
    return [...(players || [])]
      .filter(player => player && !/^GK/i.test(String(player.position || '')))
      .sort((a, b) => roleScore(b) - roleScore(a) ||
        String(a.id).localeCompare(String(b.id)))[0] || null;
  }

  function reconcileTimelineActors(events, options = {}) {
    const home = options.home || null;
    const away = options.away || null;
    const homeTeam = options.homeTeam ?? 'home';
    const awayTeam = options.awayTeam ?? 'away';
    const sideFor = team => team === 'home' || team === homeTeam ? 'home'
      : team === 'away' || team === awayTeam ? 'away' : null;
    const resultFor = side => side === 'home' ? home : side === 'away' ? away : null;
    const allPlayers = sideResult => [
      ...(Array.isArray(sideResult?.starters) ? sideResult.starters : []),
      ...(Array.isArray(sideResult?.bench) ? sideResult.bench : [])
    ];
    const output = [];
    let droppedOffPitch = 0;
    let reassignedActors = 0;
    const ordered = sortTimelineEvents(events);

    ordered.forEach(event => {
      if (!event || typeof event !== 'object') return;
      const side = sideFor(event.team);
      const sideResult = resultFor(side);
      if (!sideResult) {
        output.push(event);
        return;
      }
      if (event.type === 'substitution') {
        const before = activePlayersAt(sideResult, event.minute, 'before');
        const after = activePlayersAt(sideResult, event.minute, 'after');
        const outgoingActive = before.some(player =>
          String(player?.id) === String(event.playerOffId ?? '')
        );
        const incomingActive = after.some(player =>
          String(player?.id) === String(event.playerOnId ?? event.playerId ?? '')
        );
        if (outgoingActive && incomingActive) output.push(event);
        else droppedOffPitch++;
        return;
      }

      const moment = ['red', 'yellow', 'injury', 'foul'].includes(event.type) ? 'before' : 'after';
      const active = activePlayersAt(sideResult, event.minute, moment);
      const actorId = event.type === 'goal'
        ? (event.scorerId ?? event.playerId)
        : (event.playerId ?? event.scorerId);
      let actor = actorId == null ? null : active.find(player =>
        String(player?.id) === String(actorId)
      ) || null;

      if (event.type === 'trait') {
        if (!actor || !event.traitName || actor.trait !== event.traitName) {
          droppedOffPitch++;
          return;
        }
      } else if (actorId != null && !actor) {
        if (!['goal', 'chance', 'penmiss'].includes(event.type)) {
          droppedOffPitch++;
          return;
        }
        const choose = typeof options.chooseGoalScorer === 'function'
          ? options.chooseGoalScorer : defaultTimelineActor;
        actor = choose(active, event, side);
        if (!actor || actor.id == null) {
          droppedOffPitch++;
          return;
        }
        event.player = actor.name || event.player || '';
        event.playerId = actor.id;
        if (event.type === 'goal') {
          event.scorer = actor.name || event.scorer || '';
          event.scorerId = actor.id;
          event.traitName = null;
          event.traitDesc = null;
          event.assist = null;
          event.assistId = null;
        }
        reassignedActors++;
      }

      if (event.type === 'goal' && event.traitName &&
          (!actor || actor.trait !== event.traitName)) {
        event.traitName = null;
        event.traitDesc = null;
      }

      if (event.type === 'goal' && event.assistId != null) {
        const assister = active.find(player => String(player?.id) === String(event.assistId));
        if (!assister || String(assister.id) === String(event.scorerId ?? event.playerId)) {
          event.assist = null;
          event.assistId = null;
        }
      }
      output.push(event);
    });

    return {
      events: sortTimelineEvents(output),
      droppedOffPitch,
      reassignedActors
    };
  }

  function applyChronologicalMatchImpact(events, options = {}) {
    const home = options.home || null;
    const away = options.away || null;
    const homeTeam = options.homeTeam ?? 'home';
    const awayTeam = options.awayTeam ?? 'away';
    const randomSource = typeof options.random === 'function' ? options.random : Math.random;
    const random = () => {
      const value = Number(randomSource());
      return Number.isFinite(value) ? Math.max(0, Math.min(0.999999999, value)) : 0;
    };
    const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
    const sideFor = team => team === 'home' || team === homeTeam ? 'home'
      : team === 'away' || team === awayTeam ? 'away' : null;
    const resultFor = side => side === 'home' ? home : side === 'away' ? away : null;
    const strength = (players, side, kind) => {
      const callback = kind === 'defense'
        ? (options.getDefensiveStrength || options.getTeamStrength)
        : (options.getAttackStrength || options.getTeamStrength);
      if (typeof callback === 'function') {
        const value = Number(callback(players, side));
        if (Number.isFinite(value)) return value;
      }
      const squad = Array.isArray(players) ? players : [];
      return squad.length ? squad.reduce((sum, player) =>
        sum + Number(player?.ovr || 0), 0) / squad.length : 0;
    };
    const strengthCache = new Map();
    const strengthAt = (side, minute, kind) => {
      const result = resultFor(side);
      const active = activePlayersAt(result, minute, 'after');
      const key = side + ':' + String(minute) + ':' + kind;
      if (!strengthCache.has(key)) strengthCache.set(key, strength(active, side, kind));
      return strengthCache.get(key);
    };
    const baseline = {
      home: {
        attack: strength(Array.isArray(home?.starters) ? home.starters : [], 'home', 'attack'),
        defense: strength(Array.isArray(home?.starters) ? home.starters : [], 'home', 'defense')
      },
      away: {
        attack: strength(Array.isArray(away?.starters) ? away.starters : [], 'away', 'attack'),
        defense: strength(Array.isArray(away?.starters) ? away.starters : [], 'away', 'defense')
      }
    };

    const reconciled = reconcileTimelineActors(events, {
      home, away, homeTeam, awayTeam,
      chooseGoalScorer: options.chooseGoalScorer
    });
    const output = reconciled.events;
    let converted = 0;
    let prevented = 0;
    let generatedChances = 0;

    // Create at most one new attacking opportunity per side. Its scorer must
    // still be on the pitch at the generated minute, not merely have entered.
    if (options.generateAttackingChances === true) {
      const created = { home: 0, away: 0 };
      const substitutions = output.filter(event =>
        event && event.type === 'substitution' && event.tacticalIntent === 'attack'
      );
      substitutions.forEach(event => {
        const side = sideFor(event.team);
        if (!side || created[side] >= 1) return;
        const minute = Number(event.minute) || 0;
        const incomingId = event.playerOnId ?? event.playerId;
        const incoming = activePlayersAt(resultFor(side), minute, 'after')
          .find(player => String(player?.id) === String(incomingId));
        if (!incoming) return;
        const currentStrength = strengthAt(side, Math.min(Number(options.maxMinute) || 90, minute + 1), 'attack');
        const improvement = currentStrength - baseline[side].attack;
        const chanceProbability = clamp(improvement * 0.012, 0, 0.10);
        if (chanceProbability <= 0 || random() >= chanceProbability) return;
        const nextExit = output
          .filter(other => other && sideFor(other.team) === side && Number(other.minute) > minute)
          .filter(other =>
            (other.type === 'substitution' &&
              String(other.playerOffId ?? '') === String(incomingId)) ||
            ((other.type === 'injury' || other.type === 'red') &&
              String(other.playerId ?? other.scorerId ?? '') === String(incomingId))
          )
          .reduce((next, other) => Math.min(next, Number(other.minute) || next), Number(options.maxMinute) || 90);
        const lastMinute = Math.min(Number(options.maxMinute) || 90, nextExit - 1);
        if (lastMinute <= minute) return;
        const generatedMinute = minute + 1 + Math.floor(random() * (lastMinute - minute));
        const active = activePlayersAt(resultFor(side), generatedMinute, 'after');
        const scorer = active.find(player => String(player?.id) === String(incomingId));
        if (!scorer) return;
        output.push({
          minute: generatedMinute,
          team: event.team,
          type: 'chance',
          player: scorer.name || event.playerOn || 'Cầu thủ vào sân',
          playerId: scorer.id,
          note: 'Tạo cơ hội theo sức mạnh đội hình sau thay người',
          createdBySubstitution: true
        });
        created[side]++;
        generatedChances++;
      });
    }

    // Resolve every goal/chance using the active XI at that exact minute.
    // The power swing is measured against the starting XI, not accumulated
    // once per substitution, so a player who later leaves stops contributing.
    output.forEach(event => {
      if (!event || event.set || event.substitutionImpactEvaluated) return;
      const side = sideFor(event.team);
      if (!side) return;
      const minute = Number(event.minute) || 0;
      const opponent = side === 'home' ? 'away' : 'home';
      const ownDelta = strengthAt(side, minute, 'attack') - baseline[side].attack;
      const opponentDelta = strengthAt(opponent, minute, 'defense') - baseline[opponent].defense;
      if (event.type === 'chance') {
        const conversionChance = clamp((ownDelta - opponentDelta) * 0.008, 0, 0.08);
        event.substitutionImpactEvaluated = true;
        if (conversionChance <= 0 || random() >= conversionChance) return;
        const active = activePlayersAt(resultFor(side), minute, 'after');
        const currentActor = active.find(player =>
          String(player?.id) === String(event.playerId ?? event.scorerId ?? '')
        );
        const scorer = currentActor || (typeof options.chooseGoalScorer === 'function'
          ? options.chooseGoalScorer(active, event, side) : defaultTimelineActor(active, event));
        if (!scorer || scorer.id == null) return;
        if (typeof options.canScore === 'function' &&
            !options.canScore(scorer.id, scorer, event, side, output)) return;
        event.type = 'goal';
        event.player = scorer.name || event.player || '';
        event.playerId = scorer.id;
        event.scorer = scorer.name || event.scorer || '';
        event.scorerId = scorer.id;
        event.assist = null;
        event.assistId = null;
        event.traitName = null;
        event.traitDesc = null;
        event.note = 'Cơ hội được chuyển hóa nhờ đội hình đang thi đấu';
        event.substitutionImpactApplied = true;
        event.substitutionImpact = Number(conversionChance.toFixed(4));
        converted++;
      } else if (event.type === 'goal') {
        const defendingDelta = strengthAt(opponent, minute, 'defense') - baseline[opponent].defense;
        const preventionChance = clamp(defendingDelta * 0.006, 0, 0.05);
        event.substitutionImpactEvaluated = true;
        if (preventionChance <= 0 ||
            (typeof options.canPrevent === 'function' && !options.canPrevent(event, side, output)) ||
            random() >= preventionChance) return;
        event.type = 'chance';
        event.player = event.scorer || event.player || '';
        event.playerId = event.scorerId ?? event.playerId;
        delete event.scorer;
        delete event.scorerId;
        delete event.assist;
        delete event.assistId;
        event.note = 'Cơ hội bị cản phá bởi đội hình phòng ngự sau điều chỉnh nhân sự';
        event.preventedBySubstitution = true;
        event.substitutionImpactEvaluated = true;
        prevented++;
      }
    });

    return {
      events: sortTimelineEvents(output),
      converted,
      prevented,
      generatedChances,
      droppedOffPitch: reconciled.droppedOffPitch,
      reassignedActors: reconciled.reassignedActors
    };
  }

  root.FOOTMOTMatchEventEngine = Object.freeze({
    chooseCardSide,
    redCardProbabilities,
    buildRedCardTacticalState,
    applyRedCardTacticalEffects,
    enforceRedCardDiscipline,
    chooseGoalScorer,
    appendTraitHighlightEvents,
    applySubstitutionImpact,
    reconcileTimelineActors,
    applyChronologicalMatchImpact,
    spaceCardEvents
  });
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.FOOTMOTMatchEventEngine;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);


test('league and knockout match paths replay events through the chronological active-XI engine', () => {
 const fs=require('node:fs');
 const path=require('node:path');
 const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
 assert.ok((source.match(/applyChronologicalMatchImpact\(events/g)||[]).length>=2,
  'both league and knockout matches must use chronological lineup replay');
 assert.ok(source.includes('getAttackStrength: players => currentActiveLineupSkill(players, \'attack\')'));
 assert.ok(source.includes('getDefensiveStrength: players => currentActiveLineupSkill(players, \'defense\')'));
 assert.ok(source.includes('maxMinute: aet ? 120 : 90'));
});

test('active lineup history retains the extra-time substitution window', () => {
 const home=buildSide('timeline-et-home'),away=buildSide('timeline-et-away');
 const result=Squad.runSubstitutionEngine({
  events:[],
  home:side('home',home),away:side('away',away),
  duration:120,maxSubstitutions:6,maxWindows:4,
  random:()=>0.5
 });
 const timeline=result.sides.home.lineupTimeline;
 assert.ok(timeline.some(entry=>entry.minute===0&&entry.type==='kickoff'));
 assert.ok(timeline.every(entry=>Array.isArray(entry.players)));
 assert.equal(result.sides.home.substitutionWindows.length<=4,true);
 assert.equal(Squad.getActivePlayersAtMinute(result.sides.home,120).length,
  result.sides.home.activePlayers.length);
});
