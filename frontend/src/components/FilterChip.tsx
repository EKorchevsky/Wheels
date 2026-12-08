"use client";

import React from "react";

export type FilterChipState = "none" | "include" | "exclude";

/** Левый клик: none -> include -> exclude -> none. */
export function nextChipState(state: FilterChipState): FilterChipState {
  return state === "none" ? "include" : state === "include" ? "exclude" : "none";
}

/** Правый клик: exclude <-> none, из include сразу в exclude. */
export function altChipState(state: FilterChipState): FilterChipState {
  return state === "exclude" ? "none" : "exclude";
}

export function chipState(value: string, include: string[], exclude: string[]): FilterChipState {
  return exclude.includes(value) ? "exclude" : include.includes(value) ? "include" : "none";
}

/** Состояние группы значений (пресета): общее для всех, иначе none. */
export function groupState(values: string[], include: string[], exclude: string[]): FilterChipState {
  if (values.every((v) => include.includes(v))) return "include";
  return values.every((v) => exclude.includes(v)) ? "exclude" : "none";
}

/** Переносит значения в нужный список; в обоих сразу значение не бывает. */
export function applyChipState(
  values: string[],
  state: FilterChipState,
  include: string[],
  exclude: string[],
): [string[], string[]] {
  const put = (list: string[], wanted: boolean) =>
    wanted
      ? [...list, ...values.filter((v) => !list.includes(v))]
      : list.filter((v) => !values.includes(v));
  return [put(include, state === "include"), put(exclude, state === "exclude")];
}

const NONE = "bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-zinc-200";
const INCLUDE = "bg-zinc-200 border-zinc-200 text-zinc-950 font-medium";
const EXCLUDE = "bg-red-500/20 border-red-500/60 text-red-200 font-medium";

type FilterChipProps = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "onChange" | "onClick"> & {
  state: FilterChipState;
  onChange: (state: FilterChipState) => void;
  /** Только none <-> include: для выбора, у которого нет смысла «исключить». */
  twoState?: boolean;
  includeClassName?: string;
  noneClassName?: string;
};

export default function FilterChip({
  state,
  onChange,
  twoState = false,
  includeClassName = INCLUDE,
  noneClassName = NONE,
  className = "px-2 py-1 rounded-lg text-xs",
  children,
  ...rest
}: FilterChipProps) {
  const color = state === "include" ? includeClassName : state === "exclude" ? EXCLUDE : noneClassName;
  return (
    <button
      {...rest}
      type="button"
      aria-pressed={state === "exclude" ? "mixed" : state === "include"}
      onClick={() =>
        onChange(twoState ? (state === "include" ? "none" : "include") : nextChipState(state))
      }
      onContextMenu={
        twoState
          ? undefined
          : (e) => {
              e.preventDefault();
              onChange(altChipState(state));
            }
      }
      className={`border transition cursor-pointer ${className} ${color}`}
    >
      {state === "exclude" && (
        <>
          <span aria-hidden="true">− </span>
          <span className="sr-only">исключено: </span>
        </>
      )}
      {children}
    </button>
  );
}
