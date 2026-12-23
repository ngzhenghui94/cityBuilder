import test from 'node:test';
import assert from 'node:assert/strict';
import { KIND, TERRAIN, TOOL_BY_ID as T, idx } from '../src/sim/constants.js';
import { createWorld, applyTool, setTax } from '../src/sim/world.js';
import { addLine } from '../src/sim/transport.js';
import { tick, setPolicy } from '../src/sim/sim.js';
import { offers, activePledge, acceptPledge, abandonPledge } from '../src/sim/council.js';
import { policySlots } from '../src/sim/policies.js';
import { serialize, deserialize } from '../src/sim/save.js';

// Five cottages and a factory use exactly one turbine, keeping each district at 20 residents.
function town(centres = [32]) {
  const w = createWorld(1);
  w.terrain.fill(TERRAIN.GRASS);
  for (const x of centres) {
    for (let i = x - 2; i <= x + 2; i++) {
      w.kind[idx(i, 32)] = KIND.ROAD;
      w.kind[idx(i, 31)] = KIND.RES;
      w.level[idx(i, 31)] = 1;
    }
    w.kind[idx(x + 2, 33)] = KIND.IND;
    w.level[idx(x + 2, 33)] = 3;
    assert.ok(applyTool(w, T.wind, x, 33));
  }
  return w;
}

function day(w, bonus = 0) {
  const cash = w.money, events = tick(w);
  assert.equal(w.money, Math.round((cash + w.income - w.expenses + bonus) * 100) / 100);
  return events;
}

test('only one current offer can take a bond; withdrawing forfeits it and rotates all three choices', () => {
  const w = createWorld(1), slate = offers(w);
  assert.deepEqual(slate.map((p) => p.tool), ['school', 'res', 'bus']);
  assert.ok(slate.every((p) => p.current < p.goal));
  const { id, bond } = slate[0];
  for (const invalid of ['clinic', 'constructor', ['school'], null]) assert.equal(acceptPledge(w, invalid).ok, false);
  w.money = bond - 0.01;
  assert.match(acceptPledge(w, id).reason, /bond/);
  assert.equal(w.money, bond - 0.01);
  w.money = bond;
  const rev = w.rev;
  assert.ok(acceptPledge(w, id).ok);
  assert.equal(w.money, 0);
  assert.equal(acceptPledge(w, slate[1].id).ok, false);
  assert.equal(activePledge(w).id, id);
  assert.ok(abandonPledge(w).ok);
  assert.equal(abandonPledge(w).ok, false);
  assert.equal(w.money, 0);
  assert.equal(w.rev, rev);
  assert.equal(w.council.round, 1);
  assert.equal(w.council.won, 0);
  assert.deepEqual(offers(w).map((p) => p.tool), ['clinic', 'com', 'bus']);
});

test('a starter-sized city needs new pupils; a full metropolis must sustain happiness instead of growing forever', () => {
  const w = createWorld(1);
  w.population = 1200;
  const school = offers(w)[0];
  assert.ok(school.goal >= 50 && school.goal <= 70);
  w.population = w.schoolResidents = 16000;
  const [care, growth] = offers(w);
  for (const p of [care, growth]) {
    assert.ok(p.goal <= p.current);
    assert.ok(p.hold > school.hold && p.minHappy > 65);
  }
});

test('a last-day school win survives a mid-streak save, pays once, and remembers actual reach after demolition', () => {
  const w = town(), p = offers(w)[0];
  assert.ok(setPolicy(w, 'housing', true).ok);
  const cash = w.money;
  assert.ok(acceptPledge(w, p.id).ok);
  assert.equal(w.money, cash - p.bond);
  for (let i = 0; i < p.days - p.hold; i++) day(w);
  assert.ok(applyTool(w, T.school, 31, 33));
  for (let i = 1; i < p.hold; i++) day(w);
  assert.equal(activePledge(w).streak, p.hold - 1);
  assert.equal(activePledge(w).remaining, 1);
  const loaded = deserialize(serialize(w));
  assert.deepEqual(loaded.council, w.council);
  assert.deepEqual(activePledge(loaded), activePledge(w));
  const events = day(loaded, p.bond + p.reward);
  assert.ok(events.some((e) => e.type === 'milestone' && e.text.includes(p.name)));
  assert.deepEqual(events, day(w, p.bond + p.reward));
  assert.equal(activePledge(loaded), null);
  assert.equal(loaded.council.won, 1);
  day(loaded);
  const reached = loaded.schoolResidents;
  assert.ok(reached > p.goal);
  assert.ok(applyTool(loaded, T.bulldoze, 31, 33));
  assert.ok(acceptPledge(loaded, 'clinic').ok);
  assert.ok(abandonPledge(loaded).ok);
  const again = deserialize(serialize(loaded));
  assert.deepEqual(again.council, loaded.council);
  assert.ok(offers(again)[0].goal > reached);
});

