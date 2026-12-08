"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactElement } from "react";
import { EXPERIENCE_LABEL, KIT_LABEL, poolWords, STROKE_LABEL, SWIM_EXPERIENCE, SWIM_KIT, SWIM_POOLS, SWIM_STROKES, type SwimExperienceFact, type SwimKitFact, type SwimProfile, type SwimStrokeFact } from "@/lib/settings/swim-profile";
import { SettingCard } from "./SettingCard";
import styles from "./SwimProfileEditor.module.css";

/** Saves what the athlete changed, one fact at a time; resolves when it is kept and throws, with words, when it is not. */
export type SaveSwimFacts = (payload: unknown) => Promise<void>;

const POOLS = SWIM_POOLS;

const listWords = (list: readonly string[] | undefined, label: Record<string, string>): string => (list === undefined ? "Not set" : list.length === 0 ? "None" : list.map((item) => label[item]).join(", "));

/** What the athlete holds true of their swimming, each fact its own card, saved as it is changed. `basis` says when each was given. */
export function SwimProfileEditor({ profile, basis, save }: { profile: SwimProfile | null; basis: Partial<Record<"pool" | "strokes" | "equipment" | "experience" | "comfortableMetres", string>>; save: SaveSwimFacts }): ReactElement {
  const router = useRouter();
  const [, refresh] = useTransition();
  const [pool, setPool] = useState(profile?.pool);
  const [strokes, setStrokes] = useState<SwimStrokeFact[] | undefined>(profile?.strokes?.value);
  const [kit, setKit] = useState<SwimKitFact[] | undefined>(profile?.equipment?.value);
  const [experience, setExperience] = useState<SwimExperienceFact | undefined>(profile?.experience?.value);
  const [distance, setDistance] = useState(profile?.comfortableMetres ? String(profile.comfortableMetres.value) : "");
  const [other, setOther] = useState(false);
  const [custom, setCustom] = useState({ length: "", unit: "m" as "m" | "yd" });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  /** Keeps one change and says so; what the athlete had on screen is put back when it is not kept. */
  const keep = async (payload: unknown, undo: () => void): Promise<boolean> => {
    setSaving(true);
    setError(null);
    try {
      await save(payload);
      refresh(() => router.refresh());
      return true;
    } catch (failure) {
      undo();
      setError(failure instanceof Error ? failure.message : "Couldn't save your swimming details. Try again.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const pickPool = async (entry: (typeof POOLS)[number]) => {
    const before = pool;
    setOther(false);
    const numerator = entry.length.includes("/") ? Number(entry.length.split("/")[0]) : Number(entry.length);
    const denominator = entry.length.includes("/") ? Number(entry.length.split("/")[1]) : 1;
    setPool({ numerator, denominator, unit: entry.unit, on: "" });
    await keep({ pool: { length: entry.length, unit: entry.unit } }, () => setPool(before));
  };
  const typedPool = async () => {
    const before = pool;
    if (custom.length.trim() === "") return;
    if (await keep({ pool: { length: custom.length.trim(), unit: custom.unit } }, () => setPool(before))) setOther(false);
  };
  const toggle = async <T extends string>(list: readonly T[] | undefined, item: T, order: readonly T[], set: (next: T[] | undefined) => void, field: "strokes" | "equipment") => {
    const before = list === undefined ? undefined : [...list];
    const now = new Set(list ?? []);
    if (now.has(item)) now.delete(item); else now.add(item);
    const next = order.filter((entry) => now.has(entry));
    set(next);
    await keep({ [field]: next }, () => set(before));
  };
  const pickExperience = async (value: SwimExperienceFact) => {
    const before = experience;
    setExperience(value);
    await keep({ experience: value }, () => setExperience(before));
  };
  const saveDistance = async () => {
    const before = profile?.comfortableMetres ? String(profile.comfortableMetres.value) : "";
    const text = distance.trim();
    if (text === before) return;
    if (text !== "" && !/^\d{1,7}$/.test(text)) { setError("The distance is a whole number of metres."); return; }
    await keep({ comfortableMetres: text === "" ? null : Number(text) }, () => setDistance(before));
  };

  return (
    <div className="settings-profile-grid" data-testid="swim-profile">
      <SettingCard title="Pool" value={poolWords(pool)} testId="swim-profile-pool">
        <div className={styles.chips} role="group" aria-label="Choose a pool">
          {POOLS.map((entry) => (
            <button key={entry.key} type="button" className={styles.chip} disabled={saving} aria-pressed={!other && poolWords(pool) === entry.label} onClick={() => pickPool(entry)}>{entry.label}</button>
          ))}
          <button type="button" className={styles.chip} aria-pressed={other} onClick={() => setOther(!other)}>Other</button>
        </div>
        {other && (
          <form className={styles.row} onSubmit={(event) => { event.preventDefault(); void typedPool(); }}>
            <label className={styles.field}><span>Length</span><input value={custom.length} maxLength={64} placeholder="33 1/3" onChange={(event) => setCustom({ ...custom, length: event.target.value })} /></label>
            <label className={styles.field}><span>Unit</span><select value={custom.unit} onChange={(event) => setCustom({ ...custom, unit: event.target.value as "m" | "yd" })}><option value="m">Metres</option><option value="yd">Yards</option></select></label>
            <button type="submit" className="cp-btn primary" disabled={saving || custom.length.trim() === ""}>Save</button>
          </form>
        )}
        {basis.pool && <p className={styles.basis}>{basis.pool}</p>}
      </SettingCard>

      <SettingCard title="Strokes" value={listWords(strokes, STROKE_LABEL)} testId="swim-profile-strokes">
        <div className={styles.chips} role="group" aria-label="Strokes you know">
          {SWIM_STROKES.map((item) => (
            <button key={item} type="button" className={styles.chip} disabled={saving} aria-pressed={strokes?.includes(item) ?? false} onClick={() => toggle(strokes, item, SWIM_STROKES, setStrokes, "strokes")}>{STROKE_LABEL[item]}</button>
          ))}
        </div>
        {basis.strokes && <p className={styles.basis}>{basis.strokes}</p>}
      </SettingCard>

      <SettingCard title="Equipment" value={listWords(kit, KIT_LABEL)} testId="swim-profile-equipment">
        <div className={styles.chips} role="group" aria-label="Equipment you have">
          {SWIM_KIT.map((item) => (
            <button key={item} type="button" className={styles.chip} disabled={saving} aria-pressed={kit?.includes(item) ?? false} onClick={() => toggle(kit, item, SWIM_KIT, setKit, "equipment")}>{KIT_LABEL[item]}</button>
          ))}
        </div>
        {basis.equipment && <p className={styles.basis}>{basis.equipment}</p>}
      </SettingCard>

      <SettingCard title="Experience" value={experience ? EXPERIENCE_LABEL[experience] : "Not set"} testId="swim-profile-experience">
        <div className={styles.chips} role="group" aria-label="Swimming experience">
          {SWIM_EXPERIENCE.map((item) => (
            <button key={item} type="button" className={styles.chip} disabled={saving} aria-pressed={experience === item} onClick={() => pickExperience(item)}>{EXPERIENCE_LABEL[item]}</button>
          ))}
        </div>
        {basis.experience && <p className={styles.basis}>{basis.experience}</p>}
      </SettingCard>

      <SettingCard title="Non-stop distance" value={distance.trim() === "" ? "Not set" : `${distance.trim()} m`} testId="swim-profile-distance">
        <label className={styles.field}>
          <span>Metres</span>
          <input type="number" inputMode="numeric" min={0} step={25} value={distance} onChange={(event) => setDistance(event.target.value)} onBlur={saveDistance} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void saveDistance(); } }} />
        </label>
        {basis.comfortableMetres && <p className={styles.basis}>{basis.comfortableMetres}</p>}
      </SettingCard>

      {error && <p role="alert" className={styles.error} data-testid="swim-profile-error">{error}</p>}
    </div>
  );
}
