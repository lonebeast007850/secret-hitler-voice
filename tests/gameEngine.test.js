const assert = require('assert');
const { PHASES, SecretHitlerRoom, detectClaimConflict } = require('../src/gameEngine');

function makeRoom(count, manualEndTerm = false) {
  const room = new SecretHitlerRoom('TEST1');
  room.settings.shuffleSeats = false;
  room.settings.manualEndTerm = manualEndTerm;
  for (let i = 0; i < count; i += 1) {
    room.addPlayer({ name: `P${i + 1}`, socketId: `sock_${i + 1}` });
  }
  room.startGame(room.players[0].id);
  return room;
}

function runElection(room, targetId, votesMap) {
  const pres = room.getCurrentPresident();
  room.nominateChancellor(pres.id, targetId);
  for (const p of room.getAlivePlayers()) {
    const v = votesMap ? votesMap[p.id] || 'JA' : 'JA';
    room.castVote(p.id, v);
  }
  assert.strictEqual(room.phase, PHASES.VOTE_REVEAL);
  room.resolveVoteReveal();
}

function testRoleDistributionAndSecretFiltering() {
  // 5 players: Hitler knows Fascist
  const r5 = makeRoom(5);
  const liberals5 = r5.players.filter((p) => p.role === 'liberal');
  const fascists5 = r5.players.filter((p) => p.role === 'fascist');
  const hitler5 = r5.players.find((p) => p.role === 'hitler');
  assert.strictEqual(liberals5.length, 3);
  assert.strictEqual(fascists5.length, 1);
  assert.ok(hitler5);

  const hitlerView5 = r5.getViewFor(hitler5.id);
  assert.strictEqual(hitlerView5.private.knownTeammates.length, 1);
  assert.strictEqual(hitlerView5.private.knownTeammates[0].id, fascists5[0].id);

  const libView5 = r5.getViewFor(liberals5[0].id);
  assert.strictEqual(libView5.private.knownTeammates.length, 0);
  const leakedRoles = libView5.players.filter((p) => p.id !== liberals5[0].id && p.visibleRole !== null);
  assert.strictEqual(leakedRoles.length, 0, 'Liberal must NEVER see another player role');

  // 7 players: Hitler does NOT know Fascists; Fascists know each other + Hitler
  const r7 = makeRoom(7);
  const fascists7 = r7.players.filter((p) => p.role === 'fascist');
  const hitler7 = r7.players.find((p) => p.role === 'hitler');
  assert.strictEqual(fascists7.length, 2);

  const hitlerView7 = r7.getViewFor(hitler7.id);
  assert.strictEqual(hitlerView7.private.knownTeammates.length, 0, 'In 7+ player game, Hitler must NOT see fascists');

  const fascistView7 = r7.getViewFor(fascists7[0].id);
  assert.strictEqual(fascistView7.private.knownTeammates.length, 2, 'Fascist must see other fascist + Hitler');
  console.log('✓ Role distribution & strict secret visibility passed');
}

function testTermLimitsAndChaos() {
  const r7 = makeRoom(7);
  r7.regularPresidentIndex = 0;
  r7.presidentIndex = 0;

  // Elect P1 + P2
  runElection(r7, r7.players[1].id);
  assert.strictEqual(r7.phase, PHASES.LEGISLATIVE_PRESIDENT);
  // Ensure P1 sees 3 cards, P2 sees none
  assert.strictEqual(r7.getViewFor(r7.players[0].id).private.presidentHand.length, 3);
  assert.strictEqual(r7.getViewFor(r7.players[1].id).private.presidentHand, null);

  // Force liberal policy so no executive power interrupts
  r7.presidentHand = ['liberal', 'liberal', 'fascist'];
  r7.presidentDiscard(r7.players[0].id, 2);
  r7.chancellorEnact(r7.players[1].id, 0);
  assert.strictEqual(r7.liberalPolicies, 1);

  // Next president is P2; P1 (prev Pres) and P2 (prev Chanc, also current Pres) must be ineligible (>5 alive)
  assert.strictEqual(r7.getCurrentPresident().id, r7.players[1].id);
  const eligible = r7.getEligibleChancellorIds();
  assert.ok(!eligible.includes(r7.players[0].id), 'Prev President must be term-limited with >5 alive');
  assert.ok(!eligible.includes(r7.players[1].id), 'Self cannot be nominated');

  // Now fail 3 elections in a row -> Chaos!
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const pres = r7.getCurrentPresident();
    const candId = r7.getEligibleChancellorIds()[0];
    const votes = {};
    r7.getAlivePlayers().forEach((p, idx) => {
      // 3 JA, 4 NEIN -> fails (and test tie: 3-3 fails too)
      votes[p.id] = idx < 3 ? 'JA' : 'NEIN';
    });
    if (attempt === 2) {
      r7.drawPile = ['fascist', 'liberal', 'liberal'];
    }
    runElection(r7, candId, votes);
  }

  assert.strictEqual(r7.electionTracker, 0, 'Chaos resets election tracker');
  assert.strictEqual(r7.fascistPolicies, 1, 'Chaos enacted top fascist policy');
  assert.strictEqual(r7.lastElectedPresidentId, null, 'Chaos clears term limits');
  assert.strictEqual(r7.lastElectedChancellorId, null, 'Chaos clears term limits');
  assert.strictEqual(r7.phase, PHASES.NOMINATE_CHANCELLOR, 'Chaos does not trigger executive powers');
  console.log('✓ Term limits (>5 alive) & 3-fail Chaos passed');
}

