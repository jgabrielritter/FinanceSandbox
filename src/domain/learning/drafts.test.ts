import { describe, expect, it } from 'vitest';
import { FIRST_PAYCHECK, emptySubmission } from './exercises/firstPaycheck';
import { MAX_CUSTOM_LINES, MAX_PLAN_LINE, validateFirstPaycheckSubmission } from './exercises/validateSubmission';
import { buildDraft, sameDraftContent, sanitizeDrafts } from './drafts';

const SAVED = '2026-12-14T12:00:00.000Z';
const plan = () => ({
  ...emptySubmission(),
  allocations: { ...emptySubmission().allocations, housing: 125_000, groceries: 40_000 },
  customLines: [{ id: 'custom-1-gym', name: 'Gym', group: 'wants' as const, amount: 4_000 }],
  answers: { 'gross-net': 'b' },
  rationale: 'Sharing keeps rent low.',
  hintsUsed: 1,
});
const input = (overrides: Record<string, unknown> = {}) => ({ submission: plan(), step: 2, maxStep: 3, startedAt: '2026-12-14T11:58:00.000Z', ...overrides });

describe('validateFirstPaycheckSubmission', () => {
  it('accepts a complete plan and returns a clean copy without unknown fields', () => {
    const result = validateFirstPaycheckSubmission({ ...plan(), extra: 'ignored', customLines: [{ ...plan().customLines[0], name: '  Gym  ', note: 'x' }] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toEqual({ ...plan() });
    expect(result.value).not.toHaveProperty('extra');
    expect(result.value.customLines[0]).toEqual({ id: 'custom-1-gym', name: 'Gym', group: 'wants', amount: 4_000 });
  });

  it('accepts the empty starting plan (a weak plan is still a valid one)', () => {
    expect(validateFirstPaycheckSubmission(emptySubmission()).ok).toBe(true);
  });

  it.each([
    ['a non-object', null, 'VALIDATION'],
    ['fractional cents', { ...plan(), allocations: { ...plan().allocations, housing: 100.5 } }, 'INVALID_AMOUNT'],
    ['a negative amount', { ...plan(), allocations: { ...plan().allocations, groceries: -1 } }, 'INVALID_AMOUNT'],
    ['an amount over the line limit', { ...plan(), allocations: { ...plan().allocations, discretionary: MAX_PLAN_LINE + 1 } }, 'INVALID_AMOUNT'],
    ['a missing category', { ...plan(), allocations: { housing: 0 } }, 'INVALID_AMOUNT'],
    ['an unknown category', { ...plan(), allocations: { ...plan().allocations, yacht: 1 } }, 'VALIDATION'],
    ['too many custom lines', { ...plan(), customLines: Array.from({ length: MAX_CUSTOM_LINES + 1 }, (_, i) => ({ id: `c${i}`, name: `Line ${i}`, group: 'wants', amount: 0 })) }, 'VALIDATION'],
    ['a duplicate custom line name', { ...plan(), customLines: [plan().customLines[0], { ...plan().customLines[0], id: 'other' }] }, 'VALIDATION'],
    ['a custom line in the debt group', { ...plan(), customLines: [{ ...plan().customLines[0], group: 'debt' }] }, 'VALIDATION'],
    ['an emergency target of 0 months', { ...plan(), emergencyTargetMonths: 0 }, 'VALIDATION'],
    ['an answer to an unknown question', { ...plan(), answers: { nope: 'a' } }, 'VALIDATION'],
    ['an answer that is not an option', { ...plan(), answers: { 'gross-net': 'z' } }, 'VALIDATION'],
    ['an overlong rationale', { ...plan(), rationale: 'x'.repeat(2_001) }, 'VALIDATION'],
    ['more hints than exist', { ...plan(), hintsUsed: FIRST_PAYCHECK.hints.length + 1 }, 'VALIDATION'],
  ])('rejects %s', (_label, value, code) => {
    const result = validateFirstPaycheckSubmission(value);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe(code);
  });
});

describe('exercise drafts', () => {
  it('builds a draft with the current exercise version', () => {
    const result = buildDraft(FIRST_PAYCHECK.id, input({ basedOnAttempt: 2 }), SAVED);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toMatchObject({ exerciseId: FIRST_PAYCHECK.id, exerciseVersion: FIRST_PAYCHECK.version, step: 2, maxStep: 3, savedAt: SAVED, basedOnAttempt: 2 });
  });

  it.each([
    ['an unknown exercise', 'not-an-exercise', input(), 'NOT_FOUND'],
    ['a step past the furthest step reached', FIRST_PAYCHECK.id, input({ step: 4, maxStep: 3 }), 'VALIDATION'],
    ['a negative step', FIRST_PAYCHECK.id, input({ step: -1 }), 'VALIDATION'],
    ['an unreadable start time', FIRST_PAYCHECK.id, input({ startedAt: 'yesterday-ish' }), 'VALIDATION'],
    ['an invalid revised attempt number', FIRST_PAYCHECK.id, input({ basedOnAttempt: 0 }), 'VALIDATION'],
    ['an invalid plan', FIRST_PAYCHECK.id, input({ submission: { ...plan(), emergencyTargetMonths: 9 } }), 'VALIDATION'],
  ])('rejects %s', (_label, exerciseId, value, code) => {
    const result = buildDraft(exerciseId, value, SAVED);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe(code);
  });

  it('compares drafts by content, not by save time', () => {
    const a = buildDraft(FIRST_PAYCHECK.id, input(), SAVED);
    const b = buildDraft(FIRST_PAYCHECK.id, input(), '2026-12-14T13:00:00.000Z');
    const c = buildDraft(FIRST_PAYCHECK.id, input({ step: 3 }), SAVED);
    if (!a.ok || !b.ok || !c.ok) throw new Error('fixture');
    expect(sameDraftContent(a.value, b.value)).toBe(true);
    expect(sameDraftContent(a.value, c.value)).toBe(false);
  });

  it('keeps valid stored drafts and drops outdated, unknown or damaged ones', () => {
    const good = buildDraft(FIRST_PAYCHECK.id, input(), SAVED);
    if (!good.ok) throw new Error('fixture');
    expect(sanitizeDrafts({ [FIRST_PAYCHECK.id]: good.value })).toEqual({ drafts: { [FIRST_PAYCHECK.id]: good.value }, dropped: [] });
    expect(sanitizeDrafts({ [FIRST_PAYCHECK.id]: { ...good.value, exerciseVersion: FIRST_PAYCHECK.version - 1 } }).dropped).toEqual([FIRST_PAYCHECK.id]);
    expect(sanitizeDrafts({ [FIRST_PAYCHECK.id]: { ...good.value, submission: { broken: true } } }).dropped).toEqual([FIRST_PAYCHECK.id]);
    expect(sanitizeDrafts({ 'retired-exercise': good.value }).dropped).toEqual(['retired-exercise']);
    expect(sanitizeDrafts('garbage')).toEqual({ drafts: {}, dropped: [] });
  });
});
