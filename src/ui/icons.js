// Static artwork only. Tool colours match the lots and buildings on the map.
const art = {
  road: '<path fill="#687687" d="M8 3h8l6 18H2z"/><path stroke="#ffefa5" d="M12 6v3m0 5v4"/>',
  avenue: '<path fill="#687687" d="M6 3h12l5 18H1z"/><path stroke="#fff5d6" d="M9 6 6 18M15 6l3 12"/><path stroke="#ffbd49" d="M12 4v16"/>',
  rail: '<path stroke="#996638" stroke-width="3" d="M6 5h12M5 10h14M3 16h18M2 21h20"/><path stroke-width="2.4" d="M9 2 5 22M15 2l4 20"/>',
  station: '<path fill="#e4aa53" d="M4 9h16v12H4z"/><path fill="#cd6441" d="M2 9 12 2l10 7z"/><path fill="#59748a" d="M8 21v-8h8v8"/><circle fill="#fff8d9" cx="12" cy="8" r="3"/>',
  bus: '<path stroke-width="3" d="M6 18v3m12-3v3"/><rect x="3" y="3" width="18" height="16" rx="4" fill="#f7b136"/><path fill="#bce2f0" d="M5 6h14v7H5z"/><path d="M6 16h1m10 0h1"/>',
  train: '<path d="m5 22 4-5m10 5-4-5M7 21h10"/><rect x="4" y="2" width="16" height="16" rx="5" fill="#62a2c4"/><path fill="#def4f5" d="M6 6h12v6H6z"/><path d="M7 15h1m8 0h1"/>',
  res: '<path fill="#94c673" d="M4 10h16v11H4z"/><path fill="#d96841" d="M1 11 12 2l11 9h-4l-7-5-7 5z"/><path fill="#fff3cc" d="M10 21v-7h4v7"/>',
  com: '<path fill="#73b7dd" d="M4 8h16v13H4z"/><path fill="#e1f6ff" d="M7 21v-7h5v7m2-7h4v4h-4z"/><path fill="#368abe" d="M5 3h14l3 6q-2 5-5 1-2 4-5 0-3 4-5 0-3 4-5-1z"/><path stroke="#fff" d="M9 5 8 9m7-4 1 4"/>',
  ind: '<path fill="#cf6647" d="m16 14 1-12h3l1 12z"/><path fill="#ebae45" d="M2 21V7l7 5V7l7 5h6v9z"/><path stroke-width="2" d="M6 16v1m6-1v1m6-1v1"/>',
  wind: '<path fill="#b9dde2" d="m11 10-1 12h4l-1-12z"/><path fill="#6babc5" d="M12 10 9 6l3-5zm0 0 5-1 5 5zm0 0-3 5-7-1z"/><circle cx="12" cy="10" r="2.2" fill="#fff1c5"/>',
  coal: '<path fill="#ffc24b" d="M13 2 4 14h7l-1 8 10-13h-8l3-7z"/>',
  park: '<path fill="#6faa58" d="M6 17a5 5 0 0 1 0-10 6 6 0 0 1 12 0 5 5 0 0 1 0 10z"/><path d="M12 22V9m0 6 4-4m-4 2-3-3m-1 12h8"/>',
  school: '<path fill="#78add9" d="M3 10h18v11H3z"/><path fill="#fff1ca" d="M8 21V10l4-4 4 4v11z"/><path fill="#dc7145" d="M12 6V1l6 2-6 1M1 10l3-4h8l-4 4zm22 0-3-4h-8l4 4z"/><path d="M5.5 14v2m13-2v2M11 21v-5h2v5"/><circle cx="12" cy="11" r="1.3" fill="#e5b144"/>',
  clinic: '<rect x="2" y="9" width="20" height="12" rx="1" fill="#61b79a"/><path fill="#fff7df" d="M6 21V3h12v18z"/><path stroke="#278865" stroke-width="2.7" d="M12 6v6m-3-3h6"/><path fill="#8fcadd" d="M10 21v-5h4v5"/><path d="M4 13v2m16-2v2"/>',
  tower: '<path fill="#ddaa71" d="M5 7h14v6H5zM9 13h6l2 9H7z"/><path fill="#b8553c" d="m2 7 10-5 10 5z"/><path d="M9 10h6m-6 5 7 6m-1-6-7 6"/>',
  bulldoze: '<path fill="#f0ad37" d="M3 17v-7h3V4h8l3 7v6z"/><path fill="#bee4eb" d="M9 6h4l2 5H9z"/><rect fill="#72808b" x="2" y="15" width="16" height="6" rx="3"/><path stroke-width="2" d="M6 18h1m5 0h1m7-7-1 9h4"/>',
  city: '<path d="M2 21h20M4 21V9h7v12m0-14V3h9v18M7 13v1m0 3v1m8-11h1m-1 4h1m-1 4h1"/>',
  traffic: '<path d="M3 18v-6l3-7h12l3 7v6H3zm1-7h16M6 14h2m8 0h2M5 18v2m14-2v2"/>',
  transit: '<circle cx="5" cy="18" r="3"/><circle cx="19" cy="6" r="3"/><path d="M8 18h10a3 3 0 0 0 0-6H6a3 3 0 0 1 0-6h10"/>',
  land: '<path d="m2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  pollution: '<path d="M2 9h12a3 3 0 1 0-3-3m-7 7h15a3 3 0 1 0-3-3M2 17h9a2 2 0 1 1-2 2"/>',
  services: '<path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0z"/><path d="M12 6v8m-4-4h8" stroke-width="2.5"/>',
  balloon: '<path fill="#e57245" d="M9 17C7 14 4 12 4 8a8 7 0 1 1 16 0c0 4-3 6-5 9z"/><path fill="#ffdf85" d="M11 17C8 9 8 4 12 1c4 3 4 8 1 16zM10 19h4v3h-4z"/>',
  next: '<path d="m9 5 7 7-7 7"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  pause: '<path stroke-width="4" d="M8 5v14m8-14v14"/>',
  milestone: '<path fill="currentColor" d="m12 2 3 7 7 .5-5.5 5 2 7-6.5-4-6.5 4 2-7L2 9.5 9 9z"/>',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = art[name];
  return svg;
}
