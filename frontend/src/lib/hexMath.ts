import type { Orientation } from "@/types/maps";

export interface Point {
  x: number;
  y: number;
}

const SQRT3 = Math.sqrt(3);

/** Радиус 6-мильного гекса: половина радиуса 12-мильного. */
export function radius6(hexRadius12: number): number {
  return hexRadius12 / 2;
}

/** Радиус 24-мильного гекса: вдвое больше радиуса 12-мильного. */
export function radius24(hexRadius12: number): number {
  return hexRadius12 * 2;
}

/** Центр гекса (q, r) с радиусом `radius` в мировых координатах карты. */
export function axialToPixel(
  q: number,
  r: number,
  orientation: Orientation,
  radius: number,
  offsetX: number,
  offsetY: number,
): Point {
  if (orientation === "flat") {
    return {
      x: offsetX + radius * 1.5 * q,
      y: offsetY + radius * (SQRT3 / 2) * q + radius * SQRT3 * r,
    };
  }
  return {
    x: offsetX + radius * SQRT3 * q + radius * (SQRT3 / 2) * r,
    y: offsetY + radius * 1.5 * r,
  };
}

/** Округление дробных cube-координат до ближайшего гекса. */
export function cubeRound(qf: number, rf: number): { q: number; r: number } {
  const xf = qf;
  const zf = rf;
  const yf = -xf - zf;
  let x = Math.round(xf);
  let y = Math.round(yf);
  let z = Math.round(zf);
  const dx = Math.abs(x - xf);
  const dy = Math.abs(y - yf);
  const dz = Math.abs(z - zf);
  if (dx > dy && dx > dz) x = -y - z;
  else if (dy > dz) y = -x - z;
  else z = -x - y;
  // + 0 нормализует -0
  return { q: x + 0, r: z + 0 };
}

export function pixelToAxial(
  px: number,
  py: number,
  orientation: Orientation,
  radius: number,
  offsetX: number,
  offsetY: number,
): { q: number; r: number } {
  const f = pixelToFraction(px, py, orientation, radius, offsetX, offsetY);
  return cubeRound(f.q, f.r);
}

/** Дробные осевые координаты точки. */
function pixelToFraction(
  px: number,
  py: number,
  orientation: Orientation,
  radius: number,
  offsetX: number,
  offsetY: number,
): { q: number; r: number } {
  const x = px - offsetX;
  const y = py - offsetY;
  let qf: number;
  let rf: number;
  if (orientation === "flat") {
    qf = ((2 / 3) * x) / radius;
    rf = ((-1 / 3) * x + (SQRT3 / 3) * y) / radius;
  } else {
    qf = ((SQRT3 / 3) * x - (1 / 3) * y) / radius;
    rf = ((2 / 3) * y) / radius;
  }
  return { q: qf, r: rf };
}

/** Родительский 12-мильный гекс 6-мильного гекса — через его центр. */
export function getParent12mHex(
  q6: number,
  r6: number,
  orientation: Orientation,
  hexRadiusPx: number,
  offsetX: number,
  offsetY: number,
): { q: number; r: number } {
  const c = axialToPixel(q6, r6, orientation, radius6(hexRadiusPx), offsetX, offsetY);
  const f = pixelToFraction(c.x, c.y, orientation, hexRadiusPx, offsetX, offsetY);
  // Центр на ребре 12m: сдвиг уводит его всегда к одному и тому же родителю.
  // Сдвиги по q и r разные, иначе для рёбер вдоль (1, -1) ничья осталась бы
  return cubeRound(f.q + 1e-6, f.r + 2e-6);
}

/** Родительский 24-мильный гекс 12m- или 6m-гекса — через его центр. */
export function getParent24mHex(
  scale: "24m" | "12m" | "6m",
  q: number,
  r: number,
  orientation: Orientation,
  hexRadiusPx: number,
  offsetX: number,
  offsetY: number,
): { q: number; r: number } {
  if (scale === "24m") return { q, r };
  const rad = scale === "12m" ? hexRadiusPx : radius6(hexRadiusPx);
  const c = axialToPixel(q, r, orientation, rad, offsetX, offsetY);
  return pixelToAxial(c.x, c.y, orientation, radius24(hexRadiusPx), offsetX, offsetY);
}

/** Расстояние между гексами в осевых координатах (в гексах). */
export function hexDistance(q1: number, r1: number, q2: number, r2: number): number {
  const dq = q2 - q1;
  const dr = r2 - r1;
  return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
}

/** Вершины гекса (6 точек) для отрисовки. */
export function hexCorners(center: Point, radius: number, orientation: Orientation): Point[] {
  const start = orientation === "flat" ? 0 : 30;
  const pts: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const a = ((start + 60 * i) * Math.PI) / 180;
    pts.push({ x: center.x + radius * Math.cos(a), y: center.y + radius * Math.sin(a) });
  }
  return pts;
}

/** Радиус гекса из длины отрезка: 12 миль от грани до грани = √3·R. */
export function radiusFromRuler(distPx: number, miles: number): number {
  return (12 * (distPx / miles)) / SQRT3;
}
