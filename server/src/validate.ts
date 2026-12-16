/**
 * Small structural validators for request bodies. They check shape only
 * (types, lengths, allowed values) and refuse unknown fields; the meaning of a
 * value (does the account exist, is there enough money) is checked by the
 * domain code, exactly as in the app.
 */

export class InvalidInput extends Error {
  readonly path: string;
  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.path = path;
  }
}

export type Check<T> = (value: unknown, path: string) => T;

export const MAX_TEXT = 2_000;

export function text(options: { min?: number; max?: number; pattern?: RegExp } = {}): Check<string> {
  const { min = 0, max = MAX_TEXT, pattern } = options;
  return (value, path) => {
    if (typeof value !== 'string') throw new InvalidInput(path, 'must be text');
    if (value.length < min || value.length > max) throw new InvalidInput(path, `must be ${min}–${max} characters`);
    if (pattern && !pattern.test(value)) throw new InvalidInput(path, 'has an unexpected format');
    return value;
  };
}

/** Identifiers the domain uses for accounts, categories, lessons and exercises. */
export const id: Check<string> = text({ min: 1, max: 100, pattern: /^[A-Za-z0-9:_.-]+$/ });

export function integer(options: { min?: number; max?: number } = {}): Check<number> {
  const { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER } = options;
  return (value, path) => {
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new InvalidInput(path, 'must be a whole number');
    if (value < min || value > max) throw new InvalidInput(path, `must be between ${min} and ${max}`);
    return value;
  };
}

/** Simulated money in integer cents. Sign and limits are the domain's to check. */
export const cents: Check<number> = integer();

export const boolean: Check<boolean> = (value, path) => {
  if (typeof value !== 'boolean') throw new InvalidInput(path, 'must be true or false');
  return value;
};

export function oneOf<const T extends readonly string[]>(values: T): Check<T[number]> {
  return (value, path) => {
    if (typeof value !== 'string' || !values.includes(value)) throw new InvalidInput(path, `must be one of ${values.join(', ')}`);
    return value as T[number];
  };
}

export const simDate: Check<string> = (value, path) => {
  const date = text({ pattern: /^\d{4}-\d{2}-\d{2}$/ })(value, path);
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) throw new InvalidInput(path, 'must be a real date (YYYY-MM-DD)');
  return date;
};

export const month: Check<string> = text({ pattern: /^\d{4}-(0[1-9]|1[0-2])$/ });

/** ISO 8601 with a real calendar date. (JavaScript accepts 2026-02-30 and rolls it over; Postgres refuses it.) */
export const timestamp: Check<string> = (value, path) => {
  const stamp = text({ max: 40 })(value, path);
  const date = stamp.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}T/.test(stamp) || Number.isNaN(Date.parse(stamp))) throw new InvalidInput(path, 'must be an ISO 8601 timestamp');
  const year = Number(date.slice(0, 4));
  if (year < 1970 || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw new InvalidInput(path, 'must be a real date and time');
  return stamp;
};

export const uuid: Check<string> = text({ pattern: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i });

/** Passed on unchecked: the domain validator that receives it accepts `unknown`. */
export const anything: Check<unknown> = (value) => value;

type Fields = Record<string, Check<unknown>>;
type Shape<R extends Fields, O extends Fields> =
  { [K in keyof R]: ReturnType<R[K]> } & { [K in keyof O]?: ReturnType<O[K]> };

export function object<R extends Fields, O extends Fields = Record<never, never>>(required: R, optional?: O): Check<Shape<R, O>> {
  return (value, path) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new InvalidInput(path, 'must be an object');
    const input = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(input)) {
      if (!(key in required) && !(optional && key in optional)) throw new InvalidInput(`${path}.${key}`, 'is not an accepted field');
    }
    for (const [key, check] of Object.entries(required)) {
      if (!(key in input)) throw new InvalidInput(`${path}.${key}`, 'is required');
      out[key] = check(input[key], `${path}.${key}`);
    }
    for (const [key, check] of Object.entries(optional ?? {})) {
      if (key in input && input[key] !== undefined) out[key] = check(input[key], `${path}.${key}`);
    }
    return out as Shape<R, O>;
  };
}

export function array<T>(item: Check<T>, options: { max: number }): Check<T[]> {
  return (value, path) => {
    if (!Array.isArray(value)) throw new InvalidInput(path, 'must be a list');
    if (value.length > options.max) throw new InvalidInput(path, `may hold at most ${options.max} items`);
    return value.map((entry, index) => item(entry, `${path}[${index}]`));
  };
}

/** Postgres text and jsonb cannot hold U+0000; refuse it at the door instead of failing the write. */
export function containsNul(value: unknown, depth = 0): boolean {
  if (depth > 64) return true;
  if (typeof value === 'string') return value.includes('\u0000');
  if (Array.isArray(value)) return value.some((v) => containsNul(v, depth + 1));
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).some(([k, v]) => k.includes('\u0000') || containsNul(v, depth + 1));
  }
  return false;
}

/** Structural equality for JSON values, ignoring key order (as jsonb does). */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
  const ak = Object.keys(a as object);
  const bk = Object.keys(b as object);
  return ak.length === bk.length && ak.every((k) => Object.hasOwn(b as object, k) && sameJson((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
