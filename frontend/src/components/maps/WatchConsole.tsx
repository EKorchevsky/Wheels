"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { rollDice } from "@/lib/diceRoller";
import { fetchTables, rollTable } from "@/lib/encounterApi";
import { cellKey, moveParty, resolveEffective } from "@/lib/mapApi";
import type { RollResult, TableSummary } from "@/types/encounters";
import type {
  DangerLevel,
  GridParams,
  HexCell,
  HexcrawlRulesetConfig,
  HexcrawlWatchState,
  HexMapSummary,
  PartyState,
  SelectedHex,
  WatchRow,
  WatchTick,
} from "@/types/maps";
import { DANGER_LABELS } from "./HexInfoPanel";
import TerrainCheatsheet from "./TerrainCheatsheet";
import { advanceRoute, bankMiles, findHexRoute, getHexMaxSpeed, hexesOnScale, routeStats, routeSummary, type HexRoute } from "@/lib/hexRoute";
import {
  HEX_MILES,
  isAdjacentToParty,
  parseHexId,
  partyHexAtTarget,
  rollWeather,
  terrainRule,
  dailyTravelLimit,
  travelPaces,
} from "@/lib/terrainRules";

const BTN = "px-2.5 py-1 rounded-lg text-xs font-medium text-white disabled:opacity-50 cursor-pointer";
const BTN_P = `${BTN} bg-sky-600 hover:bg-sky-500`;
const BTN_S = `${BTN} bg-zinc-700 hover:bg-zinc-600`;
const INPUT = "bg-zinc-950 border border-zinc-700 rounded px-1.5 py-1 text-xs text-zinc-100";

function NumField({
  value,
  onChange,
  className = "w-16",
}: {
  value: number;
  onChange: (n: number) => void;
  className?: string;
}) {
  return (
    <input
      type="number"
      value={Number.isFinite(value) ? value : 0}
      onChange={(e) => onChange(Number(e.target.value))}
      className={`${INPUT} ${className}`}
    />
  );
}

function reactionLabel(rs: HexcrawlRulesetConfig, total: number): string {
  const e = rs.wandering_details.reaction_table.find(
    (x) => (x.min === null || total >= x.min) && (x.max === null || total <= x.max),
  );
  return e?.label ?? "";
}

const VIS_LABEL = { poor: "Плохая", moderate: "Средняя", clear: "Ясная" } as const;
type Visibility = keyof typeof VIS_LABEL;
type Outcome = "none" | "wandering" | "exploration";
type Row = WatchRow;
// В watch_state «кубики не брошены» хранится пустым объектом
const decodeRows = (stored: Partial<Row>[]): (Row | null)[] => stored.map((r) => ("d1" in r ? (r as Row) : null));
const encodeRows = (rows: (Row | null)[]): Partial<Row>[] => rows.map((r) => r ?? {});

interface Props {
  mapId: number;
  mapWidth: number;
  mapHeight: number;
  hubIds: string[];
  paceKey: string;
  onPaceChange: (key: string) => void;
  grid: GridParams;
  cells: Map<string, HexCell>;
  selected: SelectedHex | null;
  onSelect: (hex: SelectedHex) => void;
  party: PartyState | null;
  day: number;
  ruleset: HexcrawlRulesetConfig;
  watchState: HexcrawlWatchState;
  playerMode: boolean;
  onMoved: (map: HexMapSummary, cell: HexCell | null) => void;
  onSave: (day: number, ws: HexcrawlWatchState) => Promise<void>;
}


function Spoiler({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-t border-zinc-800 pt-1">
      <button type="button" onClick={() => setOpen(!open)} className="text-xs text-zinc-400 cursor-pointer">
        {open ? "▾" : "▸"} {title}
      </button>
      {open && <div className="pt-1 space-y-2 text-xs text-zinc-300">{children}</div>}
    </div>
  );
}