test('losing coverage or going into debt breaks the streak; a partial streak expires without a refund', () => {
  const w = town(), p = offers(w)[0];
  assert.ok(acceptPledge(w, p.id).ok);
  assert.ok(applyTool(w, T.school, 31, 33));
  day(w);
  assert.equal(activePledge(w).streak, 1);
  assert.ok(applyTool(w, T.bulldoze, 31, 33));
  day(w);
  assert.equal(activePledge(w).streak, 0);
  for (let i = 2; i < p.days - p.hold; i++) day(w);
  assert.ok(applyTool(w, T.school, 31, 33));
  day(w);
  assert.equal(activePledge(w).streak, 1);
  w.money = 0;
  day(w);
  assert.ok(w.money < 0);
  assert.equal(activePledge(w).streak, 0);
  w.money = 500;
  for (let i = 2; i < p.hold - 1; i++) day(w);
  const events = day(w);
  assert.ok(events.some((e) => e.type === 'warning' && /expired/.test(e.text)));
  assert.equal(activePledge(w), null);
  assert.equal(w.council.round, 1);
  assert.equal(w.council.won, 0);
  day(w);
});

test('five kept pledges unlock two policy slots, longer holds and binding happiness floors', () => {
  const centres = [16, 32, 48], w = town(centres);
  w.money = 20000;
  setTax(w, 0);
  for (let n = 0; n < 5; n++) {
    const p = offers(w)[0];
    assert.ok(acceptPledge(w, p.id).ok);
    const x = centres[Math.floor(n / 2)] + (p.tool === 'school' ? -1 : 1);
    assert.ok(applyTool(w, T[p.tool], x, 33));
    if (n === 2) {
      assert.equal(p.minHappy, 55);
      assert.ok(p.hold > 10);
      tick(w);
      assert.equal(activePledge(w).streak, 1);
      setTax(w, 20);
      tick(w);
      assert.equal(activePledge(w).streak, 0);
      setTax(w, 0);
    }
    for (let d = 1; d < p.hold; d++) tick(w);
    const events = tick(w);
    assert.equal(w.council.won, n + 1);
    assert.equal(events.some((e) => /policy slot/.test(e.text)), n === 1 || n === 4);
  }
  assert.equal(policySlots(w), 3);
  assert.equal(offers(w)[0].minHappy, 65);
  assert.ok(offers(w)[0].hold > 15);
});

test('transit access counts residents once, even by two stops, and excludes broken lines', () => {
  const w = town();
  acceptPledge(w, 'school');
  abandonPledge(w);
  assert.ok(acceptPledge(w, offers(w)[2].id).ok);
  assert.ok(addLine(w, 'bus', [idx(30, 32), idx(34, 32)]).ok);
  tick(w);
  assert.equal(activePledge(w).current, 20);
  assert.ok(applyTool(w, T.bulldoze, 32, 32));
  tick(w);
  assert.equal(activePledge(w).current, 0);
});

test('older saves start neutral; corrupted council data cannot manufacture a reward or a policy', () => {
  const w = town(), old = JSON.parse(serialize(w));
  delete old.council;
  for (const v of [1, 2]) assert.deepEqual(deserialize(JSON.stringify({ ...old, v })).council, w.council);
  acceptPledge(w, 'school');
  const save = JSON.parse(serialize(w)), c = save.council;
  const reject = (council) => assert.throws(() => deserialize(JSON.stringify({ ...save, council })), /council/);
  reject(null);
  for (const patch of [
    { won: 1 }, { round: -1 }, { round: 0.5 }, { records: {} }, { records: { ...c.records, school: -1 } },
    { policies: 'housing' }, { policies: ['constructor'] }, { policies: ['housing', 'enterprise'] },
    { won: 2, round: 2, records: { ...c.records, school: 50 }, policies: ['housing', 'housing'], active: null },
  ]) reject({ ...c, ...patch });
  for (const patch of [
    { id: 'clinic' }, { id: '__proto__' }, { goal: 1 }, { goal: 1e9 }, { remaining: 0 }, { remaining: 181 },
    { streak: 1 }, { remaining: 100, streak: 10 }, { streak: -1 }, { reward: 100000 },
  ]) reject({ ...c, active: { ...c.active, ...patch } });
});
