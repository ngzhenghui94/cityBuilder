import { naive, W, S, T, place } from './lib.mjs';
for (const seed of [1,2,3]) { const w = W.createWorld(seed); naive().start(w); let peak=0, peakDay=0;
  for (let d=0;d<1800;d++){ S.tick(w); if (w.day===200){ place(w,T.bulldoze,38,32); w.money=Math.min(w.money,300);} if (w.day>200 && w.money>peak){peak=w.money;peakDay=w.day;} if ([230,260,300,400].includes(w.day)) console.log(seed,'day',w.day,'pop',w.population,'money',w.money.toFixed(0)); }
  console.log(seed,'peak money after bulldoze',peak.toFixed(0),'on day',peakDay); }
