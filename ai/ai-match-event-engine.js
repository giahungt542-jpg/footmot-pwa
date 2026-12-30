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
      const id = event.scorerId || event.playerId;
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
      if (!event || (event.type !== 'red' && event.type !== 'injury') || !event.playerId) return;
      const minute = Number(event.minute);
      const old = firstOff.get(event.playerId);
      if (!old || minute < old.minute ||
          (minute === old.minute && event.type === 'red' && old.type !== 'red')) {
        firstOff.set(event.playerId, { minute, type: event.type, event });
      }
    });

    const cleaned = [];
    for (const event of events) {
      if (!event || typeof event !== 'object') continue;
      if (event.type === 'red' || event.type === 'injury') {
        const dismissal = firstOff.get(event.playerId);
        if (dismissal?.event === event) cleaned.push(event);
        continue;
      }

      const minute = Number(event.minute);
      const actorId = event.playerId || event.scorerId;
      const dismissal = actorId ? firstOff.get(actorId) : null;
      if (dismissal && minute >= dismissal.minute && !secondYellowEvents.has(event)) continue;

      if (event.type === 'goal' && event.assistId) {
        const assistOff = firstOff.get(event.assistId);
        if (assistOff && minute >= assistOff.minute) {
          event.assist = null;
          event.assistId = null;
        }
      }
      cleaned.push(event);
    }
    return cleaned;
  }

  root.FOOTMOTMatchEventEngine = Object.freeze({
    chooseCardSide,
    enforceRedCardDiscipline,
    chooseGoalScorer,
    spaceCardEvents
  });
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.FOOTMOTMatchEventEngine;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
