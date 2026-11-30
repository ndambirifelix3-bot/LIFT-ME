import { describe, expect, it } from '@jest/globals';
import { fingerprint, isStaleCodeError } from './updates';

describe('isStaleCodeError', () => {
  it('spots missing-file errors from an old app version', () => {
    expect(isStaleCodeError(new Error('Loading chunk 12 failed.'))).toBe(true);
    expect(isStaleCodeError(new SyntaxError("Unexpected token '<'"))).toBe(true);
    expect(isStaleCodeError(new TypeError('Failed to fetch dynamically imported module: https://x/a.js'))).toBe(true);
  });
  it('ignores ordinary errors', () => {
    expect(isStaleCodeError(new Error('quote_expired'))).toBe(false);
    expect(isStaleCodeError(undefined)).toBe(false);
  });
});

describe('fingerprint', () => {
  const page = ['/_expo/static/js/web/__expo-metro-runtime-aa11.js', '/_expo/static/js/web/__common-bb22.js', '/_expo/static/js/web/entry-cc33.js'];
  it('changes when only the shared code changes', () => {
    const next = [page[0], '/_expo/static/js/web/__common-dd44.js', page[2]];
    expect(fingerprint(page)).not.toBe(fingerprint(next));
  });
  it('ignores screen files loaded later', () => {
    expect(fingerprint([...page, '/_expo/static/js/web/options-ee55.js'])).toBe(fingerprint(page));
  });
});
