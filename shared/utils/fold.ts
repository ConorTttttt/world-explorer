/**
 * Accent folding for search. Deliberately a lookup table rather than
 * String.prototype.normalize('NFD') — normalize's behaviour depends on the
 * JS engine's Unicode data, and every search key in the app has to fold the
 * same way on every device.
 *
 * Lives in its own module because shared/data/cities.ts folds city names at
 * hydration time, and it imports this rather than utils/search.ts — which
 * imports the city data straight back and would close the cycle.
 *
 * Keep in sync with scripts/build-cities.js.
 */
const FOLD: Record<string, string> = {
  à:'a',á:'a',â:'a',ã:'a',ä:'a',å:'a',ā:'a',ă:'a',ą:'a',
  è:'e',é:'e',ê:'e',ë:'e',ē:'e',ĕ:'e',ė:'e',ę:'e',ě:'e',
  ì:'i',í:'i',î:'i',ï:'i',ĩ:'i',ī:'i',į:'i',ı:'i',
  ò:'o',ó:'o',ô:'o',õ:'o',ö:'o',ø:'o',ō:'o',ŏ:'o',ő:'o',
  ù:'u',ú:'u',û:'u',ü:'u',ũ:'u',ū:'u',ŭ:'u',ů:'u',ű:'u',ų:'u',
  ý:'y',ÿ:'y',ñ:'n',ń:'n',ň:'n',ç:'c',ć:'c',č:'c',ĉ:'c',
  š:'s',ś:'s',ş:'s',ž:'z',ź:'z',ż:'z',ř:'r',ŕ:'r',ł:'l',ľ:'l',ĺ:'l',
  ď:'d',đ:'d',ť:'t',ţ:'t',ğ:'g',ĝ:'g',ħ:'h',ĵ:'j',ŝ:'s',
  æ:'ae',œ:'oe',ß:'ss',þ:'th',ð:'d',
};

export function fold(input: string): string {
  let out = '';
  for (const ch of input.toLowerCase()) {
    const mapped = FOLD[ch];
    out += mapped !== undefined ? mapped : ch;
  }
  return out;
}

/**
 * Collapses the German/Nordic vowel digraphs back to a bare vowel:
 * "zuerich" → "zurich", "koeln" → "koln", "ueruemqi" → "urumqi".
 *
 * The city dataset stores GeoNames' ASCII transliteration rather than the
 * accented name, so Zürich ships as "Zuerich" and Köln as "Koeln" — spellings
 * nobody types. Folding alone doesn't reach them, because it maps ü to "u"
 * while the data spells it "ue".
 *
 * Only ever used to build an *extra* search key alongside the real one, never
 * to replace it: the collapse is lossy ("Buenos Aires" → "bunos aires") and is
 * harmless only because no one searches for the collapsed form.
 */
export function collapseDigraphs(folded: string): string {
  return folded.replace(/ue/g, 'u').replace(/oe/g, 'o').replace(/ae/g, 'a');
}
