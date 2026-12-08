export interface DiceResult {
  total: number;
  rolls: number[];
  formula: string;
}

const RE = /^\s*(\d*)\s*d\s*(\d+)\s*(?:([+-])\s*(\d+))?\s*$/i;

export function parseDice(formula: string): { n: number; m: number; k: number } | null {
  const mt = RE.exec(formula);
  if (!mt) return null;
  const n = mt[1] === "" ? 1 : Number(mt[1]);
  const m = Number(mt[2]);
  const k = mt[3] ? (mt[3] === "-" ? -1 : 1) * Number(mt[4]) : 0;
  if (n < 1 || n > 100 || m < 1) return null;
  return { n, m, k };
}

/** Бросок формулы NdM, NdM+K, NdM-K. Некорректная формула → null. */
export function rollDice(formula: string): DiceResult | null {
  const p = parseDice(formula);
  if (!p) return null;
  const rolls = Array.from({ length: p.n }, () => 1 + Math.floor(Math.random() * p.m));
  return { total: rolls.reduce((a, b) => a + b, 0) + p.k, rolls, formula };
}
