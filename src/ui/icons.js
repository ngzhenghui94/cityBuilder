// Static artwork only. Tool colours match the lots and buildings on the map.
const bolt = '<path d="M13 2 4 14h7l-1 8 10-13h-8l3-7z"/>';
const shield = '<path d="M12 2q4 3 9 3v5q0 8-9 12-9-4-9-12V5q5 0 9-3z"/>';
const route = '<circle cx="5" cy="18" r="3"/><circle cx="19" cy="6" r="3"/><path d="M8 18h10a3 3 0 0 0 0-6H6a3 3 0 0 1 0-6h10"/>';
const map = '<path d="m2 6 7-3 6 3 7-3v15l-7 3-6-3-7 3zM9 3v15m6-12v15"/>';
const drop = '<path d="M20 14a8 8 0 0 1-16 0C4 10 12 2 12 2s8 8 8 12z"/>';
const star = '<path d="m12 2 3 7 7 .5-5.5 5 2 7-6.5-4-6.5 4 2-7L2 9.5 9 9z"/>';
const art = {
  __proto__: null,
  road: '<path fill="#687687" d="M8 3h8l6 18H2z"/><path stroke="#ffefa5" d="M12 6v3m0 5v4"/>',
  winding: '<path stroke="#687687" stroke-width="7" d="M7 21c0-9 10-6 10-18"/><path stroke="#ffefa5" stroke-dasharray="3 3" d="M7 21c0-9 10-6 10-18"/>',
  avenue: '<path fill="#687687" d="M6 3h12l5 18H1z"/><path stroke="#fff5d6" d="M9 6 6 18M15 6l3 12"/><path stroke="#ffbd49" d="M12 4v16"/>',
  rail: '<path stroke="#996638" stroke-width="3" d="M6 5h12M5 10h14M3 16h18M2 21h20"/><path stroke-width="2.4" d="M9 2 5 22M15 2l4 20"/>',
  station: '<path fill="#e4aa53" d="M4 9h16v12H4z"/><path fill="#cd6441" d="M2 9 12 2l10 7z"/><path fill="#59748a" d="M8 21v-8h8v8"/><circle fill="#fff8d9" cx="12" cy="8" r="3"/>',
  bus: '<path stroke-width="3" d="M6 18v3m12-3v3"/><rect x="3" y="3" width="18" height="16" rx="4" fill="#f7b136"/><path fill="#bce2f0" d="M5 6h14v7H5z"/><path d="M6 16h1m10 0h1"/>',
  train: '<path d="m5 22 4-5m10 5-4-5M7 21h10"/><rect x="4" y="2" width="16" height="16" rx="5" fill="#62a2c4"/><path fill="#def4f5" d="M6 6h12v6H6z"/><path d="M7 15h1m8 0h1"/>',
  resLow: '<path fill="#94c673" d="M7 15l5-4 5 4v6H7z"/><path fill="#d96841" d="M5 15l7-6 7 6h-3l-4-3-4 3z"/><path fill="#fff3cc" d="M10.5 21v-4h3v4"/>',
  resMid: '<path fill="#94c673" d="M6 13l6-5 6 5v8H6z"/><path fill="#d96841" d="M3 13l9-8 9 8h-3l-6-5-6 5z"/><path fill="#fff3cc" d="M10 21v-5h4v5"/><path d="M9 13h1m4 0h1"/>',
  res: '<path fill="#94c673" d="M4 10l8-5 8 5v11H4z"/><path fill="#d96841" d="M1 11 12 2l11 9h-4l-7-5-7 5z"/><path fill="#fff3cc" d="M10 21v-6h4v6"/><path d="M11 9h2m-6 3h2m6 0h2M7 16v1m10-1v1"/>',
  comLow: '<path fill="#73b7dd" d="M7 14h10v7H7z"/><path fill="#e1f6ff" d="M10 21v-4h4v4"/><path fill="#368abe" d="M7 10h10l2 4q-2 3-4 0-3 3-6 0-2 3-4 0z"/><path stroke="#fff" d="M12 11.5V14"/>',
  comMid: '<path fill="#73b7dd" d="M5 6h14v15H5z"/><path fill="#e1f6ff" d="M8 21v-5h4v5m3-5h1v2h-1z"/><path d="M8 8.5h2m4 0h2"/><path fill="#368abe" d="M5 11h14l2 2q-2 3-5 0-4 3-8 0-3 3-5 0z"/><path stroke="#fff" d="M9 12l-.5 1m6.5-1 .5 1"/>',
  com: '<path fill="#73b7dd" d="M4 2h16v19H4z"/><path d="M7 5h2m2 0h2m2 0h2M7 8h2m2 0h2m2 0h2"/><path fill="#e1f6ff" d="M7 21v-5h5v5m2-5h3v3h-3z"/><path fill="#368abe" d="M4 10h16l2 3q-2 3-5 0-2 3-5 0-3 3-5 0-3 3-5 0z"/><path stroke="#fff" d="M9 11.5 8 13m7-1.5 1 1.5"/>',
  indLow: '<path fill="#cf6647" d="M13 17v-7h3v7z"/><path fill="#ebae45" d="M6 21v-9l6 4h6v5z"/><path stroke-width="2" d="M11 18h2"/>',
  indMid: '<path fill="#cf6647" d="m14 16 1-10h3l1 10z"/><path fill="#ebae45" d="M4 21V9l8 5h8v7z"/><path stroke-width="2" d="M9 17v1m6-1v1"/>',
  ind: '<path fill="#cf6647" d="m16 14 1-12h3l1 12z"/><path fill="#ebae45" d="M2 21V7l7 5V7l7 5h6v9z"/><path stroke-width="2" d="M6 16v1m6-1v1m6-1v1"/>',
  wind: '<path fill="#b9dde2" d="m11 10-1 12h4l-1-12z"/><path fill="#6babc5" d="M12 10 9 6l3-5zm0 0 5-1 5 5zm0 0-3 5-7-1z"/><circle cx="12" cy="10" r="2.2" fill="#fff1c5"/>',
  solar: '<circle fill="#ffc24b" cx="17" cy="7" r="4"/><path d="M17 1v.5M11 2l1.5 1.5M9 7h2m11-4-1 1M7 22h10m-5-4v4"/><path fill="#368abe" d="M5 9h14l3 9H2z"/><path stroke="#bce2f0" d="M9.5 10 8 17m6.5-7 1.5 7M5 13.5h14"/>',
  coal: `<g fill="#ffc24b">${bolt}</g>`,
  nuclear: '<path fill="#def4f5" d="M9 7a3 3 0 1 1 1-5 4 4 0 0 1 6 1 2 2 0 1 1 0 4z"/><path fill="#b9c9cf" d="M6 9h12q-2 6 3 13H3Q8 15 6 9z"/><path fill="#dc7145" d="M6.5 12h11l.5 3H6z"/><path d="M8 22v-3m4 3v-3m4 3v-3"/>',
  watertower: '<path d="M8 13 5 22m11-9 3 9M7 15l11 6m-1-6L6 21"/><path fill="#73b7dd" d="M4 6h16v6l-5 3H9l-5-3z"/><path fill="#368abe" d="M3 6l9-4 9 4z"/><path stroke="#e1f6ff" d="M7 9h10"/>',
  pump: '<path fill="#b9c9cf" d="M4 21V8h10V6h5v5h-9v10z"/><path d="M7 8V4M3 4h8"/><path fill="#73b7dd" d="M20 18a3.5 3.5 0 0 1-7 0c0-2 3.5-6 3.5-6s3.5 4 3.5 6z"/><path fill="#368abe" d="M2 17h10v5H2z"/>',
  police: `<g fill="#368abe">${shield}</g><path fill="#ffdf85" d="m12 6 1.6 3.4 3.9.5-2.8 2.7.7 3.9-3.4-1.9-3.4 1.9.7-3.9-2.8-2.7 3.9-.5z"/>`,
  fire: '<path fill="#cd4e37" d="M3 10h18v12H3z"/><path fill="#fff1ca" d="M7 22v-8h10v8z"/><path d="M7 18h10"/><path fill="#ffc24b" d="M12 12C7 12 5 8 8 4l2 3q3-2 2-6c7 5 6 11 0 11z"/>',
  park: '<path fill="#6faa58" d="M6 17a5 5 0 0 1 0-10 6 6 0 0 1 12 0 5 5 0 0 1 0 10z"/><path d="M12 22V9m0 6 4-4m-4 2-3-3m-1 12h8"/>',
  school: '<path fill="#78add9" d="M3 10h18v11H3z"/><path fill="#fff1ca" d="M8 21V10l4-4 4 4v11z"/><path fill="#dc7145" d="M12 6V1l6 2-6 1M1 10l3-4h8l-4 4zm22 0-3-4h-8l4 4z"/><path d="M5.5 14v2m13-2v2M11 21v-5h2v5"/><circle cx="12" cy="11" r="1.3" fill="#e5b144"/>',
  clinic: '<rect x="2" y="9" width="20" height="12" rx="1" fill="#61b79a"/><path fill="#fff7df" d="M6 21V3h12v18z"/><path stroke="#278865" stroke-width="2.7" d="M12 6v6m-3-3h6"/><path fill="#8fcadd" d="M10 21v-5h4v5"/><path d="M4 13v2m16-2v2"/>',
  tower: '<path fill="#ddaa71" d="M5 7h14v6H5zM9 13h6l2 9H7z"/><path fill="#b8553c" d="m2 7 10-5 10 5z"/><path d="M9 10h6m-6 5 7 6m-1-6-7 6"/>',
  university: '<path fill="#59748a" d="M5 10v7q7 5 14 0v-7z"/><path fill="#78add9" d="M1 9l11-5 11 5-11 5z"/><path d="M12 9l9 3v5"/><path fill="#ffc24b" d="M19 20l2-5 2 5z"/>',
  trees: '<path stroke-width="2" d="M7 17v5m9-6v6"/><path fill="#6faa58" d="M16 2l6 9h-3l4 7H9l4-7h-3z"/><path fill="#94c673" d="M7 6l5 8h-2l3 5H1l3-5H2z"/>',
  stadium: '<path d="M4 9V3m16 6V3M2 3h4m12 0h4"/><path fill="#78add9" d="M2 11h20l-2 7c-2 4-14 4-16 0z"/><ellipse fill="#fff1ca" cx="12" cy="11" rx="10" ry="5"/><ellipse fill="#94c673" cx="12" cy="12" rx="6" ry="2.5"/><path d="M8 16v4m8-4v4"/>',
  seaport: '<circle fill="#bce2f0" cx="12" cy="5" r="3"/><path stroke="#59748a" stroke-width="3" d="M12 9v12M6 11h12"/><path fill="#73b7dd" d="M2 13l6 3-3 1q7 6 14 0l-3-1 6-3q0 7-10 9Q2 20 2 13z"/>',
  airport: '<path fill="#def4f5" d="M10 8V5q0-4 2-4t2 4v3l8 5v3l-8-3v5l3 2v2l-5-1-5 1v-2l3-2v-5l-8 3v-3z"/><path stroke="#368abe" d="M12 5v3"/>',
  mayor: '<path fill="#fff7df" d="M3 11h18v10H3z"/><path fill="#59748a" d="M2 11l10-6 10 6z"/><path fill="#dc7145" d="M12 6V1l7 2-7 1z"/><path fill="#ddaa71" d="M10 21v-7h4v7"/><path d="M6 14v4m12-4v4M2 21h20"/>',
  statue: '<path fill="#61b79a" d="M8 15l1-4-5-5 2-2 5 4h4l3 6-3 1z"/><circle fill="#61b79a" cx="13" cy="5" r="3"/><path fill="#ddaa71" d="M7 15h10v4H7zM4 19h16v3H4z"/>',
  wheel: '<circle cx="12" cy="10" r="8"/><path d="M4 10h16M12 2v16M6 4l12 12M6 16 18 4M7 22l5-12 5 12M5 22h14"/><circle fill="#ffc24b" cx="12" cy="10" r="2"/><path fill="#e57245" d="M4 3h4v4H4zm12 0h4v4h-4z"/><path fill="#73b7dd" d="M4 14h4v4H4zm12 0h4v4h-4z"/>',
  bulldoze: '<path fill="#f0ad37" d="M3 17v-7h3V4h8l3 7v6z"/><path fill="#bee4eb" d="M9 6h4l2 5H9z"/><rect fill="#72808b" x="2" y="15" width="16" height="6" rx="3"/><path stroke-width="2" d="M6 18h1m5 0h1m7-7-1 9h4"/>',
  Transport: '<path stroke-width="3" d="M5 17v4m14-4v4"/><path fill="#f7b136" d="M2 18v-6l4-8h12l4 8v6z"/><path fill="#bce2f0" d="M4 11l3-7h10l3 7z"/><path stroke-width="2" d="M5 15h2m10 0h2"/>',
  Zones: '<path fill="#73b7dd" d="M8 3h9v18H8z"/><path fill="#ebae45" d="M15 10h7v11h-7z"/><path fill="#94c673" d="M2 21V11h9v10z"/><path d="M11 7h3M6 15v2m12-3v3"/>',
  Utilities: `<g fill="#73b7dd">${drop}</g><path fill="#ffdf85" d="M13 7l-5 8h4l-1 5 6-9h-5z"/>`,
  Services: `<g fill="#61b79a">${shield}</g><path stroke="#fff7df" stroke-width="3" d="M12 8v8m-4-4h8"/>`,
  Landmarks: `<g fill="#ffc24b">${star}</g>`,
  city: '<path d="M2 21h20M4 21V9h7v12m0-14V3h9v18M7 13v1m0 3v1m8-11h1m-1 4h1m-1 4h1"/>',
  traffic: '<path d="M3 18v-6l3-7h12l3 7v6H3zm1-7h16M6 14h2m8 0h2M5 18v2m14-2v2"/>',
  transit: route,
  land: '<path d="m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  pollution: '<path d="M2 9h12a3 3 0 1 0-3-3m-7 7h15a3 3 0 1 0-3-3M2 17h9a2 2 0 1 1-2 2"/>',
  services: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z"/><path d="M12 6v8m-4-4h8" stroke-width="2.5"/>',
  balloon: '<path fill="#e57245" d="M9 17C7 14 4 12 4 8a8 7 0 1 1 16 0c0 4-3 6-5 9z"/><path fill="#ffdf85" d="M11 17C8 9 8 4 12 1c4 3 4 8 1 16zM10 19h4v3h-4z"/>',
  power: bolt,
  water: drop,
  crime: shield,
  view_fire: '<path d="M12 22C4 22 2 14 6 8l3 5q5-5 2-11c11 6 12 20 1 20z"/>',
  tornado: '<path fill="#b9c9cf" d="M3 5h18c-1 6-9 10-9 17H8l2-7z"/><ellipse fill="#def4f5" cx="12" cy="5" rx="10" ry="3"/><path d="M5 10q6 2 14-1M8 14q4 1 8-1m-7 5 4-1"/>',
  quake: '<path fill="#ddaa71" d="M4 10l8-6 8 6v10H4z"/><path fill="#d96841" d="M2 10l10-8 10 8h-4l-6-4-6 4z"/><path stroke-width="2" d="M2 20h8l4-5-5-1 4-5m0 13 3-2h6"/>',
  crab: '<path d="M6 13 4 8m14 5 2-5M7 15l-4-1-2 2m16-1 4-1 2 2M8 18H5l-2 3m13-3h3l2 3"/><path fill="#e57245" d="M3 3l2 4 2-3c3 8-9 7-4-1zm18 0-2 4-2-3c-3 8 9 7 4-1z"/><ellipse fill="#ed7042" cx="12" cy="15" rx="7" ry="5"/><path stroke-width="2" d="M9 13v.5m6-.5v.5"/><path d="M10 16q2 2 4 0"/>',
  zombies: '<path fill="#94c673" d="M4 8q0-6 6-6h4q6 0 6 6v9l-4 4H8l-4-4z"/><circle fill="#fff3cc" cx="8.5" cy="11" r="2.5"/><path d="M8 11h.5m6-2 3 3m0-3-3 3M8 17l8-1m-5 0v2m3-2v2M7 5l3 1 2-2"/>',
  finance: '<ellipse cx="12" cy="6" rx="9" ry="4"/><path d="M3 6v12c0 5 18 5 18 0V6M3 12c0 5 18 5 18 0"/>',
  utilities: bolt,
  safety: shield,
  wellbeing: '<path d="M12 21 4 13C-2 6 7 0 12 6c5-6 14 0 8 7z"/>',
  transport: route,
  planning: map,
  environment: '<path d="M6 18C-1 4 14 6 21 2c0 11-2 22-15 16zM3 21l12-12"/>',
  disasters: '<path d="M10 4q2-3 4 0l8 14q1 3-2 3H4q-3 0-2-3zM12 9v5m0 3v.5"/>',
  map,
  search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  next: '<path d="m9 5 7 7-7 7"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  pause: '<path stroke-width="4" d="M8 5v14m8-14v14"/>',
  milestone: `<g fill="currentColor">${star}</g>`,
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = art[name] ?? '';
  return svg;
}
