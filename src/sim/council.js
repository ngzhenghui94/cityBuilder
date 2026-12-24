import { ECON, KIND, SERVICE } from './constants.js';
import { policySlots } from './policies.js';

const SLATES = [['school', 'growth', 'transit'], ['clinic', 'jobs', 'access']];
const DAYS = 180;
const HAPPINESS = [0, 55, 65, 70, 70, 70];
const BONDS = [300, 450, 600, 1500, 2500, 4000];

function nearStops({ kind, level, cover }) {
  let residents = 0;
  for (let i = 0; i < kind.length; i++)
    if (cover[i] && kind[i] === KIND.RES) residents += ECON.housing[level[i]];
  return residents;
}

// Beyond a metropolis, switch from expansion to sustaining service and happiness together.
// ramp is how much of a step each win adds: services open in a day, so they climb faster than homes and jobs can grow.
export const PLEDGES = {
  school: {
    name: 'School places', unit: 'residents served', tool: 'school', view: 'services',
    hint: `Power a school near a road, within ${SERVICE[KIND.SCHOOL].reach} tiles of homes without one.`,
    count: (w) => w.schoolResidents, step: 60, ramp: 1, cap: 8000,
  },
  clinic: {
    name: 'Local care', unit: 'residents served', tool: 'clinic', view: 'services',
    hint: `Power a clinic near a road, within ${SERVICE[KIND.CLINIC].reach} tiles of homes without one.`,
    count: (w) => w.clinicResidents, step: 60, ramp: 1, cap: 8000,
  },
  growth: {
    name: 'Room to grow', unit: 'residents', tool: 'res', view: 'land',
    hint: 'Zone homes by powered roads. Add jobs and parks to attract families.',
    count: (w) => w.population, step: 120, ramp: 0.4, cap: 8000,
  },
  jobs: {
    name: 'Job openings', unit: 'jobs', tool: 'com', view: 'land',
    hint: 'Zone shops near homes or industry away from them. Supply roads and power.',
    count: (w) => w.jobs, step: 60, ramp: 0.4, cap: 4400,
  },
  transit: {
    name: 'Rush hour', unit: 'riders/day', tool: 'bus', view: 'transit',
    hint: 'Link homes to jobs on one line. Add vehicles to shorten waits.',
    count: (w) => w.transport.riders, step: 40, ramp: 0.4, cap: 1500,
  },
  access: {
    name: 'A short walk', unit: 'residents near stops', tool: 'bus', view: 'transit',
    hint: 'Run a bus line within 3 tiles of homes outside the transit map’s colored areas.',
    count: nearStops, step: 120, ramp: 0.4, cap: 8000,
  },
};

export function createCouncil() {
  const records = Object.fromEntries(Object.keys(PLEDGES).map((id) => [id, 0]));
  return { won: 0, round: 0, policies: [], active: null, records };
}

// Tiers start at 2 and 5 wins with the policy slots, then every 3 wins, so difficulty outlasts the unlocks.
const tierOf = (won) => won < 2 ? 0 : won < 5 ? 1 : Math.min(5, 2 + Math.floor((won - 5) / 3));

function offer(w, id, goal) {
  const { name, unit, tool, view, hint, count, step, ramp, cap } = PLEDGES[id];
  const current = count(w), record = w.council.records[id];
  const { won } = w.council, tier = tierOf(won);
  if (goal === undefined) {
    const stretch = won < 2 ? 1 : 1 + Math.min(won, 10) * ramp;
    const scale = Math.max(0.2, Math.min(1, w.population / 1000));
    goal = Math.min(cap, Math.max(current, record) + Math.ceil(step * scale * stretch));
  }
  const sustain = goal === cap;
  return {
    id, name, unit, current, goal, tool, view, hint, days: DAYS,
    hold: sustain ? 60 : 10 + tier * 5,
    minHappy: sustain ? 75 : HAPPINESS[tier],
    bond: BONDS[tier], reward: 1500 + tier * 750,
  };
}

export function offers(w) {
  return SLATES[w.council.round % SLATES.length].map((id) => offer(w, id));
}

export function activePledge(w) {
  const a = w.council.active;
  return a && { ...offer(w, a.id, a.goal), remaining: a.remaining, streak: a.streak };
}

export function acceptPledge(w, id) {
  const c = w.council;
  if (c.active) return { ok: false, reason: 'Finish or withdraw your current pledge first.' };
  if (!SLATES[c.round % SLATES.length].includes(id)) return { ok: false, reason: 'That pledge is not on offer.' };
  const { goal, bond } = offer(w, id);
  if (w.money < bond) return { ok: false, reason: `You need $${bond} for the bond.` };
  w.money = Math.round((w.money - bond) * 100) / 100;
  c.active = { id, goal, remaining: DAYS, streak: 0 };
  return { ok: true };
}

export function abandonPledge(w) {
  const c = w.council;
  if (!c.active) return { ok: false, reason: 'There is no pledge to withdraw.' };
  c.active = null;
  c.round++;
  return { ok: true };
}

export function advanceCouncil(w, events) {
  const c = w.council, a = c.active;
  if (!a) return;
  const p = offer(w, a.id, a.goal);
  a.streak = p.current >= a.goal && w.money >= 0 && w.happiness >= p.minHappy ? a.streak + 1 : 0;
  a.remaining--;
  if (a.streak === p.hold) {
    // Before the maintenance tier, rebuilding or toggling a policy must beat the previous actual result.
    c.records[a.id] = Math.min(p.current, PLEDGES[a.id].cap);
    const slots = policySlots(w);
    c.won++;
    w.money = Math.round((w.money + p.bond + p.reward) * 100) / 100;
    events.push({ type: 'milestone', text: `${p.name} pledge kept! $${p.bond} bond returned and $${p.reward} earned.` });
    if (policySlots(w) > slots)
      events.push({ type: 'milestone', text: `City Hall unlocked a new policy slot. Run ${slots + 1} policies at once.` });
  } else if (!a.remaining) {
    events.push({ type: 'warning', text: `${p.name} pledge expired. The $${p.bond} bond is lost.` });
  } else return;
  c.active = null;
  c.round++;
}
