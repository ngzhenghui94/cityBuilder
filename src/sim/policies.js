// Direct daily costs only. Waived fares reduce income rather than adding an expense.
export const POLICIES = [
  {
    id: 'housing', name: 'Housing grants',
    description: 'Homes gain 20 demand points and double their growth chance. $0.01 per resident daily.',
    cost: (w) => w.population / 100,
  },
  {
    id: 'enterprise', name: 'Business grants',
    description: 'Shops and industry gain 20 demand points and double their growth chance. $0.02 per job daily.',
    cost: (w) => w.jobs / 50,
  },
  {
    id: 'cleanAir', name: 'Air filters',
    description: 'Halve coal and industrial emissions. $6 per coal plant plus $0.03 per industrial job daily.',
    cost: (w) => 6 * w.coalPlants + (3 * w.industryJobs) / 100,
  },
  {
    id: 'freeTransit', name: 'Free transit',
    description: 'Raise rider demand by 50%, up to available commuters. Waive all bus and train fares; vehicles still cost upkeep.',
    cost: () => 0,
  },
  {
    id: 'watch', name: 'Neighborhood watch',
    description: 'Cut crime by a fifth. $0.006 per resident daily.',
    cost: (w) => w.population * 0.006,
  },
  {
    id: 'alarms', name: 'Smoke alarms',
    description: 'Halve the chance of accidental fires. $0.004 per resident and job daily.',
    cost: (w) => (w.population + w.jobs) * 0.004,
  },
];

export function policySlots(world) {
  const { won } = world.council;
  return won >= 5 ? 3 : won >= 2 ? 2 : 1;
}
