// Plays pledges back to back. Usage: node dev/economy/pledges.mjs [rounds]
import { createCity } from '../../src/sim/starter.js';
import { offers, acceptPledge, activePledge } from '../../src/sim/council.js';
import { setPolicy } from '../../src/sim/sim.js';
import { setTax } from '../../src/sim/world.js';
import { parentPort, workerData } from 'node:worker_threads';
import { builder, day, games } from './mayor.mjs';

const rounds = Number(process.argv[2]) || 14;
// The slates alternate. Choose services, growth, or two of each in turn.
const players = { Services: () => 0, Growth: () => 1, Mixed: (r) => (r % 4 < 2 ? 0 : 1) };
if (parentPort) {
  const [seed, count] = workerData, town = createCity(seed), rows = [];
  for (const [player, choose] of Object.entries(players)) {
    const w = structuredClone(town), act = builder(w), row = { player, seed };
    let saved = 0;
    for (let r = 0; r < count; r++) {
      const p = offers(w)[choose(r)], won = w.council.won;
      // A cash-poor but profitable town can save the bond between pledges.
      if (w.money < p.bond) {
        const rate = w.taxes.r;
        setTax(w, 12);
        for (let d = 0; d < p.days && w.money < p.bond; d++, saved++) day(w);
        setTax(w, rate);
      }
      const start = w.day;
      if (!acceptPledge(w, p.id).ok) { row[`R${r + 1}`] = 'broke'; break; }
      // Use the first policy slot on the current goal, then keep both grants.
      if (won < 2) {
        setPolicy(w, p.id === 'jobs' ? 'housing' : 'enterprise', false);
        setPolicy(w, p.id === 'jobs' ? 'enterprise' : 'housing', true);
      } else {
        setPolicy(w, 'housing', true);
        setPolicy(w, 'enterprise', true);
      }
      while (w.council.active) {
        if ((w.day - start) % 5 === 0) act(activePledge(w));
        day(w);
      }
      row[`R${r + 1}`] = w.council.won > won ? w.day - start : 'lost';
    }
    rows.push({ ...row, won: w.council.won, savingDays: saved, residents: w.population, cash: Math.round(w.money), happy: w.happiness });
  }
  parentPort.postMessage(rows);
} else {
  const rows = await games(new URL(import.meta.url), [1, 2, 3, 4, 5].map((s) => [s, rounds]));
  console.log('Days to win (180-day limit, monthly commutes). Services: school/clinic. Growth: homes/jobs. Mixed: alternate pairs.');
  console.table(rows.flat());
}
