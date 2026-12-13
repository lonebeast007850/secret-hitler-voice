const { PHASES } = require('./gameEngine');

const BOT_NAMES = [
  'Otto', 'Greta', 'Klaus', 'Liesel', 'Hans',
  'Clara', 'Ernst', 'Hilda', 'Fritz', 'Marta',
];

function nextBotName(existingPlayers) {
  const used = new Set(existingPlayers.map((p) => p.name.toLowerCase()));
  for (const base of BOT_NAMES) {
    const candidate = `${base} [Bot]`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return `Delegate ${existingPlayers.length + 1} [Bot]`;
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function stepBots(room) {
  if (room.phase === PHASES.LOBBY || room.phase === PHASES.GAME_OVER || room.phase === PHASES.VOTE_REVEAL) {
    return false;
  }

  // Debate / End Term phase: bots post realistic claims, then bot President ends term cleanly
  if (room.phase === PHASES.TERM_END && room.currentTermRecord) {
    const term = room.currentTermRecord;
    const pres = room.getPlayer(term.presidentId);
    const chanc = room.getPlayer(term.chancellorId);

    if (pres && pres.isBot && !term.presClaim) {
      const claim = term.outcome === 'liberal' ? pickRandom(['2F1L', '1F2L']) : pickRandom(['3F', '2F1L']);
      room.submitClaim(pres.id, claim);
      return true;
    }
    if (chanc && chanc.isBot && !term.chancClaim) {
      const claim = term.outcome === 'liberal' ? pickRandom(['1F1L', '2L']) : pickRandom(['2F', '1F1L']);
      room.submitClaim(chanc.id, claim);
      return true;
    }
    if (pres && pres.isBot) {
      room.endTerm(pres.id);
      return true;
    }
    return false;
  }

  if (room.phase === PHASES.VOTING) {
    const pendingBot = room.players.find((p) => p.isBot && p.alive && !room.votes[p.id]);
    if (!pendingBot) return false;

    const pres = room.getCurrentPresident();
    const cand = room.getPlayer(room.chancellorCandidateId);

    let jaProb = 0.65;
    if (room.electionTracker >= 2) jaProb = 0.85;
    if (pendingBot.role === 'fascist') {
      if (cand && cand.role === 'hitler' && room.fascistPolicies >= 3) jaProb = 0.98;
      else if (cand && cand.party === 'fascist') jaProb = 0.8;
      else jaProb = 0.45;
    } else if (pendingBot.role === 'hitler') {
      jaProb = cand && cand.id === pendingBot.id ? 0.95 : 0.65;
    } else {
      if (pres && pres.id === pendingBot.id) jaProb = 0.95;
      if (cand && cand.confirmedNotHitler) jaProb = 0.8;
      const myInv = room.investigationHistory[pendingBot.id] || [];
      const foundFascist = cand && myInv.some((r) => r.targetId === cand.id && r.party === 'fascist');
      if (foundFascist) jaProb = 0.05;
    }

    room.castVote(pendingBot.id, Math.random() < jaProb ? 'JA' : 'NEIN');
    return true;
  }

  const pres = room.getCurrentPresident();
  const chanc = room.getPlayer(room.chancellorId);

  if (room.phase === PHASES.NOMINATE_CHANCELLOR && pres && pres.isBot) {
    const eligible = room.getEligibleChancellorIds();
    if (!eligible.length) return false;
    let targetId = pickRandom(eligible);

    if (pres.role === 'fascist' && room.fascistPolicies >= 3) {
      const hitler = room.players.find((p) => p.role === 'hitler' && eligible.includes(p.id));
      if (hitler) targetId = hitler.id;
    } else if (pres.role === 'liberal') {
      const safe = eligible.filter((id) => {
        const myInv = room.investigationHistory[pres.id] || [];
        return !myInv.some((r) => r.targetId === id && r.party === 'fascist');
      });
      if (safe.length) targetId = pickRandom(safe);
    }

    room.nominateChancellor(pres.id, targetId);
    return true;
  }

  if (room.phase === PHASES.LEGISLATIVE_PRESIDENT && pres && pres.isBot) {
    const hand = room.presidentHand;
    let discardIdx = 0;
    if (pres.party === 'liberal') {
      const fIdx = hand.indexOf('fascist');
      discardIdx = fIdx !== -1 ? fIdx : 0;
    } else {
      const lIdx = hand.indexOf('liberal');
      discardIdx = lIdx !== -1 ? lIdx : 0;
    }
    room.presidentDiscard(pres.id, discardIdx);
    return true;
  }

  if (room.phase === PHASES.LEGISLATIVE_CHANCELLOR && chanc && chanc.isBot) {
    const hand = room.chancellorHand;
    if (
      room.fascistPolicies >= 5 &&
      !room.vetoRejectedThisTurn &&
      chanc.party === 'liberal' &&
      hand.every((c) => c === 'fascist')
    ) {
      room.proposeVeto(chanc.id);
      return true;
    }

    let enactIdx = 0;
    if (chanc.party === 'liberal') {
      const lIdx = hand.indexOf('liberal');
      enactIdx = lIdx !== -1 ? lIdx : 0;
    } else {
      const fIdx = hand.indexOf('fascist');
      enactIdx = fIdx !== -1 ? fIdx : 0;
    }
    room.chancellorEnact(chanc.id, enactIdx);
    return true;
  }

  if (room.phase === PHASES.VETO_CONFIRM && pres && pres.isBot) {
    room.respondVeto(pres.id, pres.party === 'liberal');
    return true;
  }

  if (room.phase === PHASES.EXECUTIVE_PEEK && pres && pres.isBot) {
    room.finishPolicyPeek(pres.id);
    return true;
  }

  if (room.phase === PHASES.EXECUTIVE_INVESTIGATE && pres && pres.isBot) {
    const eligible = room.getEligibleInvestigateIds();
    if (!eligible.length) return false;
    room.investigatePlayer(pres.id, pickRandom(eligible));
    return true;
  }

  if (room.phase === PHASES.EXECUTIVE_INVESTIGATE_RESULT && pres && pres.isBot) {
    room.finishInvestigation(pres.id);
    return true;
  }

  if (room.phase === PHASES.EXECUTIVE_SPECIAL_ELECTION && pres && pres.isBot) {
    const eligible = room.getEligibleSpecialElectionIds();
    if (!eligible.length) return false;
    room.callSpecialElection(pres.id, pickRandom(eligible));
    return true;
  }

  if (room.phase === PHASES.EXECUTIVE_EXECUTE && pres && pres.isBot) {
    const eligible = room.getEligibleExecuteIds();
    if (!eligible.length) return false;
    let targetId = pickRandom(eligible);
    if (pres.party === 'fascist') {
      const liberals = eligible.filter((id) => {
        const p = room.getPlayer(id);
        return p && p.party === 'liberal';
      });
      if (liberals.length) targetId = pickRandom(liberals);
    } else {
      const myInv = room.investigationHistory[pres.id] || [];
      const knownFascist = eligible.find((id) =>
        myInv.some((r) => r.targetId === id && r.party === 'fascist')
      );
      if (knownFascist) targetId = knownFascist;
    }
    room.executePlayer(pres.id, targetId);
    return true;
  }

  return false;
}

module.exports = {
  nextBotName,
  stepBots,
};
