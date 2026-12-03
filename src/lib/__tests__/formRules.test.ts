import { expect, test } from '@jest/globals';
import { fail, formRules, matching, optionalEmail, text } from '../formRules';

type F = { name: string; year: string; email: string };
const rules = formRules<F>({
  name: (v) => text(v, 3, 10, 'Enter your name'),
  year: (v) => {
    const y = matching(v, /^\d{4}$/, 'Enter a year');
    return +y >= 1980 ? y : fail('Too old');
  },
  email: (v) => optionalEmail(v, 'Bad email'),
});
const run = (v: F) => rules(v, undefined, { fields: {}, shouldUseNativeValidation: false }) as { values: Partial<F>; errors: Record<string, { message: string }> };

test('valid values come back cleaned', () => {
  expect(run({ name: '  Amina ', year: '2016', email: '' })).toEqual({ values: { name: 'Amina', year: '2016', email: '' }, errors: {} });
});

test('each bad field gets its own message', () => {
  const r = run({ name: 'Al', year: '1970', email: 'x@y' });
  expect(r.values).toEqual({});
  expect(r.errors.name.message).toBe('Enter your name');
  expect(r.errors.year.message).toBe('Too old');
  expect(r.errors.email.message).toBe('Bad email');
});

test('too long text says so', () => {
  expect(run({ name: 'A very long name', year: '2016', email: 'a@b.co' }).errors.name.message).toMatch(/Too long/);
});
