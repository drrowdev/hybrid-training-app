"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { applyCoachPlan, previewCoachPlan, type CoachPlanPreview } from "@/lib/coach/apply-actions";
import { formatProgramDate } from "@/lib/programs/presentation";
import { ProgramConfirmation } from "@/components/program/ProgramDialog";
import builder from "@/components/program/ProgramBuilder.module.css";
import styles from "./CoachPlanApply.module.css";

const REASONS = { swim: "Swim", no_parts: "No exercises", past: "Already past" } as const;

export function CoachPlanApply() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<CoachPlanPreview | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [acceptOverlap, setAcceptOverlap] = useState(false);
  const [confirmReplacement, setConfirmReplacement] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const edit = (value: string) => { setText(value); setPreview(null); setRequestId(null); setAcceptOverlap(false); setError(null); };
  const read = (): unknown => {
    try { return JSON.parse(text); } catch { setError("That isn't valid JSON."); return undefined; }
  };
  const review = () => {
    const plan = read();
    if (plan === undefined) return;
    setError(null);
    startTransition(async () => {
      const result = await previewCoachPlan(plan);
      if (!result.ok) { setError(result.error); return; }
      setPreview(result.preview); setRequestId(crypto.randomUUID()); setAcceptOverlap(false);
    });
  };
  const apply = (replace: boolean) => {
    const plan = read();
    if (plan === undefined || !preview || !requestId) return;
    startTransition(async () => {
      const result = await applyCoachPlan(plan, preview.id, {
        revision: preview.revision, requestId, acceptOverlap,
        ...(replace && preview.replacesBlockId ? { replaceBlockId: preview.replacesBlockId } : {}),
      });
      if (!result.ok) { setError(result.error); setConfirmReplacement(false); return; }
      router.push(`/app/plan?block=${result.blockId}`); router.refresh();
    });
  };

  const blocked = !!preview && preview.issues.length > 0;
  const needsOverlap = !!preview && preview.overlaps.length > 0 && !acceptOverlap;
  const days = preview ? [...new Set(preview.dates.map((row) => row.date))] : [];

  return <div className={`${builder.singleBuilder} ${styles.page}`}>
    <div><Link className={builder.inlineLink} href="/app/programs">‹ Programs</Link></div>
    <h1 className={styles.title}>Coach plan</h1>
    <label className={builder.field}>
      <span>Plan</span>
      <textarea className={`${builder.input} ${styles.plan}`} value={text} spellCheck={false} onChange={(event) => edit(event.target.value)} />
    </label>
    {error && <p role="alert" className={builder.error}>{error}</p>}
    {!preview && <div><button type="button" className={`${builder.button} ${builder.primary}`} disabled={pending || text.trim() === ""} onClick={review}>
      {pending ? "Reviewing..." : "Review"}
    </button></div>}

    {preview && <section className={styles.review} aria-label="Plan review">
      <h2 className={builder.builderHeading}>{preview.weeks} {preview.weeks === 1 ? "week" : "weeks"} from {formatProgramDate(preview.startedOn, true)}</h2>
      {preview.replaces && <p className={builder.muted}>Replaces {preview.replaces}</p>}
      {blocked && <div className={builder.notice} role="group" aria-label="Can't add yet">
        <strong>Can&apos;t add yet</strong>
        <ul className={styles.list}>{preview.issues.map((issue, index) => <li key={index}>{issue.detail}{issue.where !== "plan" && <small>{issue.where.replace(/^coach:/, "")}</small>}</li>)}</ul>
      </div>}
      <div>{days.map((date) => <div key={date} className={builder.date}>
        <time dateTime={date}>{formatProgramDate(date, true)}</time>
        <span className={styles.workouts}>{preview.dates.filter((row) => row.date === date).map((row, index) => <span key={index}>
          {row.slot !== "single" && <em className={styles.slot}>{row.slot.toUpperCase()}</em>}{row.title}
          <small>{row.itemCount} {row.itemCount === 1 ? "exercise" : "exercises"}</small></span>)}</span>
      </div>)}</div>
      {preview.skipped.length > 0 && <details className={builder.builderDetails}><summary>{preview.skipped.length} not added</summary>
        {preview.skipped.map((entry, index) => <div key={index} className={builder.date}>
          <time dateTime={entry.date}>{formatProgramDate(entry.date, true)}</time><span>{entry.title} · {REASONS[entry.reason]}</span>
        </div>)}
      </details>}
      {preview.overlaps.length > 0 && <div className={builder.notice}>
        <strong>Workouts on the same day</strong>
        {preview.overlaps.map((entry) => <div key={`${entry.source}:${entry.id}`} className={builder.date}><time>{entry.date}</time><span>{entry.title}</span></div>)}
        <label className={builder.builderCheck}><input type="checkbox" checked={acceptOverlap} onChange={(event) => setAcceptOverlap(event.target.checked)} />Keep both workouts on these dates.</label>
      </div>}
      <div className={styles.actions}>
        <button type="button" className={builder.button} disabled={pending} onClick={() => { setPreview(null); setRequestId(null); }}>Back</button>
        <button type="button" className={`${builder.button} ${builder.primary}`} disabled={pending || blocked || needsOverlap || preview.dates.length === 0}
          onClick={() => preview.replaces ? setConfirmReplacement(true) : apply(false)}>
          {pending ? "Adding..." : "Add to schedule"}
        </button>
      </div>
    </section>}
    {confirmReplacement && preview?.replaces && <ProgramConfirmation name={preview.replaces} pending={pending} error={error}
      onCancel={() => setConfirmReplacement(false)} onConfirm={() => apply(true)} />}
  </div>;
}