function test5PlayerTermLimitsAndPolicyPeek() {
  const r5 = makeRoom(5);
  r5.regularPresidentIndex = 0;
  r5.presidentIndex = 0;

  // Enact 2 fascist policies, then check 3rd triggers Policy Peek
  r5.fascistPolicies = 2;
  r5.lastElectedPresidentId = r5.players[3].id;
  r5.lastElectedChancellorId = r5.players[4].id;

  // With 5 alive players, previous President (P4) MUST be eligible, prev Chancellor (P5) ineligible
  const eligible5 = r5.getEligibleChancellorIds();
  assert.ok(eligible5.includes(r5.players[3].id), 'In 5-player game, prev President IS eligible');
  assert.ok(!eligible5.includes(r5.players[4].id), 'Prev Chancellor is still ineligible');

  runElection(r5, r5.players[1].id);
  r5.presidentHand = ['fascist', 'fascist', 'fascist'];
  r5.presidentDiscard(r5.players[0].id, 0);
  r5.chancellorEnact(r5.players[1].id, 0);

  assert.strictEqual(r5.fascistPolicies, 3);
  assert.strictEqual(r5.phase, PHASES.EXECUTIVE_PEEK);
  assert.strictEqual(r5.getViewFor(r5.players[0].id).private.peekCards.length, 3);
  assert.strictEqual(r5.getViewFor(r5.players[1].id).private.peekCards, null, 'Only President sees peek cards');
  r5.finishPolicyPeek(r5.players[0].id);
  assert.strictEqual(r5.phase, PHASES.NOMINATE_CHANCELLOR);
  console.log('✓ 5-player term limits & private Policy Peek passed');
}

