import { useEffect, useMemo, useRef, useState, type SetStateAction } from 'react';
import type { DraftInput, ExerciseDraft } from '@/domain/learning/drafts';
import type { ApiResult } from '@/services/simulationApi';
import { useApi, useAppState } from '@/app/SimulationProvider';

/** Wait this long after the last change before saving the draft. */
export const AUTOSAVE_DELAY_MS = 600;
const draftKey = (d: DraftInput) => JSON.stringify([d.submission, d.step, d.maxStep, d.startedAt, d.basedOnAttempt ?? null]);

export interface DraftAttempt<S> {
  number: number;
  submission: S;
}

export interface ExerciseDraftOptions<S> {
  exerciseId: string;
  lastStep: number;
  /** The step a revision of an earlier attempt opens on. */
  reviseStep: number;
  empty: () => S;
  /** A clean copy of a stored draft's plan for this exercise, or null if it does not fit. */
  restore: (submission: unknown) => S | null;
}

/**
 * The working state of a multi-step exercise: the plan, the learner's place,
 * the attempt being viewed, and the draft that is autosaved as they work.
 * Drafts go through the API like every other change; this hook only decides
 * when to save.
 */
export function useExerciseDraft<S, A extends DraftAttempt<S>>({ exerciseId, lastStep, reviseStep, empty, restore }: ExerciseDraftOptions<S>) {
  const api = useApi();
  const clampStep = (n: number) => Math.min(Math.max(n, 0), lastStep);
  const storedDraft = useAppState((s) => s.learning.drafts?.[exerciseId]);
  // A saved draft is restored once, when the page opens.
  const [restored] = useState(() => {
    const draft = api.getState().learning.drafts?.[exerciseId];
    const submission = draft ? restore(draft.submission) : null;
    return draft && submission !== null ? { draft, submission } : null;
  });
  const [step, setStep] = useState(() => (restored ? clampStep(restored.draft.step) : 0));
  const [maxStep, setMaxStep] = useState(() => (restored ? clampStep(Math.max(restored.draft.step, restored.draft.maxStep)) : 0));
  const [submission, setPlan] = useState<S>(() => restored?.submission ?? empty());
  const [startedAt, setStartedAt] = useState(() => restored?.draft.startedAt ?? new Date().toISOString());
  const [basedOnAttempt, setBasedOnAttempt] = useState(restored?.draft.basedOnAttempt);
  /** True once there is work worth keeping: a restored draft, or any change to the plan. */
  const [editing, setEditing] = useState(Boolean(restored));
  const [showRestored, setShowRestored] = useState(Boolean(restored));
  const [draftError, setDraftError] = useState<string>();
  const [confirmReplace, setConfirmReplace] = useState<{ title: string; confirmLabel: string; action: () => void } | null>(null);
  const [viewing, setViewing] = useState<A | null>(null);

  const working = useMemo<DraftInput>(() => ({ submission, step, maxStep, startedAt, basedOnAttempt }), [submission, step, maxStep, startedAt, basedOnAttempt]);
  const tracking = editing && !viewing;
  // Compared with what this page last sent, so the service's cleaned-up copy never looks "unsaved".
  const [savedKey, setSavedKey] = useState(() => (restored ? draftKey({ ...restored.draft, submission: restored.submission }) : ''));
  const unsaved = tracking && (!storedDraft || savedKey !== draftKey(working));
  const latest = useRef({ working, tracking });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** Set while an attempt is being submitted, so no save can recreate the draft afterwards. */
  const submittingPlan = useRef(false);
  useEffect(() => { latest.current = { working, tracking }; });

  const saveDraft = async (input: DraftInput) => {
    if (submittingPlan.current) return;
    const result = await api.saveExerciseDraft(exerciseId, input);
    setDraftError(result.ok ? undefined : result.error.message);
    if (result.ok) setSavedKey(draftKey(input));
  };
  const cancelAutosave = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };
  const saveNow = () => {
    cancelAutosave();
    if (latest.current.tracking) void saveDraft(latest.current.working);
  };

  useEffect(() => {
    if (!unsaved) return;
    timer.current = setTimeout(() => void saveDraft(working), AUTOSAVE_DELAY_MS);
    return cancelAutosave;
    // saveDraft only closes over stable values (api, setters).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unsaved, working]);

  // Save immediately when the learner leaves the page or closes the tab, so the last edits are kept.
  useEffect(() => {
    window.addEventListener('pagehide', saveNow);
    return () => {
      window.removeEventListener('pagehide', saveNow);
      saveNow();
    };
    // Registered once; reads the latest work through a ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setSubmission = (update: SetStateAction<S>) => {
    setPlan(update);
    setEditing(true);
  };

  /** Runs an action that replaces the current plan, asking first if an unsubmitted draft would be lost. */
  const replacingDraft = (title: string, confirmLabel: string, action: () => void) => {
    if (storedDraft || unsaved) setConfirmReplace({ title, confirmLabel, action });
    else action();
  };

  const go = (target: number) => {
    setStep(target);
    setMaxStep((m) => Math.max(m, target));
    setShowRestored(false);
  };

  /** Submits the plan. On success the draft is gone (the service removes it) and the attempt is shown. */
  const submit = async (send: (plan: S, startedAt: string) => Promise<ApiResult<A>>): Promise<ApiResult<A>> => {
    // Stop autosave first: a save landing after the submission would bring the draft back.
    cancelAutosave();
    submittingPlan.current = true;
    const result = await send(submission, startedAt);
    if (!result.ok) {
      submittingPlan.current = false;
      if (tracking) void saveDraft(working);
      return result;
    }
    setEditing(false);
    setShowRestored(false);
    setBasedOnAttempt(undefined);
    setViewing(result.value);
    return result;
  };

  /** Starts a new attempt: from an earlier attempt's plan ("Revise"), or from a blank plan ("Start over"). */
  const retry = (from?: A) => {
    cancelAutosave();
    submittingPlan.current = false;
    setPlan(from ? structuredClone(from.submission) : empty());
    setStartedAt(new Date().toISOString());
    setBasedOnAttempt(from?.number);
    setViewing(null);
    setShowRestored(false);
    setStep(from ? reviseStep : 0);
    setMaxStep(from ? lastStep : 0);
    // A revision is saved straight away; a blank start becomes a draft at the first change.
    setEditing(Boolean(from));
    if (!from) void api.discardExerciseDraft(exerciseId);
  };
  const revise = (from: A) => replacingDraft(`Replace your unsubmitted plan with attempt ${from.number}?`, `Revise attempt ${from.number}`, () => retry(from));
  const startOver = () => replacingDraft('Discard your unsubmitted plan and start over?', 'Discard and start over', () => retry());
  const viewAttempt = (attempt: A) => {
    saveNow();
    setViewing(attempt);
  };

  return {
    restored: restored?.draft ?? null,
    storedDraft: storedDraft as ExerciseDraft | undefined,
    step, maxStep, go,
    submission, setSubmission,
    editing, showRestored, setShowRestored,
    draftError, unsaved,
    viewing, setViewing, viewAttempt,
    confirmReplace, setConfirmReplace,
    submit, revise, startOver,
  };
}
