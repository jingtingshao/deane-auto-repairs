/** My2016 / AOKLY sheet sizes to the X codes on that sheet.
 * Only same-case codes are mapped. A few sheet rows mix a different size
 * (X11 lists L3 DIN65LH, X10 lists 36B20L, X2 lists both N70L and 95D31R);
 * those mixed codes are left out so the finder does not offer the wrong case.
 */

const crossref = require("./battery-crossref");

// [part, buy incl GST, CCA]
const CATALOGUE = [
  ["X5", 98, 600],
  ["X1", 94, 600],
  ["X14", 94, 600],
  ["X24", 139, 680],
  ["X6", 154, 880],
  ["X25", 199, 1100],
  ["X26", 250, 810],
  ["X11", 73, 420],
  ["X16", 73, 420],
  ["X4", 84, 530],
  ["X17", 84, 530],
  ["X7", 122, 700],
  ["X19", 122, 700],
  ["X20", 98, 500],
  ["X8", 122, 650],
  ["X12", 135, 720],
  ["X18", 154, 860],
  ["X9", 170, 930],
  ["X2", 154, 880],
  ["X3", 178, 640],
  ["X21", 199, 700],
  ["X22", 232, 800],
  ["X27", 195, 680],
  ["X23", 216, 660],
  ["X10", 242, 800],
  ["X13", 300, 900],
  ["X15", 353, 980],
];

const CALCIUM = {
  G85: "X5",
  G86: "X5",
  "58": "X5",
  "58MF": "X5",
  "55D23L": "X1",
  "75D23L": "X1",
  "80D23L": "X1",
  "85D23L": "X1",
  "90D23L": "X1",
  "95D23L": "X1",
  "55D23R": "X14",
  "75D23R": "X14",
  "80D23R": "X14",
  "85D23R": "X14",
  "90D23R": "X14",
  "95D23R": "X14",
  N50L: "X24",
  N50ZL: "X24",
  N80Z: "X6",
  N70Z: "X6",
  N70R: "X6",
  N70ZZ: "X6",
  "95D31R": "X6",
  "105D31R": "X6",
  "75D31R": "X6",
  N100L: "X25",
  N120: "X26",
  NS40L: "X11",
  NS40ZL: "X11",
  NS40ZLS: "X11",
  "40B19L": "X11",
  "38B19L": "X11",
  "42B19L": "X11",
  "40B19LS": "X11",
  NS40R: "X16",
  NS40Z: "X16",
  NS40ZS: "X16",
  "40B19R": "X16",
  "38B19R": "X16",
  "42B19R": "X16",
  "36B20R": "X16",
  NS60L: "X4",
  NS60LS: "X4",
  NS60AL: "X4",
  NS60ALPP: "X4",
  "55B24L": "X4",
  "55B24LS": "X4",
  "46B24L": "X4",
  "46B24LS": "X4",
  NS60R: "X17",
  NS60: "X17",
  NS60S: "X17",
  NS60A: "X17",
  NS60APP: "X17",
  "55B24R": "X17",
  "55B24RS": "X17",
  "46B24R": "X17",
  "46B24RS": "X17",
  NS70L: "X7",
  "55D26L": "X7",
  "75D26L": "X7",
  "80D26L": "X7",
  "95D26L": "X7",
  NS70: "X19",
  NS70R: "X19",
  "55D26R": "X19",
  "75D26R": "X19",
  "80D26R": "X19",
  "95D26R": "X19",
  DIN44: "X20",
  DIN44L: "X20",
  DIN44LH: "X20",
  DIN36: "X20",
  L1: "X20",
  "54459": "X20",
  "54565": "X20",
  DIN60: "X8",
  DIN53L: "X8",
  DIN55: "X8",
  DIN55L: "X8",
  DIN55LH: "X8",
  L2: "X8",
  "56019": "X8",
  "56219": "X8",
  DIN66: "X12",
  DIN65L: "X12",
  DIN65LH: "X12",
  DIN63: "X12",
  L3: "X12",
  "56618": "X12",
  "57020": "X12",
  DIN80: "X18",
  DIN75: "X18",
  DIN75L: "X18",
  DIN75LH: "X18",
  L4: "X18",
  "59042": "X18",
  DIN88: "X9",
  DIN85L: "X9",
  DIN85LH: "X9",
  L5: "X9",
  "60038": "X9",
  "60044": "X9",
};

const EFB = {
  N70L: "X2",
  N70ZL: "X2",
  N80ZL: "X2",
  "95D31L": "X2",
  "105D31L": "X2",
  Q85: "X3",
  Q85L: "X3",
  "55D23L": "X3",
  "75D23L": "X3",
  LN2: "X21",
  DIN55: "X21",
  DIN55L: "X21",
  DIN60: "X21",
  L2: "X21",
  LN3: "X22",
  DIN65L: "X22",
  DIN66: "X22",
  L3: "X22",
  S95: "X27",
  S95L: "X27",
  NS70L: "X27",
};

const AGM = {
  LN2: "X23",
  DIN55: "X23",
  DIN55L: "X23",
  L2: "X23",
  LN3: "X10",
  DIN65L: "X10",
  DIN65LH: "X10",
  DIN66: "X10",
  L3: "X10",
  LN4: "X13",
  DIN75L: "X13",
  DIN80: "X13",
  L4: "X13",
  LN5: "X15",
  DIN85L: "X15",
  DIN85LH: "X15",
  DIN88: "X15",
  DIN92: "X15",
  L5: "X15",
};

function catalogueLine(part) {
  const key = String(part || "").replace(/\s+/g, "").toUpperCase();
  return CATALOGUE.find((row) => row[0] === key) || null;
}

function my2016PartFor(part, technology) {
  const base = crossref.baseKey(part);
  if (!base) return "";
  const tech = crossref.technologyKey(technology);
  const table = tech === "EFB" ? EFB : tech === "AGM" ? AGM : CALCIUM;
  if (table[base]) return table[base];
  const stem = base.replace(/(AGM|EFB)$/, "");
  if (stem !== base && table[stem]) return table[stem];
  if (base.endsWith("U") && base.length > 2 && table[base.slice(0, -1)]) {
    return table[base.slice(0, -1)];
  }
  if (base.endsWith("SC") && base.length > 3) {
    const bare = base.slice(0, -2);
    if (table[bare]) return table[bare];
  }
  return "";
}

module.exports = {
  CATALOGUE,
  catalogueLine,
  my2016PartFor,
};