function testSpecialElectionAndInvestigateAndExecution() {
  const r7 = makeRoom(7);
  r7.regularPresidentIndex = 1; // P2
  r7.presidentIndex = 1;
  r7.fascistPolicies = 1;

  // 2nd fascist policy in 7-player -> Investigate Loyalty
  runElection(r7, r7.players[2].id);
  r7.presidentHand = ['fascist', 'fascist', 'liberal'];
  r7.presidentDiscard(r7.players[1].id, 2);
  r7.chancellorEnact(r7.players[2].id, 0);
  assert.strictEqual(r7.phase, PHASES.EXECUTIVE_INVESTIGATE);

  const hitler = r7.players.find((p) => p.role === 'hitler' && p.id !== r7.players[1].id) || r7.players[4];
  r7.investigatePlayer(r7.players[1].id, hitler.id);
  assert.strictEqual(r7.phase, PHASES.EXECUTIVE_INVESTIGATE_RESULT);

  const presView = r7.getViewFor(r7.players[1].id);
  assert.strictEqual(presView.private.pendingInvestigation.party, hitler.party);
  assert.strictEqual(presView.private.pendingInvestigation.role, undefined, 'Investigation only shows party, never exact role');
  const otherView = r7.getViewFor(r7.players[2].id);
  assert.strictEqual(otherView.private.pendingInvestigation, null);

  r7.finishInvestigation(r7.players[1].id);
  assert.strictEqual(r7.getCurrentPresident().id, r7.players[2].id); // P3

  // 3rd fascist policy -> Special Election! P3 picks P6; after P6 turn, presidency MUST return to P4!
  r7.fascistPolicies = 2;
  // Make sure nominated chancellor isn't Hitler so game doesn't end on election
  const nonHitler = r7.players.find((p) => p.role !== 'hitler' && r7.getEligibleChancellorIds().includes(p.id));
  runElection(r7, nonHitler.id);
  r7.presidentHand = ['fascist', 'fascist', 'fascist'];
  r7.presidentDiscard(r7.players[2].id, 0);
  r7.chancellorEnact(nonHitler.id, 0);
  assert.strictEqual(r7.phase, PHASES.EXECUTIVE_SPECIAL_ELECTION);

  r7.callSpecialElection(r7.players[2].id, r7.players[5].id); // P6
  assert.strictEqual(r7.getCurrentPresident().id, r7.players[5].id);
  assert.strictEqual(r7.isSpecialElection, true);

  // Fail P6's election -> next president MUST be P4 (index 3), NOT P7 (index 6)!
  const failVotes = {};
  r7.getAlivePlayers().forEach((p) => { failVotes[p.id] = 'NEIN'; });
  runElection(r7, r7.getEligibleChancellorIds()[0], failVotes);
  assert.strictEqual(r7.getCurrentPresident().id, r7.players[3].id, 'After Special Election, order must resume after original President!');

  // 4th fascist policy -> Execution! Test executing non-Hitler (auto-muted) then Hitler (Liberal win!)
  const nonHitlerCand = r7.players.find((p) => p.role !== 'hitler' && r7.getEligibleChancellorIds().includes(p.id));
  runElection(r7, nonHitlerCand.id);
  assert.strictEqual(nonHitlerCand.confirmedNotHitler, true, 'Non-Hitler Chancellor at >=3 fascist policies is confirmed not Hitler');
  r7.presidentHand = ['fascist', 'fascist', 'fascist'];
  r7.presidentDiscard(r7.players[3].id, 0);
  r7.chancellorEnact(nonHitlerCand.id, 0);
  assert.strictEqual(r7.phase, PHASES.EXECUTIVE_EXECUTE);

  const nonHitlerTarget = r7.players.find((p) => p.role !== 'hitler' && p.id !== r7.players[3].id && p.alive);
  r7.executePlayer(r7.players[3].id, nonHitlerTarget.id);
  assert.strictEqual(nonHitlerTarget.alive, false);
  assert.strictEqual(r7.getViewFor(nonHitlerTarget.id).private.forceMuted, true, 'Dead player auto-muted when setting enabled');
  assert.strictEqual(r7.phase, PHASES.NOMINATE_CHANCELLOR);

  // Now 5th fascist policy -> Veto unlocked + Execution of Hitler!
  const pres5 = r7.getCurrentPresident();
  const cand5 = r7.players.find((p) => p.role !== 'hitler' && r7.getEligibleChancellorIds().includes(p.id));
  runElection(r7, cand5.id);
  r7.presidentHand = ['fascist', 'fascist', 'fascist'];
  r7.presidentDiscard(pres5.id, 0);
  r7.chancellorEnact(cand5.id, 0);
  assert.strictEqual(r7.phase, PHASES.EXECUTIVE_EXECUTE);

  const hitlerTarget = r7.players.find((p) => p.role === 'hitler');
  if (hitlerTarget.id !== pres5.id) {
    r7.executePlayer(pres5.id, hitlerTarget.id);
    assert.strictEqual(r7.phase, PHASES.GAME_OVER);
    assert.strictEqual(r7.winner, 'liberal');
  }
  console.log('✓ Investigate Loyalty, Special Election rotation, Execution & Auto-Mute passed');
}

