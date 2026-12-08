import { SCHOOL_PRESETS, SPELL_SCHOOLS } from "@/lib/spellSchools";

export interface EnspelledConfig {
  is_enspelled: boolean;
  enspelled_schools: string[];
  enspelled_levels: number[];
}

export const EMPTY_ENSPELLED: EnspelledConfig = {
  is_enspelled: false,
  enspelled_schools: [],
  enspelled_levels: [],
};

const LEVELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

function chipClass(selected: boolean): string {
  return `px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
    selected
      ? "bg-amber-500/20 text-amber-300 border-amber-500/40"
      : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:border-zinc-700"
  }`;
}

export default function EnspelledSettings({
  value,
  onChange,
}: {
  value: EnspelledConfig;
  onChange: (next: EnspelledConfig) => void;
}) {
  return (
    <div className="space-y-2">
      <label className="flex items-center gap-2 text-zinc-300 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={value.is_enspelled}
          onChange={(e) => onChange({ ...value, is_enspelled: e.target.checked })}
          className="rounded bg-zinc-950 border-zinc-800 cursor-pointer"
        />
        <span>Зачарованный предмет (подставлять заклинание)</span>
      </label>

      {value.is_enspelled && (
        <div className="space-y-2 p-2 bg-zinc-950 border border-zinc-800 rounded">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-zinc-500 mr-1">Пресеты:</span>
            {SCHOOL_PRESETS.map((preset) => (
              <button
                type="button"
                key={preset.label}
                onClick={() => onChange({ ...value, enspelled_schools: [...preset.schools] })}
                className="px-2 py-0.5 rounded text-[11px] bg-zinc-800 hover:bg-zinc-700 text-zinc-200 transition cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap gap-1">
            {SPELL_SCHOOLS.map((school) => (
              <button
                type="button"
                key={school}
                aria-pressed={value.enspelled_schools.includes(school)}
                onClick={() =>
                  onChange({ ...value, enspelled_schools: toggle(value.enspelled_schools, school) })
                }
                className={chipClass(value.enspelled_schools.includes(school))}
              >
                {school}
              </button>
            ))}
          </div>
          {value.enspelled_schools.length === 0 && (
            <p className="text-zinc-500 text-[11px]">Школы: любые</p>
          )}

          <div className="flex flex-wrap gap-1">
            {LEVELS.map((level) => (
              <button
                type="button"
                key={level}
                aria-pressed={value.enspelled_levels.includes(level)}
                onClick={() =>
                  onChange({ ...value, enspelled_levels: toggle(value.enspelled_levels, level) })
                }
                className={`${chipClass(value.enspelled_levels.includes(level))} font-mono`}
              >
                {level}
              </button>
            ))}
          </div>
          <p className="text-zinc-500 text-[11px]">
            {value.enspelled_levels.length === 0
              ? "Круги: авто по редкости (DMG 2024)"
              : "Круги: выбранные вручную"}
          </p>
        </div>
      )}
    </div>
  );
}
