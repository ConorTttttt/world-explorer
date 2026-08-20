// Regenerates shared/data/cities.json from the GeoNames dumps (CC BY 4.0).
//
// The two inputs are not checked in (~12 MB combined). Fetch them into this
// directory first, then run the script:
//
//   cd scripts
//   curl -O https://download.geonames.org/export/dump/cities15000.zip
//   curl -O https://download.geonames.org/export/dump/countryInfo.txt
//   unzip -o cities15000.zip
//   node build-cities.js
//
// Output is a compact tuple format rather than an array of objects — at this
// row count the repeated JSON keys cost more than the whole coordinate payload.
// shared/data/cities.ts hydrates it back into CityEntry objects.
const fs = require('fs');
const path = require('path');

const PROJECT = path.join(__dirname, '..');
const TARGET_COUNT = 8000;

// --- accent folding (must stay in sync with shared/utils/search.ts) ---------
const FOLD = {
  à:'a',á:'a',â:'a',ã:'a',ä:'a',å:'a',ā:'a',ă:'a',ą:'a',
  è:'e',é:'e',ê:'e',ë:'e',ē:'e',ĕ:'e',ė:'e',ę:'e',ě:'e',
  ì:'i',í:'i',î:'i',ï:'i',ĩ:'i',ī:'i',į:'i',ı:'i',
  ò:'o',ó:'o',ô:'o',õ:'o',ö:'o',ø:'o',ō:'o',ŏ:'o',ő:'o',
  ù:'u',ú:'u',û:'u',ü:'u',ũ:'u',ū:'u',ŭ:'u',ů:'u',ű:'u',ų:'u',
  ý:'y',ÿ:'y',ñ:'n',ń:'n',ň:'n',ç:'c',ć:'c',č:'c',ĉ:'c',
  š:'s',ś:'s',ş:'s',ž:'z',ź:'z',ż:'z',ř:'r',ŕ:'r',ł:'l',ľ:'l',ĺ:'l',
  ď:'d',đ:'d',ť:'t',ţ:'t',ğ:'g',ĝ:'g',ħ:'h',ĵ:'j',ŝ:'s',ŭ:'u',
  æ:'ae',œ:'oe',ß:'ss',þ:'th',ð:'d',
};
function fold(s) {
  let out = '';
  for (const ch of s.toLowerCase()) out += FOLD[ch] !== undefined ? FOLD[ch] : ch;
  return out;
}

// --- ISO2 -> ISO3 + English name, from GeoNames countryInfo -----------------
// Authoritative, and covers the small states (Singapore, Malta, Monaco…) that
// the 110m borders file omits, so their cities stay searchable.
const iso2ToCountry = {};
for (const line of fs.readFileSync(path.join(__dirname, 'countryInfo.txt'), 'utf8').split('\n')) {
  if (!line.trim() || line.startsWith('#')) continue;
  const c = line.split('\t');
  if (c[0] && c[1] && c[4]) iso2ToCountry[c[0]] = { code: c[1], name: c[4] };
}

// The globe keys countries by ADM0_A3, which disagrees with ISO 3166 alpha-3
// for a few entries (notably France and Norway). Prefer the map's code where
// one exists so a city and its country resolve to the same key.
const geo = require(path.join(PROJECT, 'shared/data/countries.json'));
const nameToAdm0 = {};
for (const f of geo.features) {
  nameToAdm0[(f.properties.ADMIN || f.properties.NAME).toLowerCase()] =
    f.properties.ADM0_A3 || f.properties.ISO_A3;
}
let reconciled = 0;
for (const iso2 of Object.keys(iso2ToCountry)) {
  const entry = iso2ToCountry[iso2];
  const adm0 = nameToAdm0[entry.name.toLowerCase()];
  if (adm0 && adm0 !== entry.code) {
    entry.code = adm0;
    reconciled++;
  }
}

// --- parse cities ----------------------------------------------------------
const rows = [];
const unmapped = new Map();

for (const line of fs.readFileSync(path.join(__dirname, 'cities15000.txt'), 'utf8').split('\n')) {
  if (!line.trim()) continue;
  const c = line.split('\t');
  const name = c[1];
  const lat = parseFloat(c[4]);
  const lng = parseFloat(c[5]);
  const featureCode = c[7];
  const iso2 = c[8];
  const pop = parseInt(c[14], 10) || 0;

  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
  if (!featureCode.startsWith('PPL')) continue;
  if (featureCode === 'PPLX') continue; // city districts — noise for search
  // French arrondissements ("Paris 15 Vaugirard", "Marseille 08") are coded
  // PPL, not PPLX, so they slip past the check above and bury the actual city.
  if (/\s\d{1,2}(e|er)?(\s|$)/.test(name)) continue;

  const country = iso2ToCountry[iso2];
  if (!country) {
    unmapped.set(iso2, (unmapped.get(iso2) || 0) + 1);
    continue;
  }

  rows.push({ name, code: country.code, cname: country.name, lat, lng, pop, cap: featureCode === 'PPLC' });
}

// Keep every national capital regardless of size, then fill with the largest
// cities — so tiny capitals (Vaduz, Ngerulmud) stay searchable.
const capitals = rows.filter(r => r.cap);
const rest = rows.filter(r => !r.cap).sort((a, b) => b.pop - a.pop);
const selected = capitals
  .concat(rest.slice(0, Math.max(0, TARGET_COUNT - capitals.length)))
  .sort((a, b) => b.pop - a.pop);

// --- emit ------------------------------------------------------------------
const countryNames = {};
for (const r of selected) countryNames[r.code] = r.cname;

const cities = selected.map(r => {
  const key = fold(r.name);
  const t = [r.name, r.code, Math.round(r.lat * 1e4) / 1e4, Math.round(r.lng * 1e4) / 1e4, r.pop, r.cap ? 1 : 0];
  if (key !== r.name.toLowerCase()) t.push(key); // only when folding changes it
  return t;
});

const payload = {
  _source: 'GeoNames cities15000 (CC BY 4.0) — https://download.geonames.org/export/dump/',
  _format: '[name, countryCode, lat, lng, pop, isCapital, foldedName?]',
  countries: countryNames,
  cities,
};

const out = path.join(PROJECT, 'shared/data/cities.json');
fs.writeFileSync(out, JSON.stringify(payload));

const bytes = fs.statSync(out).size;
console.log('parsed rows       :', rows.length);
console.log('capitals kept     :', capitals.length);
console.log('total written     :', cities.length);
console.log('with fold key     :', cities.filter(c => c.length === 7).length);
console.log('adm0 reconciled   :', reconciled);
console.log('file size         :', (bytes / 1024).toFixed(0) + ' KB');
console.log('min pop (non-cap) :', Math.min(...selected.filter(s => !s.cap).map(s => s.pop)));
console.log('countries covered :', Object.keys(countryNames).length);
console.log('dropped no-country:', [...unmapped.values()].reduce((a, b) => a + b, 0));

const check = n => {
  const hit = cities.find(c => c[0] === n);
  console.log('  ' + (hit ? 'OK  ' : 'MISS') + ' ' + n + (hit ? ' -> ' + hit[1] + ' ' + hit[2] + ',' + hit[3] : ''));
};
console.log('spot checks:');
['Singapore', 'Hong Kong', 'Valletta', 'Monaco', 'Zürich', 'Bogotá', 'Paris', 'Oslo', 'Vaduz', 'Tokyo'].forEach(check);