function testVetoAndHitlerChancellorWin() {
  const r5 = makeRoom(5);
  r5.regularPresidentIndex = 0;
  r5.presidentIndex = 0;
  r5.fascistPolicies = 5;

  // Test Veto rejection then approval
  const nonHitler = r5.players.find((p) => p.role !== 'hitler' && p.id !== r5.players[0].id);
  runElection(r5, nonHitler.id);
  r5.presidentHand = ['fascist', 'fascist', 'liberal'];
  r5.presidentDiscard(r5.players[0].id, 2); // leaves 2 fascist for chancellor
  assert.strictEqual(r5.getViewFor(nonHitler.id).private.canProposeVeto, true);

  r5.proposeVeto(nonHitler.id);
  assert.strictEqual(r5.phase, PHASES.VETO_CONFIRM);
  r5.respondVeto(r5.players[0].id, false); // reject
  assert.strictEqual(r5.phase, PHASES.LEGISLATIVE_CHANCELLOR);
  assert.strictEqual(r5.getViewFor(nonHitler.id).private.canProposeVeto, false, 'Cannot propose veto twice in one session');

  // Test Veto approval on a fresh room
  const r5b = makeRoom(5);
  r5b.regularPresidentIndex = 0;
  r5b.presidentIndex = 0;
  r5b.fascistPolicies = 5;
  const nonHitlerB = r5b.players.find((p) => p.role !== 'hitler' && p.id !== r5b.players[0].id);
  runElection(r5b, nonHitlerB.id);
  r5b.presidentHand = ['fascist', 'fascist', 'fascist'];
  r5b.presidentDiscard(r5b.players[0].id, 0);
  r5b.proposeVeto(nonHitlerB.id);
  r5b.respondVeto(r5b.players[0].id, true);
  assert.strictEqual(r5b.electionTracker, 1);
  assert.strictEqual(r5b.phase, PHASES.NOMINATE_CHANCELLOR);

  // Test Hitler elected Chancellor at >=3 fascist policies -> instant Fascist win
  const r5c = makeRoom(5);
  r5c.fascistPolicies = 3;
  const hitler = r5c.players.find((p) => p.role === 'hitler');
  const otherPresIdx = r5c.players.findIndex((p) => p.id !== hitler.id);
  r5c.regularPresidentIndex = otherPresIdx;
  r5c.presidentIndex = otherPresIdx;
  runElection(r5c, hitler.id);
  assert.strictEqual(r5c.phase, PHASES.GAME_OVER);
  assert.strictEqual(r5c.winner, 'fascist');
  console.log('✓ Veto power & Hitler Chancellor instant-win passed');
}

function testDebateClaimsConflictAndHistory() {
  const r5 = makeRoom(5, true);
  r5.regularPresidentIndex = 0;
  r5.presidentIndex = 0;
  r5.setPlayerAvatar(r5.players[0].id, 7);
  assert.strictEqual(r5.players[0].avatarId, 7);

  runElection(r5, r5.players[1].id);
  r5.presidentHand = ['fascist', 'liberal', 'liberal'];
  r5.presidentDiscard(r5.players[0].id, 1);
  r5.chancellorEnact(r5.players[1].id, 0); // fascist enacted

  // With manualEndTerm=true, enters TERM_END debate phase instead of instantly advancing
  assert.strictEqual(r5.phase, PHASES.TERM_END);
  assert.strictEqual(r5.roundHistory.length, 1);
  assert.strictEqual(r5.roundHistory[0].outcome, 'fascist');

  // President claims 1F2L, Chancellor claims 2F -> Mathematical CONFLICT!
  r5.submitClaim(r5.players[0].id, '1F2L');
  assert.strictEqual(r5.currentTermRecord.claimConflict, false);
  r5.submitClaim(r5.players[1].id, '2F');
  assert.strictEqual(r5.currentTermRecord.claimConflict, true, '1F2L vs 2F must trigger conflict detector!');
  assert.strictEqual(detectClaimConflict('2F1L', '1F1L', 'fascist'), false);
  assert.strictEqual(detectClaimConflict('3F', '1F1L', 'fascist'), true);

  const view = r5.getViewFor(r5.players[0].id);
  assert.strictEqual(view.unenactedPolicies.liberal, 6);
  assert.strictEqual(view.unenactedPolicies.fascist, 10);
  assert.strictEqual(view.roleBreakdown.liberals, 3);

  r5.endTerm(r5.players[0].id);
  assert.strictEqual(r5.phase, PHASES.NOMINATE_CHANCELLOR);
  assert.strictEqual(r5.getCurrentPresident().id, r5.players[1].id);
  console.log('✓ Debate End-Term gate, Policy Claims, Conflict Detector & Card Math passed');
}

testRoleDistributionAndSecretFiltering();
testTermLimitsAndChaos();
test5PlayerTermLimitsAndPolicyPeek();
testSpecialElectionAndInvestigateAndExecution();
testVetoAndHitlerChancellorWin();
testDebateClaimsConflictAndHistory();
console.log('\nALL SECRET HITLER ENGINE TESTS PASSED!');