export default function WatchConsole(p: Props) {
  const { mapId, grid, cells, selected, party, paceKey, ruleset: rs, playerMode } = p;
  const [day, setDay] = useState(p.day);
  const [ws, setWs] = useState<HexcrawlWatchState>(p.watchState);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tables, setTables] = useState<TableSummary[]>([]);
  // Идёт цепочка ходов: кнопки заблокированы и между отдельными запросами
  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  // null — кубики этой вахты ещё не брошены
  const rows = decodeRows(ws.watch_rows);
  // Отсекает ответ таблицы, пришедший после перехода к другой вахте
  const detailsSeq = useRef(0);
  const [sel, setSel] = useState<{ i: number; kind: "encounter" | "location" } | null>(null);

  const [expired, setExpired] = useState<string[] | null>(null);
  const [newTick, setNewTick] = useState({ label: "", n: 6 });
  const [editDice, setEditDice] = useState(false);

  // Детали встречи
  const [signRoll, setSignRoll] = useState<number | null>(null);
  const [signKind, setSignKind] = useState("");
  const [vis, setVis] = useState<Visibility>("moderate");
  const [distFt, setDistFt] = useState<number | null>(null);
  const [reactRoll, setReactRoll] = useState<number | null>(null);
  const [reactMod, setReactMod] = useState(0);
  const [reactLabel, setReactLabel] = useState("");
  const [stealth, setStealth] = useState(12);
  const [tableId, setTableId] = useState<number | null>(null);
  const [tableTouched, setTableTouched] = useState(false);
  const [tableRoll, setTableRoll] = useState<RollResult | null>(null);
  const [note, setNote] = useState("");

  useEffect(() => {
    if (playerMode) return;
    fetchTables()
      .then(setTables)
      .catch(() => setTables([]));
  }, [playerMode]);

  const here = useMemo(() => {
    if (!party) return null;
    const eff = resolveEffective(cells, { scale: "6m", q: party.q, r: party.r }, grid);
    const own = cells.get(cellKey("6m", party.q, party.r)) ?? null;
    const parentCell = eff.parent ? (cells.get(cellKey("12m", eff.parent.q, eff.parent.r)) ?? null) : null;
    return { eff, own, parentCell };
  }, [party, cells, grid]);

  const ec = rs.encounter_check;
  const danger = here?.eff.danger_level ?? null;
  const biome = here?.eff.biome ?? null;
  const effTable = here?.eff.encounter_table_id ?? null;
  const activeTableId = tableTouched ? tableId : effTable;
  const orders = ws.standing_orders;
  const dieFor = (d: string | null) => (d && ec.dice_by_danger?.[d as DangerLevel]) || ec.dice;
  const dieFormula = dieFor(danger);
  const watcher = orders.filter((o) => o.role === "Дозорный").sort((a, b) => b.passive_perception - a.passive_perception)[0];
  const h = rs.hours_per_watch;

  // Маршрут: target_hex_id — конечная цель, route_hex_ids — оставшиеся гексы до неё
  const target = parseHexId(ws.target_hex_id);
  const route = target
    ? ws.route_hex_ids[ws.route_hex_ids.length - 1] === ws.target_hex_id
      ? ws.route_hex_ids
      : [ws.target_hex_id!]
    : [];
  const nextHex = parseHexId(route[0] ?? null);
  const targetOwn = target ? (cells.get(cellKey(target.scale, target.q, target.r)) ?? null) : null;
  const paces = travelPaces(rs.paces);
  const wanted = Math.max(0, paces.findIndex((x) => x.key === paceKey));
  const desiredMiles = paces[wanted].miles;
  const maxSpeed = (hex: SelectedHex) => getHexMaxSpeed(hex, cells, grid, paces);
  const travelLimit = dailyTravelLimit(h);
  /** Темп вахты: желаемый, но не выше потолка следующего гекса. */
  const paceTo = (hex: SelectedHex | null) => {
    const max = hex ? maxSpeed(hex) : 0;
    if (!max || max >= desiredMiles) return paces[wanted];
    return paces.find((x) => x.miles === max) ?? paces[wanted];
  };
  const travelKey: string = paceTo(nextHex).key;
  const stats = routeStats(route, cells, grid, desiredMiles, ws.progress_miles, ws.banked_miles, paces);
  const paceOf = (k: string) => rs.paces[k] ?? Object.values(rs.paces)[0];
  // current_watch — следующая свободная вахта; больше числа вахт = день исчерпан
  const nextIdx = ws.current_watch - 1;
  const dayDone = nextIdx >= rs.watches_per_day;
  const targetLabel = target ? (targetOwn?.region_name ?? `${target.scale} (${target.q}, ${target.r})`) : "";
  // Слой «П»; если позицию сменили извне и она не в центре гекса слоя — считаем 6m
  const scaleStep = HEX_MILES[ws.party_scale] / 6;
  const partyScale = party && party.q % scaleStep === 0 && party.r % scaleStep === 0 ? ws.party_scale : "6m";
  const partyHex: SelectedHex | null = party
    ? { scale: partyScale, q: party.q / (HEX_MILES[partyScale] / 6), r: party.r / (HEX_MILES[partyScale] / 6) }
    : null;
  const partyHexId = partyHex ? cellKey(partyHex.scale, partyHex.q, partyHex.r) : null;
  /** Шаг возможен только на соседний гекс того же слоя. */
  const canStep = (hex: SelectedHex) => !!party && hex.scale === partyScale && isAdjacentToParty(hex, party, grid);
  const selectedId = selected ? cellKey(selected.scale, selected.q, selected.r) : null;
  const canGo = !!selected && !!party && selected.scale === partyScale && selectedId !== partyHexId;
  const stepTo = selected && canStep(selected) && maxSpeed(selected) > 0 ? selected : null;
  const otherScale = party && selected && selected.scale !== partyScale ? selected.scale : null;
  const targetBlocked = !!target && (!nextHex || !canStep(nextHex) || !!stats?.blocked);
  const hubsHere = p.hubIds.filter((id) => parseHexId(id)?.scale === partyScale);
  const canGoHome = !!partyHex && hubsHere.length > 0 && !hubsHere.includes(partyHexId!);
  const forced = ws.travel_watches_today > travelLimit;
  const fmt = (x: number) => `${String(x % 24).padStart(2, "0")}:00`;
  const hoursOf = (i: number) => `${fmt(i * h)}–${fmt((i + 1) * h)}`;
  /** Исход вахты; незакрытые пересчитываются при смене темпа без переброса. */
  const outcomeOf = (r: Row): { outcome: Outcome; useD2: boolean } => {
    const cond = r.done ?? { pace: travelKey, moving: true, danger };
    const encMode = paceOf(cond.pace).encounter_mode ?? "normal";
    const wandMode = paceOf(cond.pace).wandering_mode ?? "normal";
    const wandRolls = cond.danger ? (ec.wandering_rolls_by_danger[cond.danger as DangerLevel] ?? []) : [];
    const w1 = wandRolls.includes(r.d1);
    const w2 = wandRolls.includes(r.d2);
    const e1 = ec.exploration_rolls.includes(r.d1);
    const e2 = ec.exploration_rolls.includes(r.d2);
    const canExplore = !ec.exploration_requires_movement || cond.moving;
    let wand = w1;
    let expl = e1;
    if (encMode === "advantage") {
      wand = w1 || w2;
      expl = e1 || e2;
    } else if (wandMode === "disadvantage") {
      wand = w1 && w2;
    }
    const outcome: Outcome = wand ? "wandering" : expl && canExplore ? "exploration" : "none";
    return { outcome, useD2: encMode === "advantage" || wandMode === "disadvantage" };
  };

  const patchWs = (patch: Partial<HexcrawlWatchState>) => setWs((w) => ({ ...w, ...patch }));
  const setTicks = (f: (t: WatchTick[]) => WatchTick[]) => patchWs({ ticks: f(ws.ticks) });
  const errMsg = (e: unknown) => (e instanceof Error ? e.message : "Ошибка");

  const save = async (d = day, w = ws) => {
    setBusy(true);
    setError(null);
    try {
      await p.onSave(d, w);
      return true;
    } catch (e) {
      setError(errMsg(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const changeDay = (d: number) => {
    const nd = Math.max(0, d);
    setDay(nd);
    void save(nd, ws);
  };

  const move = async (payload: Parameters<typeof moveParty>[1]) => {
    setBusy(true);
    setError(null);
    try {
      const { cell, ...map } = await moveParty(mapId, payload);
      p.onMoved(map, cell);
      return true;
    } catch (e) {
      setError(errMsg(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const commit = async (w: HexcrawlWatchState) => {
    setWs(w);
    return save(day, w);
  };
  const noRoute = { target_hex_id: null, route_hex_ids: [], progress_miles: 0 };
  const place = async () => {
    if (!selected) return;
    const { q, r } = partyHexAtTarget(selected);
    const ok = await move({ party_q6: q, party_r6: r });
    if (ok) {
      setNotice(null);
      await commit({ ...ws, ...noRoute, banked_miles: 0, party_scale: selected.scale });
    }
  };

  const hexMap = () => hexesOnScale(partyScale, cells, grid, p.mapWidth, p.mapHeight, paces);
  const setRoute = (found: HexRoute) => {
    setNotice(null);
    setError(null);
    // Пройденная часть шага сохраняется, только если первый гекс не изменился
    void commit({
      ...ws,
      target_hex_id: found.ids[found.ids.length - 1],
      route_hex_ids: found.ids,
      progress_miles: found.ids[0] === route[0] ? ws.progress_miles : 0,
    });
  };
  const goHere = () => {
    if (!canGo || !selected || !partyHex) return;
    const found = findHexRoute(partyHex, selected, hexMap(), desiredMiles);
    if (found) setRoute(found);
    else setError("Пешего пути до этого гекса нет (вода без дороги или край карты)");
  };
  const goHome = () => {
    if (!canGoHome || !partyHex) return;
    const hexes = hexMap();
    let nearest: HexRoute | null = null;
    for (const id of hubsHere) {
      const hub = parseHexId(id);
      const found = hub ? findHexRoute(partyHex, hub, hexes, desiredMiles) : null;
      if (found && (!nearest || found.cost < nearest.cost)) nearest = found;
    }
    if (nearest) setRoute(nearest);
    else setError("Пешего пути ни до одной базы нет");
  };

  /** Проверяет и закрывает следующую свободную вахту; hex — где партия после неё. */
  const closeWatch = async (
    w: HexcrawlWatchState,
    paceUsed: string,
    action: string,
    hex: PartyState | null,
    arrived: boolean,
  ) => {
    const prior = decodeRows(w.watch_rows);
    const i = w.current_watch - 1;
    const eff = hex ? resolveEffective(cells, { scale: "6m", q: hex.q, r: hex.r }, grid) : null;
    const hexDanger = eff?.danger_level ?? null;
    const die = dieFor(hexDanger);
    const row: Row = {
      d1: prior[i]?.d1 ?? rollDice(die)?.total ?? 0,
      d2: prior[i]?.d2 ?? rollDice(die)?.total ?? 0,
      done: { pace: paceUsed, moving: true, danger: hexDanger, biome: eff?.biome ?? null, action },
    };
    const nextRows = Array.from({ length: rs.watches_per_day }, (_, j) => prior[j] ?? null);
    nextRows[i] = row;
    const { outcome } = outcomeOf(row);
    if (arrived || outcome !== "none") {
      resetDetails();
      setSel(outcome === "none" ? null : { i, kind: outcome === "exploration" ? "location" : "encounter" });
    }
    const seq = detailsSeq.current;
    const closed = { ...w, current_watch: Math.min(i + 2, 48), watch_rows: encodeRows(nextRows) };
    const ok = await commit(closed);
    const table = eff?.encounter_table_id ?? null;
    if (outcome === "wandering" && table !== null) await doTable(table, seq);
    return { ok, w: closed, outcome };
  };

  /** Ведёт «П» по маршруту time вахт; излишек после перехода уходит в остаток вахты. */
  const walk = async (w: HexcrawlWatchState, path: string[], from: PartyState | null, time: number) => {
    const size = HEX_MILES[parseHexId(path[0])!.scale];
    // У каждого гекса свой потолок скорости
    const speeds = path.map((id) => Math.min(desiredMiles, maxSpeed(parseHexId(id)!)));
    const step = advanceRoute(speeds, size, w.progress_miles, time);
    let hex = from;
    let moved = 0;
    let last: SelectedHex | null = null;
    for (; moved < step.passed; moved++) {
      const to = parseHexId(path[moved])!;
      const pos = partyHexAtTarget(to);
      if (!(await move({ party_q6: pos.q, party_r6: pos.r, auto_explore: true }))) break;
      hex = pos;
      last = to;
    }
    const failed = moved < step.passed;
    // Сбой на первом же гексе — состояние не меняем
    if (failed && moved === 0) return null;
    const rest = path.slice(moved);
    const arrived = rest.length === 0;
    if (arrived && last) p.onSelect(last);
    return {
      hex,
      arrived,
      failed,
      w: {
        ...w,
        target_hex_id: arrived ? null : path[path.length - 1],
        route_hex_ids: rest,
        progress_miles: step.progress,
        banked_miles: bankMiles(failed ? advanceRoute(speeds.slice(0, moved), size, w.progress_miles, time).left : step.left, desiredMiles),
        party_scale: last?.scale ?? w.party_scale,
      },
    };
  };

  const exclusive = async (fn: () => Promise<void>) => {
    if (runningRef.current) return;
    runningRef.current = true;
    setRunning(true);
    setNotice(null);
    try {
      await fn();
    } finally {
      runningRef.current = false;
      setRunning(false);
    }
  };

  /** Движение только на остатке: без новой вахты и усталости. */
  const walkBanked = () =>
    exclusive(async () => {
      if (ws.banked_miles <= 0) return;
      let path = route;
      let w = ws;
      if (path.length === 0 || targetBlocked) {
        if (!stepTo) return;
        path = [cellKey(stepTo.scale, stepTo.q, stepTo.r)];
        w = { ...ws, progress_miles: 0 };
      }
      const res = await walk({ ...w, banked_miles: 0 }, path, party, ws.banked_miles / desiredMiles);
      if (res) await commit(res.w);
    });

  /** Одна вахта пути из состояния w; lost — сбились с пути, мили не начисляются. */
  const stepWatch = async (
    w: HexcrawlWatchState,
    path: string[],
    hex: PartyState | null,
    lost: boolean,
  ) => {
    const pace = paceTo(parseHexId(path[0]));
    const started = { ...w, route_hex_ids: path, travel_watches_today: w.travel_watches_today + 1 };
    // Сбились с пути: мили не начисляются, остаток сохраняется
    const res = lost
      ? { w: started, hex, arrived: false, failed: false }
      : await walk({ ...started, banked_miles: 0 }, path, hex, 1 + w.banked_miles / desiredMiles);
    if (!res) return null;
    const closed = await closeWatch(res.w, pace.key, lost ? "сбились" : "путь", res.hex, res.arrived);
    return { ...closed, hex: res.hex, arrived: res.arrived, ok: closed.ok && !res.failed };
  };
  const travelWatch = (lost: boolean) =>
    exclusive(async () => {
      if (!target || targetBlocked || dayDone) return;
      await stepWatch(ws, route, party, lost);
    });

  /** Вахты подряд: стоп на цели, событии или лимите 8 часов. */
  const autoTravel = () =>
    exclusive(async () => {
      if (!target || targetBlocked || dayDone) return;
      const limit = "Достигнут лимит 8 ч (далее Тел. DC 11+)";
      let state = { w: ws, hex: party };
      for (let n = 0; n < rs.watches_per_day; n++) {
        if (state.w.travel_watches_today >= travelLimit) {
          setNotice(limit);
          return;
        }
        if (state.w.current_watch > rs.watches_per_day) {
          setNotice("Все вахты дня закрыты");
          return;
        }
        const path = n === 0 ? route : state.w.route_hex_ids;
        const res = await stepWatch(state.w, path, state.hex, false);
        if (!res || !res.ok) return;
        if (res.arrived) {
          setNotice("Партия прибыла на место");
          return;
        }
        if (res.outcome !== "none") {
          setNotice(`Остановка: событие в вахте В${res.w.current_watch - 1}`);
          return;
        }
        state = { w: res.w, hex: res.hex };
      }
      if (state.w.travel_watches_today >= travelLimit) setNotice(limit);
    });

  /** Вахта на месте: изучение текущего гекса, в счётчик пути не идёт. */
  const exploreWatch = async () => {
    if (!party || dayDone) return;
    await closeWatch(ws, "explore", "исслед.", party, false);
  };
  const markExplored = () => {
    if (party) void move({ party_q6: party.q, party_r6: party.r, auto_explore: true });
  };
  const resetDetails = () => {
    detailsSeq.current += 1;
    setSignRoll(null);
    setSignKind("");
    setDistFt(null);
    setReactRoll(null);
    setReactLabel("");
    setTableRoll(null);
    setTableTouched(false);
    setNote("");
    setEditDice(false);
  };

  const rollDay = () => {
    const rolled = Array.from({ length: rs.watches_per_day }, (_, i) =>
      i < nextIdx
        ? (rows[i] ?? null)
        : { d1: rollDice(dieFormula)?.total ?? 0, d2: rollDice(dieFormula)?.total ?? 0 },
    );
    void commit({ ...ws, watch_rows: encodeRows(rolled) });
    setSel(null);
    resetDetails();
  };
  const setRow = (i: number, patch: Partial<Row>) =>
    void commit({ ...ws, watch_rows: encodeRows(rows.map((x, j) => (j === i && x ? { ...x, ...patch } : x))) });
  const openRow = (i: number, kind: "encounter" | "location") => {
    resetDetails();
    setSel({ i, kind });
  };

  const rollSign = () => {
    const r = rollDice(rs.wandering_details.sign_lair_dice);
    if (!r) return;
    setSignRoll(r.total);
    applySign(r.total);
  };
  const applySign = (v: number) =>
    setSignKind(
      rs.wandering_details.sign_rolls.includes(v) ? "Следы" : rs.wandering_details.lair_rolls.includes(v) ? "Логово" : "Встреча",
    );
  const rollDist = () => {
    const r = rollDice(rs.wandering_details.distance_dice);
    if (r) setDistFt(r.total * rs.wandering_details.distance_multipliers[vis]);
  };
  const rollReact = () => {
    const r = rollDice(rs.wandering_details.reaction_dice);
    if (!r) return;
    setReactRoll(r.total);
    setReactLabel(reactionLabel(rs, r.total + reactMod));
  };
  const doTable = async (id: number | null = activeTableId, seq = detailsSeq.current) => {
    if (id === null) {
      setError("Таблица энкаунтеров не выбрана");
      return;
    }
    try {
      const result = await rollTable(id, {});
      if (seq === detailsSeq.current) setTableRoll(result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось бросить таблицу");
    }
  };
  /** Дистанция обнаружения по местности гекса вахты ("2d10 × 10 фт."). */
  const rollTerrainDist = () => {
    const row = sel ? rows[sel.i] : null;
    const m = terrainRule(row?.done ? row.done.biome : biome)?.dist.match(/^(\d+d\d+) × (\d+)/);
    const r = m ? rollDice(m[1]) : null;
    if (m && r) setDistFt(r.total * Number(m[2]));
    else rollDist();
  };
  const genDetails = async () => {
    rollSign();
    rollTerrainDist();
    rollReact();
    await doTable();
  };

  const logEntry = (watch: number, summary: string) => ({
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    day,
    watch,
    summary,
  });
  const addToLog = () => {
    if (!sel) return;
    const parts = [
      sel.kind === "location" ? "Локация" : "Встреча",
      signKind,
      tableRoll && !tableRoll.is_empty ? (tableRoll.title ?? "Столкновение") : "",
      note.trim(),
    ].filter(Boolean);
    const w = { ...ws, log: [logEntry(sel.i + 1, parts.join(" · ")), ...(ws.log ?? [])].slice(0, 30) };
    setWs(w);
    setNote("");
    void save(day, w);
  };

  const nextDay = async () => {
    const n = rs.watches_per_day;
    const next = ws.ticks.map((t) => ({ ...t, remaining_watches: Math.max(0, t.remaining_watches - n) }));
    setExpired(next.filter((t) => t.remaining_watches === 0).map((t) => t.label));
    const w = { ...ws, ticks: next, current_watch: 1, travel_watches_today: 0, banked_miles: 0, watch_rows: [], weather: rollWeather() };
    const d = day + 1;
    setDay(d);
    setWs(w);
    setSel(null);
    setNotice(null);
    resetDetails();
    await save(d, w);
  };

  if (playerMode) {
    return (
      <section className="space-y-1">
        <h3 className="text-sm font-semibold text-zinc-200">Путешествие</h3>
        <p className="text-xs text-zinc-400">
          День {p.day} · Партия:{" "}
          <span className="text-zinc-100">{party ? `6m (${party.q}, ${party.r})` : "не размещена"}</span>
        </p>
      </section>
    );
  }

  const selRow = sel ? (rows[sel.i] ?? null) : null;
  const selPace = paceOf(selRow?.done?.pace ?? travelKey);
  const passive = (watcher?.passive_perception ?? 10) + selPace.perception_mod;
  const canExploreHere = !!party && (!target || ws.progress_miles === 0);

  return (
    <section className="space-y-3">
      {/* Шапка */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1 flex-wrap text-xs text-zinc-400">
          <span className="font-semibold text-zinc-200">День</span>
          <button type="button" className={BTN_S} disabled={busy} onClick={() => changeDay(day - 1)}>-1</button>
          <NumField className="w-14" value={day} onChange={changeDay} />
          <button type="button" className={BTN_S} disabled={busy} onClick={() => changeDay(day + 1)}>+1</button>
          <span className="ml-auto px-2 py-0.5 rounded bg-zinc-800 text-zinc-100" title={danger ? `Опасность: ${danger}` : "Опасность не задана"}>
            {dieFormula}
          </span>
        </div>
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <span className="flex-1">
            Партия: <span className="text-zinc-100">{party ? `6m (${party.q}, ${party.r})` : "не размещена"}</span>
            {party && <> · {biome ?? "—"} · {danger ? (DANGER_LABELS[danger as DangerLevel] ?? danger) : "—"}</>}
          </span>
          <button type="button" disabled={busy || running || !selected} onClick={place} className={BTN_S}>
            Поставить партию сюда
          </button>
        </div>
      </div>

      {/* Переход */}
      <div className="border border-zinc-700 rounded-lg p-2 space-y-2 text-xs text-zinc-300">
        {canGo && selected && (selectedId !== ws.target_hex_id || targetBlocked) && (
          <div className="space-y-1">
            <TerrainCheatsheet
              biome={resolveEffective(cells, selected, grid).biome}
              hasRoad={cells.get(cellKey(selected.scale, selected.q, selected.r))?.has_road ?? false}
            />
            <button type="button" disabled={busy || running} onClick={goHere} className={`${BTN_P} w-full`}>
              Идти сюда ({selected.q}, {selected.r})
            </button>
          </div>
        )}
        {otherScale && (
          <p className="text-amber-300">Другой масштаб ({otherScale}) — используйте «Поставить партию сюда»</p>
        )}
        <button
          type="button"
          disabled={busy || running || !canGoHome}
          title={canGoHome ? "Ближайшая по времени база" : "Нет другой базы на этом масштабе или партия уже на базе"}
          onClick={goHome}
          className={`${BTN_S} w-full`}
        >
          ⌂ На базу
        </button>
        <div className="space-y-1">
          <span className="text-zinc-400">Темп группы</span>
          <div className="grid grid-cols-3 gap-1">
            {paces.map((x, i) => (
              <button
                key={x.key}
                type="button"
                disabled={running}
                onClick={() => p.onPaceChange(x.key)}
                className={`${BTN} px-1 py-1.5 whitespace-nowrap ${i === wanted ? "bg-sky-600" : "bg-zinc-700 hover:bg-zinc-600"}`}
              >
                {x.label} ({x.miles} м)
              </button>
            ))}
          </div>
        </div>
        {target && nextHex ? (
          <>
            <p>
              Маршрут → <span className="text-zinc-100">{targetLabel}</span> · гексов: {route.length}
              {stats && !stats.blocked && ` · ${routeSummary(stats)}`}
            </p>
            <p>
              До следующего гекса: <span className="text-zinc-100">{ws.progress_miles} / {HEX_MILES[nextHex.scale]} миль</span>
            </p>
            <TerrainCheatsheet
              biome={resolveEffective(cells, nextHex, grid).biome}
              hasRoad={cells.get(cellKey(nextHex.scale, nextHex.q, nextHex.r))?.has_road ?? false}
            />
            {stats?.slowTo && <p className="text-amber-300">Участок замедлит до {stats.slowTo} м/вахта</p>}
            {targetBlocked && (
              <p className="text-amber-300">Маршрут устарел или перекрыт — постройте заново («Идти сюда») или отмените (×).</p>
            )}
            <div className="h-2 rounded bg-zinc-800 overflow-hidden">
              <div className="h-full bg-sky-500" style={{ width: `${Math.min(100, (ws.progress_miles / HEX_MILES[nextHex.scale]) * 100)}%` }} />
            </div>
            <div className="flex gap-1">
              <button type="button" disabled={busy || running || dayDone || targetBlocked} onClick={() => travelWatch(false)} className={`${BTN_P} flex-1 py-1.5`}>
                Вахта: идём
              </button>
              <button type="button" disabled={busy || running || dayDone || targetBlocked} onClick={() => travelWatch(true)} className={`${BTN_S} flex-1 py-1.5`}>
                Сбились с пути
              </button>
              <button
                type="button"
                disabled={busy || running}
                title="Отменить переход"
                onClick={() => commit({ ...ws, ...noRoute })}
                className={BTN_S}
              >
                ×
              </button>
            </div>
            <button type="button" disabled={busy || running || dayDone || targetBlocked} onClick={autoTravel} className={`${BTN} w-full py-1.5 bg-emerald-700 hover:bg-emerald-600`}>
              Авто-переход
            </button>
          </>
        ) : (
          !canGo && !otherScale && <p className="text-zinc-500">Выберите гекс на слое партии, чтобы проложить маршрут.</p>
        )}
        {notice && <p className="text-emerald-300 font-medium">{notice}</p>}
        {ws.banked_miles > 0 && (
          <div className="flex items-center gap-1 flex-wrap">
            <span className="rounded-md bg-amber-400 px-2 py-1 text-xs font-bold text-zinc-950">
              Остаток вахты: {ws.banked_miles} м
            </span>
            <button
              type="button"
              disabled={busy || running || (!stepTo && (!target || targetBlocked))}
              title={!stepTo && (!target || targetBlocked) ? "Выберите соседний с партией гекс" : "Без новой вахты и усталости"}
              onClick={walkBanked}
              className={`${BTN} flex-1 py-1.5 bg-amber-600 hover:bg-amber-500`}
            >
              Дойти на остатке
            </button>
          </div>
        )}
        {canExploreHere && (
          <button type="button" disabled={busy || running || dayDone} onClick={exploreWatch} className={`${BTN_S} w-full`}>
            Вахта: исследование гекса
          </button>
        )}
        <p className={forced ? "text-rose-400 font-medium" : "text-zinc-400"}>
          В пути сегодня: {ws.travel_watches_today} / {travelLimit} вахт · {dayDone ? "все вахты дня закрыты" : `следующая: В${ws.current_watch}`}
          {forced && " · Форсированный марш (Тел. DC 11+)"}
        </p>
        {ws.weather && (
          <div className="flex flex-wrap items-center gap-1">
            <span className="font-medium text-zinc-200">Погода:</span>
            {ws.weather.split(" · ").map((part) => (
              <span key={part} className="rounded-md border border-cyan-500 bg-cyan-950 px-1.5 py-0.5 text-xs font-semibold text-white">
                {part}
              </span>
            ))}
          </div>
        )}
        {expired !== null && expired.length > 0 && <p className="text-rose-300">Истекли: {expired.join(", ")}</p>}
      </div>

      {/* Вахты */}
      <div className="space-y-2">
        <div className="grid grid-cols-6 gap-1">
          {Array.from({ length: rs.watches_per_day }, (_, i) => {
            const r = rows[i] ?? null;
            const o = r ? outcomeOf(r).outcome : "none";
            const closed = i < nextIdx;
            const tone =
              o === "wandering"
                ? "border-orange-400 bg-orange-600 text-white"
                : o === "exploration"
                  ? "border-sky-400 bg-sky-600 text-white"
                  : closed
                    ? "border-zinc-700 bg-zinc-800 text-zinc-400"
                    : "border-zinc-700 text-zinc-200 hover:bg-zinc-800";
            const event = o === "wandering" ? "Встреча" : o === "exploration" ? "Локация" : null;
            return (
              <button
                key={i}
                type="button"
                title={[hoursOf(i), r?.done?.action, event].filter(Boolean).join(" · ")}
                aria-pressed={sel?.i === i}
                onClick={() => openRow(i, o === "exploration" ? "location" : "encounter")}
                className={`rounded border-2 py-1 text-xs font-semibold cursor-pointer ${tone} ${i === nextIdx ? "!border-white" : ""} ${sel?.i === i ? "ring-2 ring-amber-300" : ""}`}
              >
                В{i + 1}
                <span className="block text-[10px] font-normal leading-3">{o === "wandering" ? "⚔" : o === "exploration" ? "◈" : closed ? "✓" : "·"}</span>
              </button>
            );
          })}
        </div>
        {sel && (
          <div className="border border-zinc-700 rounded-lg p-2 space-y-2 text-xs text-zinc-300">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-zinc-100">
                Вахта {sel.i + 1} · {sel.kind === "location" ? "Локация" : "Встреча"}
                <span className="font-normal text-zinc-400">
                  {" "}{hoursOf(sel.i)}{selRow?.done && ` · ${selRow.done.action}`}
                </span>
              </span>
              <span className="flex items-center gap-1">
                {selRow && (
                  <button type="button" className={BTN_S} title="Кубики вахты" aria-expanded={editDice} onClick={() => setEditDice(!editDice)}>
                    ✎ {selRow.d1}/{selRow.d2}
                  </button>
                )}
                <button type="button" className={BTN_S} onClick={() => setSel({ ...sel, kind: sel.kind === "location" ? "encounter" : "location" })}>
                  ⇄
                </button>
                <button type="button" className={BTN_S} onClick={() => setSel(null)}>×</button>
              </span>
            </div>
            {editDice && selRow && (
              <div className="flex items-center gap-1">
                <span>Кубики</span>
                <NumField className="w-14" value={selRow.d1} onChange={(n) => setRow(sel.i, { d1: n })} />
                <span className={outcomeOf(selRow).useD2 ? "" : "opacity-40"}>
                  <NumField className="w-14" value={selRow.d2} onChange={(n) => setRow(sel.i, { d2: n })} />
                </span>
              </div>
            )}

            {sel.kind === "location" ? (
              <div className="space-y-1">
                <p>ДМ: {here?.own?.notes_dm || "—"}</p>
                <p>Игрокам: {here?.own?.notes_public || "—"}</p>
                {here?.parentCell && (
                  <p className="text-zinc-500">12m: {here.parentCell.notes_dm || "—"} / {here.parentCell.notes_public || "—"}</p>
                )}
                <button type="button" disabled={busy || !party} onClick={markExplored} className={BTN_S}>
                  Отметить разведанным
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <button type="button" className={BTN_P} onClick={genDetails}>Сгенерировать детали</button>
                <div className="flex items-center gap-1 flex-wrap">
                  <button type="button" className={BTN_S} onClick={rollSign}>Следы/Логово</button>
                  <NumField className="w-12" value={signRoll ?? 0} onChange={(n) => { setSignRoll(n); applySign(n); }} />
                  <select value={signKind} onChange={(e) => setSignKind(e.target.value)} className={INPUT}>
                    <option value="">—</option><option>Следы</option><option>Логово</option><option>Встреча</option>
                  </select>
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <select value={vis} onChange={(e) => setVis(e.target.value as Visibility)} className={INPUT}>
                    {(Object.keys(VIS_LABEL) as Visibility[]).map((v) => (
                      <option key={v} value={v}>{VIS_LABEL[v]} ×{rs.wandering_details.distance_multipliers[v]}</option>
                    ))}
                  </select>
                  <button type="button" className={BTN_S} onClick={rollDist}>Дистанция</button>
                  <NumField className="w-16" value={distFt ?? 0} onChange={setDistFt} /><span>фт</span>
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <button type="button" className={BTN_S} onClick={rollReact}>Реакция</button>
                  <NumField className="w-12" value={reactRoll ?? 0} onChange={(n) => { setReactRoll(n); setReactLabel(reactionLabel(rs, n + reactMod)); }} />
                  <span>мод.</span><NumField className="w-12" value={reactMod} onChange={setReactMod} />
                  <select value={reactLabel} onChange={(e) => setReactLabel(e.target.value)} className={INPUT}>
                    <option value="">—</option>
                    {rs.wandering_details.reaction_table.map((r) => <option key={r.label}>{r.label}</option>)}
                  </select>
                </div>
                <div className="flex items-center gap-1 flex-wrap">
                  <span>Скрытность</span><NumField className="w-12" value={stealth} onChange={setStealth} />
                  <span className={passive >= stealth ? "text-emerald-400" : "text-rose-300"}>
                    Вним. {passive} — {passive >= stealth ? "замечена" : "врасплох"}
                  </span>
                </div>
                <select
                  value={activeTableId ?? ""}
                  onChange={(e) => { setTableTouched(true); setTableId(e.target.value ? Number(e.target.value) : null); }}
                  className={`${INPUT} w-full`}
                >
                  <option value="">— таблица не выбрана —</option>
                  {tables.map((t) => <option key={t.id} value={t.id}>{t.name}{t.id === effTable ? " (гекс)" : ""}</option>)}
                </select>
                <button type="button" disabled={activeTableId === null} className={BTN_P} onClick={() => doTable()}>Бросить по таблице</button>
                {tableRoll && (
                  <div className="bg-zinc-950 border border-zinc-800 rounded p-2 space-y-0.5">
                    <p>Бросок {tableRoll.dice_formula}: <span className="text-zinc-100">{tableRoll.roll}</span></p>
                    <p className="text-zinc-100 font-medium">{tableRoll.is_empty ? "Ничего не происходит" : (tableRoll.title ?? "Столкновение")}</p>
                    {tableRoll.monsters.map((m) => <p key={m.monster_id}>{m.name} × {m.count}{m.in_lair ? " (в логове)" : ""}</p>)}
                    {tableRoll.distance_ft !== null && <p>Дистанция: {tableRoll.distance_ft} фт</p>}
                    {tableRoll.attitude && <p>Отношение: {tableRoll.attitude}</p>}
                    {tableRoll.difficulty && <p>Сложность: {tableRoll.difficulty} · {tableRoll.total_xp} XP</p>}
                  </div>
                )}
              </div>
            )}
            <div className="flex items-center gap-1">
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Заметка" className={`${INPUT} flex-1 min-w-0`} />
              <button type="button" disabled={busy} className={BTN_S} onClick={addToLog}>В журнал</button>
            </div>
          </div>
        )}
        <button type="button" disabled={busy || running || dayDone} onClick={rollDay} className={BTN_S}>
          Бросить день ({rs.watches_per_day} вахт)
        </button>
      </div>

      <div className="border-t border-zinc-800 pt-3 flex justify-end">
        <button
          type="button"
          disabled={busy || running}
          onClick={nextDay}
          className="px-3 py-1 rounded-lg text-xs border border-zinc-700 text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
        >
          Новый день →
        </button>
      </div>

      <Spoiler title={`Тики ДМ (${ws.ticks.length})`}>
        {ws.ticks.map((t) => (
          <div key={t.id} className="flex items-center gap-1">
            <span className={`flex-1 truncate ${t.remaining_watches === 0 ? "text-rose-300" : "text-zinc-200"}`}>{t.label}</span>
            <button type="button" className={BTN_S} onClick={() => setTicks((a) => a.map((x) => x.id === t.id ? { ...x, remaining_watches: Math.max(0, x.remaining_watches - 1) } : x))}>-1</button>
            <NumField className="w-12" value={t.remaining_watches} onChange={(n) => setTicks((a) => a.map((x) => x.id === t.id ? { ...x, remaining_watches: Math.max(0, n) } : x))} />
            <button type="button" className={BTN_S} onClick={() => setTicks((a) => a.map((x) => x.id === t.id ? { ...x, remaining_watches: x.remaining_watches + 1 } : x))}>+1</button>
            <button type="button" className={`${BTN} bg-rose-700 hover:bg-rose-600`} onClick={() => setTicks((a) => a.filter((x) => x.id !== t.id))}>×</button>
          </div>
        ))}
        <div className="flex items-center gap-1">
          <input value={newTick.label} onChange={(e) => setNewTick({ ...newTick, label: e.target.value })} placeholder="Название (в вахтах)" className={`${INPUT} flex-1 min-w-0`} />
          <NumField className="w-12" value={newTick.n} onChange={(n) => setNewTick({ ...newTick, n })} />
          <button
            type="button"
            className={BTN_P}
            disabled={!newTick.label.trim()}
            onClick={() => {
              setTicks((a) => [...a, { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, label: newTick.label.trim(), remaining_watches: Math.max(0, newTick.n), note: "" }]);
              setNewTick({ label: "", n: 6 });
            }}
          >
            +
          </button>
        </div>
        <button type="button" disabled={busy} onClick={() => save()} className={BTN_S}>Сохранить тики</button>
      </Spoiler>

      <Spoiler title={`Журнал (${(ws.log ?? []).length})`}>
        {(ws.log ?? []).length > 0 && (
          <button type="button" disabled={busy} className={`${BTN} bg-rose-700 hover:bg-rose-600`} onClick={() => { const w = { ...ws, log: [] }; setWs(w); void save(day, w); }}>
            Очистить
          </button>
        )}
        {(ws.log ?? []).map((l) => (
          <div key={l.id} className="flex items-start gap-1 text-zinc-500">
            <span className="flex-1">Д{l.day} В{l.watch}: {l.summary}</span>
            <button type="button" disabled={busy} className="text-rose-400 cursor-pointer" onClick={() => { const w = { ...ws, log: (ws.log ?? []).filter((x) => x.id !== l.id) }; setWs(w); void save(day, w); }}>×</button>
          </div>
        ))}
      </Spoiler>

      {error && <p className="text-xs text-rose-400">{error}</p>}
    </section>
  );
}
