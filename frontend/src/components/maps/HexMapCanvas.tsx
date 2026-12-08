"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, Minus, Plus } from "lucide-react";
import {
  axialToPixel,
  getParent12mHex,
  getParent24mHex,
  hexCorners,
  pixelToAxial,
  radius24,
  radius6,
  type Point,
} from "@/lib/hexMath";
import { mapImageSrc } from "@/lib/mapApi";
import { HEX_MILES, parseHexId } from "@/lib/terrainRules";
import type { GridParams, HexCell, HexScale, PartyState, SelectedHex } from "@/types/maps";

const TIER_COLORS: Record<number, string> = {
  1: "#4ade80",
  2: "#38bdf8",
  3: "#c084fc",
  4: "#f87171",
};

const STATUS_COLORS: Record<string, string> = {
  rumored: "#a1a1aa",
  explored: "#facc15",
  cleared: "#4ade80",
};

/** Стабильный цвет биома по хешу названия (#rrggbb). */
function biomeColor(biome: string): string {
  let h = 0;
  for (let i = 0; i < biome.length; i++) h = (h * 31 + biome.charCodeAt(i)) >>> 0;
  const hue = h % 360;
  // HSL(hue, 55%, 50%) -> hex
  const s = 0.55;
  const l = 0.5;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + hue / 30) % 12;
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(v * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

interface View {
  scale: number;
  tx: number;
  ty: number;
}

interface Props {
  imageUrl: string | null;
  width: number;
  height: number;
  grid: GridParams;
  zoomThreshold12: number;
  visibleScales: HexScale[];
  onZoomChange: (zoom: number) => void;
  selected: SelectedHex | null;
  cells: Map<string, HexCell>;
  onSelect: (hex: SelectedHex) => void;
  rulerMode: boolean;
  rulerA: Point | null;
  rulerB: Point | null;
  onRulerPoint: (p: Point) => void;
  party: PartyState | null;
  /** Оставшиеся гексы маршрута «П» ("12m:q:r") и подпись к нему */
  routeIds: string[];
  routeLabel: string;
  hubIds: string[];
  playerMode: boolean;
}

/** Минимальный зум — доля от масштаба, при котором карта вписана целиком */
const MIN_FIT_RATIO = 0.85;
/** Насколько край крупной карты может отойти внутрь вьюпорта, px */
const PAN_MARGIN = 100;
const MAX_SCALE = 12;
const DRAG_THRESHOLD = 4;

/** Слой LOD по зуму: 24m → 12m → 6m; выключенный заменяется ближайшим включённым. */
function lodOf(scale: number, t12: number, t6: number, visible: HexScale[]): HexScale {
  const wanted: HexScale = scale >= t6 ? "6m" : scale < t12 ? "24m" : "12m";
  if (visible.includes(wanted)) return wanted;
  // 12m выключен: оба соседа равноудалены — выбираем по середине его диапазона зума
  const order: HexScale[] =
    wanted === "24m"
      ? ["12m", "6m"]
      : wanted === "6m"
        ? ["12m", "24m"]
        : scale < Math.sqrt(t12 * t6)
          ? ["24m", "6m"]
          : ["6m", "24m"];
  return order.find((s) => visible.includes(s)) ?? wanted;
}

/** Сдвиг по одной оси: view — размер контейнера, map — размер карты на экране. */
function clampAxis(t: number, view: number, map: number) {
  // Карта меньше контейнера — держим целиком внутри; больше — пускаем край внутрь на PAN_MARGIN
  // (на узком вьюпорте меньше, чтобы на экране оставалось не менее 25%)
  const margin = map > view ? Math.min(PAN_MARGIN, view * 0.75) : 0;
  const min = Math.min(0, view - map) - margin;
  const max = Math.max(0, view - map) + margin;
  return Math.min(max, Math.max(min, t));
}

export default function HexMapCanvas({
  imageUrl,
  width,
  height,
  grid,
  zoomThreshold12,
  visibleScales,
  onZoomChange,
  selected,
  cells,
  onSelect,
  rulerMode,
  rulerA,
  rulerB,
  onRulerPoint,
  party,
  routeIds,
  routeLabel,
  hubIds,
  playerMode,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const sizeRef = useRef(size);
  const viewRef = useRef(view);
  const dragRef = useRef<{ x: number; y: number; lastX: number; lastY: number; moved: boolean } | null>(null);

  useEffect(() => {
    sizeRef.current = size;
    viewRef.current = view;
  });

  const clampScale = useCallback(
    (s: number, box = sizeRef.current) => {
      const min = Math.min(box.w / width, box.h / height) * MIN_FIT_RATIO;
      return Math.min(MAX_SCALE, Math.max(min, s));
    },
    [width, height],
  );

  const clampPan = useCallback(
    (x: number, y: number, scale: number, box = sizeRef.current) => ({
      tx: clampAxis(x, box.w, width * scale),
      ty: clampAxis(y, box.h, height * scale),
    }),
    [width, height],
  );

  const fitView = useCallback(
    (w: number, h: number): View => {
      const scale = clampScale(Math.min(w / width, h / height) * 0.95, { w, h });
      return { scale, tx: (w - width * scale) / 2, ty: (h - height * scale) / 2 };
    },
    [width, height, clampScale],
  );

  // Размер холста; первое вписывание — когда размер стал известен
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w === 0 || h === 0) return;
      setSize({ w, h });
      setView((v) => {
        if (!v) return fitView(w, h);
        // Контейнер изменился — возвращаем вид в новые границы
        const box = { w, h };
        const scale = clampScale(v.scale, box);
        return { scale, ...clampPan(v.tx, v.ty, scale, box) };
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitView, clampScale, clampPan]);

  // Фоновое изображение
  useEffect(() => {
    const src = mapImageSrc(imageUrl);
    if (!src) return;
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) setImage(img);
    };
    img.src = src;
    return () => {
      cancelled = true;
      img.onload = null;
    };
  }, [imageUrl]);

  const zoomAt = useCallback((cx: number, cy: number, factor: number) => {
    setView((v) => {
      if (!v) return v;
      const scale = clampScale(v.scale * factor);
      const k = scale / v.scale;
      return { scale, ...clampPan(cx - (cx - v.tx) * k, cy - (cy - v.ty) * k, scale) };
    });
  }, [clampScale, clampPan]);

  // Колёсико: слушатель не-passive, иначе страница прокручивается
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0015));
    };
    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  const zoom = view?.scale;
  useEffect(() => {
    if (zoom !== undefined) onZoomChange(zoom);
  }, [zoom, onZoomChange]);

  // Отрисовка
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !view || size.w === 0) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(size.w * dpr);
    canvas.height = Math.round(size.h * dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, size.w, size.h);

    ctx.translate(view.tx, view.ty);
    ctx.scale(view.scale, view.scale);

    // Подложка
    if (image && imageUrl) {
      ctx.drawImage(image, 0, 0, width, height);
    } else {
      ctx.fillStyle = "#18181b";
      ctx.fillRect(0, 0, width, height);
    }

    const { orientation, hex_radius_px: R12, offset_x: ox, offset_y: oy } = grid;
    const lod = lodOf(view.scale, zoomThreshold12, grid.zoom_threshold, visibleScales);
    const R24 = radius24(R12);
    const px = 1 / view.scale; // толщина линии в 1 экранный пиксель

    // Видимая часть карты (в мировых координатах) — рисуем только её
    const x0 = Math.max(0, -view.tx / view.scale);
    const y0 = Math.max(0, -view.ty / view.scale);
    const x1 = Math.min(width, (size.w - view.tx) / view.scale);
    const y1 = Math.min(height, (size.h - view.ty) / view.scale);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();

    const forEachHex = (radius: number, fn: (q: number, r: number, c: Point) => void) => {
      if (x1 <= x0 || y1 <= y0) return;
      const corners = [
        pixelToAxial(x0, y0, orientation, radius, ox, oy),
        pixelToAxial(x1, y0, orientation, radius, ox, oy),
        pixelToAxial(x0, y1, orientation, radius, ox, oy),
        pixelToAxial(x1, y1, orientation, radius, ox, oy),
      ];
      const qMin = Math.min(...corners.map((c) => c.q)) - 2;
      const qMax = Math.max(...corners.map((c) => c.q)) + 2;
      const rMin = Math.min(...corners.map((c) => c.r)) - 2;
      const rMax = Math.max(...corners.map((c) => c.r)) + 2;
      if ((qMax - qMin) * (rMax - rMin) > 60000) return;
      for (let q = qMin; q <= qMax; q++) {
        for (let r = rMin; r <= rMax; r++) {
          const c = axialToPixel(q, r, orientation, radius, ox, oy);
          if (c.x < x0 - radius || c.x > x1 + radius || c.y < y0 - radius || c.y > y1 + radius) continue;
          fn(q, r, c);
        }
      }
    };

    const tracePath = (radius: number, list: { c: Point }[]) => {
      ctx.beginPath();
      for (const { c } of list) {
        const pts = hexCorners(c, radius, orientation);
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < 6; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
      }
    };

    const listFor = (radius: number) => {
      const list: { c: Point }[] = [];
      forEachHex(radius, (_q, _r, c) => list.push({ c }));
      return list;
    };
    const R6 = radius6(R12);
    const shown = (s: HexScale) => visibleScales.includes(s);
    const stroke = (radius: number, color: string, lw: number) => {
      tracePath(radius, listFor(radius));
      ctx.strokeStyle = color;
      ctx.lineWidth = lw * px;
      ctx.stroke();
    };
    if (lod === "6m") {
      stroke(R6, "rgba(228,228,231,0.28)", 1);
      if (shown("12m")) stroke(R12, "rgba(250,204,21,0.6)", 2.5);
      if (shown("24m")) stroke(R24, "rgba(192,132,252,0.55)", 4);
    } else if (lod === "12m") {
      stroke(R12, "rgba(228,228,231,0.5)", 1.2);
      if (shown("24m")) stroke(R24, "rgba(192,132,252,0.45)", 3.5);
    } else {
      stroke(R24, "rgba(228,228,231,0.55)", 1.4);
    }

    // Данные ячеек: заливка/подписи (разреженно — только существующие записи)
    const visible = (c: Point, rad: number) =>
      c.x >= x0 - rad && c.x <= x1 + rad && c.y >= y0 - rad && c.y <= y1 + rad;
    const fillHex = (c: Point, rad: number, fill: string) => {
      const pts = hexCorners(c, rad, orientation);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < 6; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    const label = (text: string, x: number, y: number, size: number, color: string, alpha = 1) => {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `600 ${size}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = size * 0.18;
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.lineJoin = "round";
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      ctx.restore();
    };
    const drawRegion = (cell: HexCell, rad: number, fillAlpha: string, alpha: number) => {
      const c = axialToPixel(cell.q, cell.r, orientation, rad, ox, oy);
      if (!visible(c, rad)) return;
      const tint = cell.tier ? TIER_COLORS[cell.tier] : null;
      const biomeTint = cell.biome ? biomeColor(cell.biome) : null;
      if (tint || biomeTint) fillHex(c, rad, (tint ?? biomeTint)! + fillAlpha);
      const fs = Math.max(rad * 0.2, 11 * px);
      if (cell.region_name) label(cell.region_name, c.x, c.y - fs * 0.2, fs, "#f4f4f5", alpha);
      if (cell.tier) label(`T${cell.tier}`, c.x, c.y + fs * (cell.region_name ? 1.2 : 0), fs * 0.85, tint ?? "#e4e4e7", alpha);
    };
    for (const cell of cells.values()) {
      if (cell.scale === "24m") {
        if (lod === "24m") drawRegion(cell, R24, "30", 1);
      } else if (cell.scale === "12m") {
        if (lod === "12m") drawRegion(cell, R12, "30", 1);
        else if (lod === "6m" && shown("12m")) drawRegion(cell, R12, "14", 0.45);
      } else if (lod === "6m") {
        const c = axialToPixel(cell.q, cell.r, orientation, R6, ox, oy);
        if (!visible(c, R6)) continue;
        const fs = Math.max(R6 * 0.24, 9 * px);
        const hideDm = playerMode && cell.discovery_status === "unknown";
        if (cell.region_name && !hideDm) label(cell.region_name, c.x, c.y - fs * 0.6, fs, "#f4f4f5");
        const dotColor = STATUS_COLORS[cell.discovery_status];
        if (dotColor) {
          ctx.beginPath();
          ctx.arc(c.x - R6 * 0.45, c.y + R6 * 0.5, Math.max(R6 * 0.1, 3 * px), 0, Math.PI * 2);
          ctx.fillStyle = dotColor;
          ctx.fill();
          ctx.lineWidth = px;
          ctx.strokeStyle = "rgba(0,0,0,0.8)";
          ctx.stroke();
        }
        if (!playerMode && cell.encounter_table_id !== null) label("⚔", c.x + R6 * 0.45, c.y + R6 * 0.5, fs * 1.1, "#fbbf24");
      }
    }

    // Контуры ключевых гексов: тёмная кайма + цвет, чтобы читалось и на светлой карте
    const radiusOf = (s: HexScale) => (s === "24m" ? R24 : s === "12m" ? R12 : R6);
    const outline = (center: Point, R: number, layers: [string, number][], fill?: string) => {
      tracePath(R, [{ c: center }]);
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      ctx.lineJoin = "round";
      for (const [color, lw] of layers) {
        ctx.strokeStyle = color;
        ctx.lineWidth = lw * px;
        ctx.stroke();
      }
    };
    const centerOf = (h: SelectedHex) => axialToPixel(h.q, h.r, orientation, radiusOf(h.scale), ox, oy);
    const route = routeIds.map(parseHexId).filter((h): h is SelectedHex => h !== null);
    const routeHex = route[route.length - 1];
    if (routeHex) {
      outline(centerOf(routeHex), radiusOf(routeHex.scale), [["#09090b", 8], ["#fbbf24", 4]], "rgba(251,191,36,0.22)");
    }
    if (party) {
      const own =
        lod === "6m"
          ? party
          : lod === "12m"
            ? getParent12mHex(party.q, party.r, orientation, R12, ox, oy)
            : getParent24mHex("6m", party.q, party.r, orientation, R12, ox, oy);
      outline(centerOf({ scale: lod, q: own.q, r: own.r }), radiusOf(lod), [["#09090b", 9], ["#fff", 6], ["#e11d48", 3]]);
    }
    // Выделение чуть меньше гекса: не перекрывает контур «П» и цели
    if (selected && shown(selected.scale)) {
      outline(centerOf(selected), radiusOf(selected.scale) * 0.9, [["#09090b", 7], ["#38bdf8", 3.5]], "rgba(56,189,248,0.25)");
    }

    // Маркер партии: на слое 6m — свой гекс, на 12m/24m — родительский гекс слоя
    if (party) {
      const markR = lod === "6m" ? R6 : lod === "12m" ? R12 : R24;
      const c = (() => {
        if (lod === "6m") return axialToPixel(party.q, party.r, orientation, R6, ox, oy);
        if (lod === "12m") {
          const pq = getParent12mHex(party.q, party.r, orientation, R12, ox, oy);
          return axialToPixel(pq.q, pq.r, orientation, R12, ox, oy);
        }
        const pq = getParent24mHex("6m", party.q, party.r, orientation, R12, ox, oy);
        return axialToPixel(pq.q, pq.r, orientation, R24, ox, oy);
      })();
      const rad = Math.max(markR * 0.32, 9 * px);

      // Маршрут: пунктирная полилиния со стрелкой от «П» через центры гексов
      if (route.length > 0) {
        const scale = route[0].scale;
        // Если слой крупнее маршрута, маркер стоит в центре родителя — берём гекс партии на слое маршрута
        let from = c;
        if (HEX_MILES[lod] > HEX_MILES[scale]) {
          const own = scale === "12m" ? getParent12mHex(party.q, party.r, orientation, R12, ox, oy) : party;
          from = centerOf({ scale, q: own.q, r: own.r });
        }
        const points = [from, ...route.map(centerOf)];
        const to = points[points.length - 1];
        const prev = points[points.length - 2];
        const angle = Math.atan2(to.y - prev.y, to.x - prev.x);
        const head = 12 * px;
        const line = (color: string, lw: number) => {
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          for (const p of points.slice(1, -1)) ctx.lineTo(p.x, p.y);
          ctx.lineTo(to.x - Math.cos(angle) * head * 0.8, to.y - Math.sin(angle) * head * 0.8);
          ctx.strokeStyle = color;
          ctx.lineWidth = lw * px;
          ctx.stroke();
        };
        ctx.save();
        ctx.lineJoin = "round";
        ctx.setLineDash([8 * px, 6 * px]);
        line("rgba(0,0,0,0.8)", 6);
        line("#fda4af", 3);
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(to.x, to.y);
        ctx.lineTo(to.x - Math.cos(angle - 0.45) * head * 1.4, to.y - Math.sin(angle - 0.45) * head * 1.4);
        ctx.lineTo(to.x - Math.cos(angle + 0.45) * head * 1.4, to.y - Math.sin(angle + 0.45) * head * 1.4);
        ctx.closePath();
        ctx.fillStyle = "#fda4af";
        ctx.fill();
        ctx.lineWidth = 1.5 * px;
        ctx.strokeStyle = "rgba(0,0,0,0.8)";
        ctx.stroke();

        // Бейдж — на середине текущего сегмента
        ctx.font = `600 ${12 * px}px sans-serif`;
        const w = ctx.measureText(routeLabel).width + 12 * px;
        const bh = 20 * px;
        const mx = (points[0].x + points[1].x) / 2;
        const my = (points[0].y + points[1].y) / 2;
        ctx.beginPath();
        ctx.roundRect(mx - w / 2, my - bh / 2, w, bh, 6 * px);
        ctx.fillStyle = "rgba(24,24,27,0.95)";
        ctx.fill();
        ctx.strokeStyle = "#fda4af";
        ctx.stroke();
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#fff";
        ctx.fillText(routeLabel, mx, my);
        ctx.restore();
      }

      ctx.beginPath();
      ctx.arc(c.x, c.y, rad * 1.35, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(244,63,94,0.3)";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(c.x, c.y, rad, 0, Math.PI * 2);
      ctx.fillStyle = "#f43f5e";
      ctx.fill();
      ctx.lineWidth = 2.5 * px;
      ctx.strokeStyle = "#fff";
      ctx.stroke();
      ctx.font = `700 ${rad * 1.1}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#fff";
      ctx.fillText("П", c.x, c.y + px);
    }

    // Базы: метка в верхней части гекса своего слоя
    for (const hub of hubIds.map(parseHexId)) {
      if (!hub || !shown(hub.scale)) continue;
      const c = centerOf(hub);
      label("⌂ Хаб", c.x, c.y - radiusOf(hub.scale) * 0.55, 12 * px, "#6ee7b7");
    }
    ctx.restore();

    // Рамка карты
    ctx.strokeStyle = "#71717a";
    ctx.lineWidth = 2 * px;
    ctx.strokeRect(0, 0, width, height);

    // Линейка
    if (rulerA) {
      ctx.strokeStyle = "#f43f5e";
      ctx.fillStyle = "#f43f5e";
      ctx.lineWidth = 2.5 * px;
      const dot = (p: Point) => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5 * px, 0, Math.PI * 2);
        ctx.fill();
      };
      if (rulerB) {
        ctx.beginPath();
        ctx.moveTo(rulerA.x, rulerA.y);
        ctx.lineTo(rulerB.x, rulerB.y);
        ctx.stroke();
        dot(rulerB);
        const d = Math.hypot(rulerB.x - rulerA.x, rulerB.y - rulerA.y);
        ctx.font = `${14 * px}px sans-serif`;
        ctx.lineWidth = 3 * px;
        ctx.strokeStyle = "#000";
        const label = `${d.toFixed(1)} px`;
        const mx = (rulerA.x + rulerB.x) / 2 + 8 * px;
        const my = (rulerA.y + rulerB.y) / 2 - 8 * px;
        ctx.strokeText(label, mx, my);
        ctx.fillStyle = "#fecdd3";
        ctx.fillText(label, mx, my);
        ctx.fillStyle = "#f43f5e";
      }
      dot(rulerA);
    }
  }, [view, size, image, imageUrl, width, height, grid, zoomThreshold12, visibleScales, selected, cells, rulerA, rulerB, party, routeIds, routeLabel, hubIds, playerMode]);

  const toWorld = (e: React.PointerEvent): Point | null => {
    const v = viewRef.current;
    const canvas = canvasRef.current;
    if (!v || !canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return { x: (e.clientX - rect.left - v.tx) / v.scale, y: (e.clientY - rect.top - v.ty) / v.scale };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const v = viewRef.current;
    if (!v) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_THRESHOLD) return;
    d.moved = true;
    // Сдвиг приращениями: после упора в границу обратное движение срабатывает сразу
    const dx = e.clientX - d.lastX;
    const dy = e.clientY - d.lastY;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    setView((v) => (v ? { ...v, ...clampPan(v.tx + dx, v.ty + dy, v.scale) } : v));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    dragRef.current = null;
    if (!d || d.moved) return;
    const p = toWorld(e);
    const v = viewRef.current;
    if (!p || !v) return;
    if (p.x < 0 || p.y < 0 || p.x > width || p.y > height) return;
    if (rulerMode) {
      onRulerPoint(p);
      return;
    }
    const lvl = lodOf(v.scale, zoomThreshold12, grid.zoom_threshold, visibleScales);
    const R = lvl === "6m" ? radius6(grid.hex_radius_px) : lvl === "24m" ? radius24(grid.hex_radius_px) : grid.hex_radius_px;
    const { q, r } = pixelToAxial(p.x, p.y, grid.orientation, R, grid.offset_x, grid.offset_y);
    onSelect({ scale: lvl, q, r });
  };

  const lodNow: HexScale | null = view
    ? lodOf(view.scale, zoomThreshold12, grid.zoom_threshold, visibleScales)
    : null;
  const center = () => ({ x: size.w / 2, y: size.h / 2 });
  const animRef = useRef<number | null>(null);

  /** Плавно выставляет зум слоя вокруг центра экрана. */
  const goToLayer = (layer: HexScale) => {
    const t6 = grid.zoom_threshold;
    const lo = Math.min(zoomThreshold12, t6);
    const hi = Math.max(zoomThreshold12, t6);
    const target = clampScale(
      layer === "24m" ? lo * 0.8 : layer === "12m" ? Math.sqrt(lo * hi) : hi * 1.1,
    );
    const v0 = viewRef.current;
    if (!v0) return;
    const { x: cx, y: cy } = center();
    const s0 = v0.scale;
    let t0: number | null = null;
    if (animRef.current !== null) cancelAnimationFrame(animRef.current);
    const step = (now: number) => {
      if (t0 === null) t0 = now;
      const t = Math.min(1, (now - t0) / 220);
      const e = 1 - (1 - t) * (1 - t);
      const sNew = s0 * Math.pow(target / s0, e);
      setView((v) => {
        if (!v) return v;
        const k = sNew / v.scale;
        return { scale: sNew, ...clampPan(cx - (cx - v.tx) * k, cy - (cy - v.ty) * k, sNew) };
      });
      animRef.current = t < 1 ? requestAnimationFrame(step) : null;
    };
    animRef.current = requestAnimationFrame(step);
  };
  useEffect(
    () => () => {
      if (animRef.current !== null) cancelAnimationFrame(animRef.current);
    },
    [],
  );

  return (
    <div ref={wrapRef} className="relative w-full h-full min-h-[360px] bg-zinc-950 overflow-hidden rounded-lg border border-zinc-800">
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 w-full h-full touch-none ${rulerMode ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"}`}
        style={{ width: size.w, height: size.h }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (dragRef.current = null)}
      />
      <div className="absolute top-3 left-3 flex flex-col gap-1.5">
        {[
          { label: "Приблизить", icon: Plus, onClick: () => zoomAt(center().x, center().y, 1.25) },
          { label: "Отдалить", icon: Minus, onClick: () => zoomAt(center().x, center().y, 0.8) },
          { label: "Вписать в экран", icon: Maximize, onClick: () => setView(fitView(size.w, size.h)) },
        ].map(({ label, icon: Icon, onClick }) => (
          <button
            key={label}
            type="button"
            title={label}
            aria-label={label}
            onClick={onClick}
            className="w-8 h-8 rounded-lg bg-zinc-900/90 border border-zinc-700 text-zinc-200 hover:bg-zinc-800 flex items-center justify-center cursor-pointer"
          >
            <Icon className="w-4 h-4" />
          </button>
        ))}
      </div>
      <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-zinc-900/90 border border-zinc-700 text-xs text-zinc-200">
        <span>{lodNow === "6m" ? "6 миль" : lodNow === "24m" ? "24 мили" : "12 миль"}</span>
        <span className="inline-flex gap-1 ml-2 align-middle">
          {visibleScales.map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => goToLayer(l)}
              className={`px-1.5 rounded border text-[11px] cursor-pointer ${
                lodNow === l ? "bg-sky-600 border-sky-500 text-white" : "bg-zinc-800 border-zinc-700 text-zinc-300 hover:bg-zinc-700"
              }`}
            >
              {l.replace("m", "м")}
            </button>
          ))}
        </span>
        {view && <span className="text-zinc-500 ml-2">×{view.scale.toFixed(2)}</span>}
      </div>
      {rulerMode && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-lg bg-rose-950/90 border border-rose-700 text-xs text-rose-200">
          Режим линейки: кликните точку {rulerA && !rulerB ? "B" : "A"}
        </div>
      )}
    </div>
  );
}
