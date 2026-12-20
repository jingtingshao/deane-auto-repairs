/** Battery Town / HCB size codes to AA Battery Service part numbers we sell.
 * Size comes from Battery Town. The AA plate search is often the wrong case
 * on Japanese imports, so the size is matched here and the old battery is
 * still checked before fitting.
 */

// Calcium / flooded starting batteries. EFB and AGM use a suffix on the key.
const MAP = {
  NS40ZLS: "2382",
  "40B19LS": "2382",
  "38B19LS": "2382",
  "42B19LS": "2382",
  NS40Z: "2383",
  "40B19R": "2383",
  "38B19R": "2383",
  "42B19R": "2383",
  NS40ZL: "2384",
  "40B19L": "2384",
  "38B19L": "2384",
  "42B19L": "2384",
  "22NF": "2134N",
  "22NFLS": "2134N",
  NS60S: "2135N",
  NS60: "2135N",
  NS60R: "2135N",
  NS60A: "2135N",
  NS60APP: "2135N",
  "55B24R": "2135N",
  "55B24RS": "2135N",
  "46B24R": "2135N",
  "46B24RS": "2135N",
  NS60LS: "2136N",
  NS60L: "2136N",
  NS60AL: "2136N",
  NS60ALPP: "2136N",
  "55B24L": "2136N",
  "55B24LS": "2136N",
  "46B24L": "2136N",
  "46B24LS": "2136N",
  "57": "2541",
  "22FR": "2541",
  "22FR520": "2541",
  "22FR680": "2541",
  "58": "2542",
  "22F": "2542",
  "22F520": "2542",
  "55D23R": "2543",
  "75D23R": "2543",
  "80D23R": "2543",
  "90D23R": "2543",
  "55D23L": "2544",
  "75D23L": "2544",
  "80D23L": "2544",
  "90D23L": "2544",
  DIN44: "3372",
  DIN44L: "3372",
  DIN36: "3372",
  DIN44H: "5344",
  DIN44LH: "5344",
  DIN55: "3552",
  DIN55L: "3552",
  DIN53L: "3552",
  DIN55H: "3554",
  DIN55LH: "3554",
  DIN53LH: "3554",
  DIN66: "3662",
  DIN65L: "3662",
  DIN63: "3662",
  DIN66H: "3664",
  DIN65LH: "3664",
  DIN75: "5372",
  DIN77: "5372",
  DIN88H: "3884",
  DIN85LH: "3884",
  DIN92: "3884",
  NS70: "4503",
  "80D26R": "4503",
  "55D26R": "4503",
  NS70L: "4504",
  "80D26L": "4504",
  "55D26L": "4504",
  N70Z: "4703",
  N70ZZ: "4703",
  "95D31R": "4703",
  N70ZL: "4704",
  N70ZZL: "4704",
  "95D31L": "4704",
  "31": "4862",
  "311000": "4862",
  N100: "4901",
  N120: "4922",
  N150: "4952",
  "12N243": "4052",
  U1R: "4052",
  "12N244": "4061",
  U1: "4061",
  NS70M: "7501",
  M24: "7501",
  "34B17L": "6615",

  // Idle stop-start EFB. Same case as the calcium size, different battery.
  DIN55EFB: "4026",
  DIN55HEFB: "4026",
  LN2EFB: "4026",
  DIN66HEFB: "4036",
  DIN65LHEFB: "4036",
  LN3EFB: "4036",
  Q85R: "4031",
  "55D23REFB": "4031",
  Q85: "4032",
  Q85L: "4032",
  "55D23LEFB": "4032",
  DIN75EFB: "4044",
  DIN75LEFB: "4044",
  S95: "4082",
  S95L: "4082",
  NS70LEFB: "4082",
  T110: "4092",
  T110L: "4092",
  N70ZLEFB: "4092",

  // AGM.
  "46B24RAGM": "2341",
  S46B24RAGM: "2341",
  DIN92AGM: "3888",
  DIN85LHAGM: "3888",
  LN5AGM: "3888",
  DIN55AGM: "5526",
  DIN55LAGM: "5526",
  DIN55HAGM: "5526",
  DIN55LHAGM: "5526",
  LN2AGM: "5526",
  DIN66AGM: "5536",
  DIN66HAGM: "5536",
  DIN65LAGM: "5536",
  DIN65LHAGM: "5536",
  LN3AGM: "5536",
  DIN75AGM: "5556",
  DIN75LAGM: "5556",
  DIN75LHAGM: "5556",
  LN4AGM: "5556",
  DIN105AGM: "5566",
  DIN110AGM: "5566",
  LN6AGM: "5566",
};

function technologyKey(technology) {
  const text = String(technology || "");
  if (/AGM/i.test(text)) return "AGM";
  if (/EFB/i.test(text)) return "EFB";
  return "";
}

function baseKey(part) {
  let key = String(part || "")
    .toUpperCase()
    .replace(/[^A-Z0-9/]/g, "");
  key = key.replace(/^(MF|SMF|CMF)/, "");
  key = key.replace(/(MF|SMF)$/, "");
  key = key.replace(/\/(15|17)$/, "");
  key = key.replace(/SC$/, "");
  return key;
}

/** AA part number for a Battery Town size, or "" when we have no match. */
function aaPartFor(part, technology) {
  const raw = String(part || "")
    .toUpperCase()
    .replace(/[^A-Z0-9/]/g, "");
  const embeddedTech = /AGM$/.test(raw) ? "AGM" : /EFB$/.test(raw) ? "EFB" : "";
  const base = baseKey(part);
  if (!base) return "";
  const tech = technologyKey(technology) || embeddedTech;
  const stem = base.replace(/(AGM|EFB)$/, "");
  const tries = [];
  const push = (value) => {
    if (value && !tries.includes(value)) tries.push(value);
  };
  if (tech) {
    // AGM / EFB must not fall back to the calcium case of the same size.
    push(stem + tech);
    push(base);
    if (stem.endsWith("U") && stem.length > 2) {
      const bare = stem.slice(0, -1);
      push(bare + tech);
      push(bare + embeddedTech);
    }
  } else {
    push(base);
    if (base.endsWith("U") && base.length > 2) push(base.slice(0, -1));
  }
  for (const key of tries) {
    if (MAP[key]) return MAP[key];
  }
  return "";
}

module.exports = {
  MAP,
  baseKey,
  technologyKey,
  aaPartFor,
};
