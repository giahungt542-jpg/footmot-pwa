/* FOOTMOT phase-aware scoring adjustments.
 * Applies small, bounded scoring effects only after a substitution has changed
 * the active XI. Existing score generation remains the baseline; the phase
 * engine can upgrade/downgrade later chances using the players actually on pitch.
 */
(function (root) {
  'use strict';

  const idKey = player => player && player.id != null ? String(player.id) : '';
  const roleOf = player => String(player?.position || '').split('/')[0].trim().toUpperCase();
  const groupOf = player => {
    const role = roleOf(player);
    if (role === 'GK') return 'gk';
    if (/^(CB|LB|RB|LWB|RWB|LCB|RCB)$/.test(role)) return 'def';
    if (/^(CDM|CM|CAM|LM|RM)$/.test(role)) return 'mid';
    return 'fwd';
  };
  const weights = {
    attack: { gk: 0.08, def: 0.58, mid: 1.0, fwd: 1.32 },
    defence: { gk: 1.3, def: 1.2, mid: 0.94, fwd: 0.62 }
  };
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function weightedQuality(players, kind) {
    const pool = (Array.isArray(players) ? players : []).filter(Boolean);
    let total = 0, weightTotal = 0;
    pool.forEach(player => {
      const weight = weights[kind][groupOf(player)] || 0.8;
      total += clamp(Number(player.ovr) || 0, 0, 100) * weight;
      weightTotal += weight;
    });
    return weightTotal ? total / weightTotal : 0;
  }

  function sideMatches(event, side) {
    const team = String(event?.team ?? '');
    return team === String(side.eventKey ?? '') ||
      team === String(side.sideKey ?? '') ||
      team === String(side.teamName ?? '');
  }

  function eventPriority(event) {
    if (event?.type === 'yellow') return 0;
    if (event?.type === 'red' || event?.type === 'injury') return 1;
    if (event?.type === 'substitution') return 2;
    return 3;
  }

  function pickAttacker(players, random) {
    const pool = (Array.isArray(players) ? players : [])
      .filter(player => player && player.id != null && groupOf(player) !== 'gk');
    if (!pool.length) return null;
    const score = player => {
      const group = groupOf(player);
      const roleWeight = group === 'fwd' ? 4.6 : group === 'mid' ? 1.7 : 0.55;
      return roleWeight * (0.7 + clamp(Number(player.ovr) || 0, 0, 100) / 100);
    };
    // Sort by weight first so edge-case random values (such as exactly
    // zero in deterministic tests) still select the most credible attacker.
    pool.sort((a, b) => score(b) - score(a) || idKey(a).localeCompare(idKey(b)));
    const total = pool.reduce((sum, player) => sum + score(player), 0);
    let roll = random() * total;
    for (const player of pool) {
      roll -= score(player);
      if (roll <= 0) return player;
    }
    return pool[pool.length - 1];
  }

  function pickAssist(players, scorer, random) {
    const pool = (Array.isArray(players) ? players : [])
      .filter(player => player && player.id != null && idKey(player) !== idKey(scorer));
    if (!pool.length || random() >= 0.7) return null;
    return pickAttacker(pool, random);
  }

  function applySubstitutionImpact(events, options = {}) {
    if (!Array.isArray(events)) return [];
    const sides = [options.home, options.away].filter(Boolean).map(side => {
      const starters = Array.isArray(side.starters) ? [...side.starters] : [];
      const bench = Array.isArray(side.bench) ? [...side.bench] : [];
      return {
        sideKey: side.sideKey,
        eventKey: side.eventKey,
        teamName: side.teamName,
        starters,
        active: [...starters],
        players: new Map([...starters, ...bench].filter(player => player && player.id != null)
          .map(player => [idKey(player), player])),
        baseAttack: weightedQuality(starters, 'attack'),
        baseDefence: weightedQuality(starters, 'defence'),
        hadSubstitution: false,
        generatedChance: false
      };
    });
    if (sides.length !== 2) return events.map(event => ({ ...event }));

    const randomSource = typeof options.random === 'function' ? options.random : Math.random;
    const random = () => {
      const value = Number(randomSource());
      return Number.isFinite(value) ? clamp(value, 0, 0.999999999) : 0;
    };
    const output = events.map(event => ({ ...event }));
    const ordered = output.map((event, index) => ({ event, index }))
      .sort((a, b) =>
        Number(a.event?.minute || 0) - Number(b.event?.minute || 0) ||
        eventPriority(a.event) - eventPriority(b.event) ||
        a.index - b.index
      );
    const generated = [];

    const remove = (side, playerId) => {
      const key = playerId == null ? '' : String(playerId);
      const index = side.active.findIndex(player => idKey(player) === key);
      if (index >= 0) side.active.splice(index, 1);
    };
    const add = (side, playerId) => {
      const player = side.players.get(String(playerId ?? ''));
      if (player && !side.active.some(current => idKey(current) === idKey(player))) {
        side.active.push(player);
      }
    };
    const findSide = event => sides.find(side => sideMatches(event, side));
    const impactFor = side => {
      const opponent = sides.find(other => other !== side);
      const attackChange = weightedQuality(side.active, 'attack') - side.baseAttack;
      const defensiveChange = weightedQuality(opponent.active, 'defence') - opponent.baseDefence;
      // One OVR point in the relative attacking/defending balance is worth
      // 3.5% at most, capped to keep individual substitutions from dominating.
      return clamp((attackChange - defensiveChange) * 0.035, -0.12, 0.12);
    };

    ordered.forEach(({ event }) => {
      const side = findSide(event);
      if (!side) return;
      if (event.type === 'red' || event.type === 'injury') {
        remove(side, event.playerId ?? event.scorerId);
        return;
      }
      if (event.type === 'substitution') {
        remove(side, event.playerOffId);
        add(side, event.playerOnId);
        side.hadSubstitution = true;

        // A meaningful improvement can create one additional attacking
        // opportunity for the side. The chance is deliberately rare and
        // limited to one per team per match.
        const effect = impactFor(side);
        if (!side.generatedChance && effect >= 0.015 && side.active.length) {
          const creationChance = Math.min(0.30, effect * 2.5);
          if (random() < creationChance) {
            const attacker = pickAttacker(side.active, random);
            if (attacker) {
              const eventMinute = Math.max(1, Number(event.minute) || 1);
              const assist = pickAssist(side.active, attacker, random);
              const converted = random() < Math.min(0.14, 0.06 + effect * 0.5);
              generated.push({
                minute: eventMinute,
                team: event.team,
                type: converted ? 'goal' : 'chance',
                player: attacker.name || '',
                playerId: attacker.id,
                ...(converted ? {
                  scorer: attacker.name || '',
                  scorerId: attacker.id,
                  assist: assist?.name || null,
                  assistId: assist?.id ?? null
                } : {}),
                note: converted
                  ? 'Tình huống được tạo ra nhờ tác động tích cực từ thay người'
                  : 'Thay người giúp đội tạo thêm cơ hội tấn công',
                substitutionImpact: true
              });
              side.generatedChance = true;
            }
          }
        }
        return;
      }

      const eventMinute = Number(event.minute) || 0;
      // A match that reached extra time was level after 90 minutes in the
      // baseline simulation. Keep that regulation-time state stable; only
      // extra-time opportunities may be adjusted in an extra-time fixture.
      if (Number(options.duration) > 90 && eventMinute <= 90) return;
      if (!side.hadSubstitution || event.set || event.substitutionImpact) return;
      const effect = impactFor(side);
      if (event.type === 'chance' && effect > 0) {
        const conversionChance = Math.min(0.10, effect * 0.75);
        if (random() < conversionChance) {
          const scorer = pickAttacker(side.active, random);
          if (!scorer) return;
          const assist = pickAssist(side.active, scorer, random);
          event.type = 'goal';
          event.player = scorer.name || '';
          event.playerId = scorer.id;
          event.scorer = scorer.name || '';
          event.scorerId = scorer.id;
          event.assist = assist?.name || null;
          event.assistId = assist?.id ?? null;
          event.note = 'Cơ hội được chuyển hóa nhờ tác động tích cực từ thay người';
          event.substitutionImpact = true;
        }
      } else if (event.type === 'goal' && effect < 0) {
        const downgradeChance = Math.min(0.09, -effect * 0.60);
        if (random() < downgradeChance) {
          const attacker = pickAttacker(side.active, random);
          if (!attacker) return;
          event.type = 'chance';
          event.player = attacker.name || '';
          event.playerId = attacker.id;
          delete event.scorer;
          delete event.scorerId;
          delete event.assist;
          delete event.assistId;
          delete event.traitName;
          delete event.traitDesc;
          event.note = 'Cơ hội bị giảm chất lượng sau thay đổi đội hình';
          event.substitutionImpact = true;
        }
      }
    });

    return [...output, ...generated].sort((a, b) =>
      Number(a.minute || 0) - Number(b.minute || 0) ||
      eventPriority(a) - eventPriority(b)
    );
  }

  const api = Object.freeze({ weightedQuality, applySubstitutionImpact });
  root.FOOTMOTMatchPhaseEngine = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
