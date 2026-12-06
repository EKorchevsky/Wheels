"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Maximize, Minus, Plus } from "lucide-react";
import { axialToPixel, getParent12mHex, hexCorners, pixelToAxial, radius6, type Point } from "@/lib/hexMath";
import { mapImageSrc } from "@/lib/mapApi";
import type { GridParams, HexCell, PartyState, SelectedHex } from "@/types/maps";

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
  selected: SelectedHex | null;
  cells: Map<string, HexCell>;
  onSelect: (hex: SelectedHex) => void;
  rulerMode: boolean;
  rulerA: Point | null;
  rulerB: Point | null;
  onRulerPoint: (p: Point) => void;
  party: PartyState | null;
  playerMode: boolean;
}

const MIN_SCALE = 0.05;
const MAX_SCALE = 12;
const DRAG_THRESHOLD = 4;

function clampScale(s: number) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
}

export default function HexMapCanvas({
  imageUrl,
  width,
  height,
  grid,
  selected,
  cells,
  onSelect,
  rulerMode,
  rulerA,
  rulerB,
  onRulerPoint,
  party,
  playerMode,
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const sizeRef = useRef(size);
  const viewRef = useRef(view);
  const dragRef = useRef<{ x: number; y: number; tx: number; ty: number; moved: boolean } | null>(null);

  useEffect(() => {
    sizeRef.current = size;
    viewRef.current = view;
  });

  const fitView = useCallback(
    (w: number, h: number): View => {
      const scale = clampScale(Math.min(w / width, h / height) * 0.95);
      return { scale, tx: (w - width * scale) / 2, ty: (h - height * scale) / 2 };
    },
    [width, height],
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
      setView((v) => v ?? fitView(w, h));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [fitView]);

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
      return { scale, tx: cx - (cx - v.tx) * k, ty: cy - (cy - v.ty) * k };
    });
  }, []);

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
    const showSix = view.scale >= grid.zoom_threshold;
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

    const cells12: { c: Point }[] = [];
    forEachHex(R12, (_q, _r, c) => cells12.push({ c }));

    if (showSix) {
      const R6 = radius6(R12);
      const cells6: { c: Point }[] = [];
      forEachHex(R6, (_q, _r, c) => cells6.push({ c }));
      tracePath(R6, cells6);
      ctx.strokeStyle = "rgba(228,228,231,0.28)";
      ctx.lineWidth = px;
      ctx.stroke();
      tracePath(R12, cells12);
      ctx.strokeStyle = "rgba(250,204,21,0.6)";
      ctx.lineWidth = 2.5 * px;
      ctx.stroke();
    } else {
      tracePath(R12, cells12);
      ctx.strokeStyle = "rgba(228,228,231,0.5)";
      ctx.lineWidth = 1.2 * px;
      ctx.stroke();
    }

    // Данные ячеек: заливка/подписи (разреженно — только существующие записи)
    const R6 = radius6(R12);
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
    for (const cell of cells.values()) {
      if (cell.scale === "12m") {
        const c = axialToPixel(cell.q, cell.r, orientation, R12, ox, oy);
        if (!visible(c, R12)) continue;
        const tint = cell.tier ? TIER_COLORS[cell.tier] : null;
        const biomeTint = cell.biome ? biomeColor(cell.biome) : null;
        if (tint || biomeTint) fillHex(c, R12, showSix ? (tint ?? biomeTint)! + "14" : (tint ?? biomeTint)! + "30");
        const fs = Math.max(R12 * 0.2, 11 * px);
        const alpha = showSix ? 0.45 : 1;
        if (cell.region_name) label(cell.region_name, c.x, c.y - fs * 0.2, fs, "#f4f4f5", alpha);
        if (cell.tier) label(`T${cell.tier}`, c.x, c.y + fs * (cell.region_name ? 1.2 : 0), fs * 0.85, tint ?? "#e4e4e7", alpha);
      } else if (showSix) {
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

    // Выделение
    if (selected) {
      const drawSel = (scale: "12m" | "6m", q: number, r: number, color: string, fill: string, lw: number) => {
        const R = scale === "12m" ? R12 : radius6(R12);
        const pts = hexCorners(axialToPixel(q, r, orientation, R, ox, oy), R, orientation);
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < 6; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = color;
        ctx.lineWidth = lw * px;
        ctx.stroke();
      };
      drawSel(selected.scale, selected.q, selected.r, "#38bdf8", "rgba(56,189,248,0.25)", 3);
    }

    // Маркер партии: на 6m — центр гекса, на 12m — родительский 12-мильный гекс
    if (party) {
      const c = showSix
        ? axialToPixel(party.q, party.r, orientation, R6, ox, oy)
        : (() => {
            const pq = getParent12mHex(party.q, party.r, orientation, R12, ox, oy);
            return axialToPixel(pq.q, pq.r, orientation, R12, ox, oy);
          })();
      const rad = Math.max((showSix ? R6 : R12) * 0.32, 9 * px);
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
  }, [view, size, image, imageUrl, width, height, grid, selected, cells, rulerA, rulerB, party, playerMode]);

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
    dragRef.current = { x: e.clientX, y: e.clientY, tx: v.tx, ty: v.ty, moved: false };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    d.moved = true;
    setView((v) => (v ? { ...v, tx: d.tx + dx, ty: d.ty + dy } : v));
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
    const six = v.scale >= grid.zoom_threshold;
    const R = six ? radius6(grid.hex_radius_px) : grid.hex_radius_px;
    const { q, r } = pixelToAxial(p.x, p.y, grid.orientation, R, grid.offset_x, grid.offset_y);
    onSelect({ scale: six ? "6m" : "12m", q, r });
  };

  const showSix = view ? view.scale >= grid.zoom_threshold : false;
  const center = () => ({ x: size.w / 2, y: size.h / 2 });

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
        {showSix ? "6 миль" : "12 миль"}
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
