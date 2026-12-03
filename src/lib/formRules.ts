/**
 * Tiny form validation for react-hook-form (replaces zod, which added ~500 KB to every first page load on the web).
 * Each field gets a function that receives the typed value and returns the cleaned value, or calls `fail(message)`.
 */
import type { FieldErrors, FieldValues, Resolver } from 'react-hook-form';
import { looksLikeEmail } from './email';

class Invalid extends Error {}

/** Stop checking this field and show `message` under it. */
export function fail(message: string): never {
  throw new Invalid(message);
}

/** Trimmed text between `min` and `max` characters. */
export function text(raw: unknown, min: number, max: number, message: string): string {
  const v = String(raw ?? '').trim();
  if (v.length < min) fail(message);
  if (v.length > max) fail(`Too long (at most ${max} characters)`);
  return v;
}

/** Trimmed text that must match `pattern`. */
export function matching(raw: unknown, pattern: RegExp, message: string): string {
  const v = String(raw ?? '').trim();
  if (!pattern.test(v)) fail(message);
  return v;
}

/** An email address, or empty. */
export function optionalEmail(raw: unknown, message: string): string {
  const v = String(raw ?? '').trim();
  if (v && !looksLikeEmail(v)) fail(message);
  return v;
}

/** Builds a react-hook-form resolver from one check per field. */
export function formRules<T extends FieldValues>(checks: { [K in keyof T]: (raw: unknown) => T[K] }): Resolver<T> {
  return (values) => {
    const out: Record<string, unknown> = {};
    const errors: Record<string, { type: string; message: string }> = {};
    for (const key of Object.keys(checks) as (keyof T & string)[]) {
      try {
        out[key] = checks[key](values[key]);
      } catch (e) {
        if (!(e instanceof Invalid)) throw e;
        errors[key] = { type: 'validate', message: e.message };
      }
    }
    return Object.keys(errors).length
      ? { values: {}, errors: errors as FieldErrors<T> }
      : { values: out as T, errors: {} };
  };
}
