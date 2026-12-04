import { expect, test } from '@jest/globals';
import { receiptHtml, receiptNumber, receiptText } from '@/features/rides/receiptShare';

const receipt = {
  number: receiptNumber('aa842614-10b6-41fd-8926-2af8fb214944'),
  date: '3 Dec, 14:05',
  lines: [
    { label: 'From', value: 'Kenyatta Avenue, CBD' },
    { label: 'To', value: 'Sarit <Centre> & "Mall"' },
    { label: 'Total', value: 'KES 264', bold: true },
  ],
};

test('receipt number is the short ride reference', () => {
  expect(receipt.number).toBe('AA842614');
});

test('shared text lists every line', () => {
  const t = receiptText(receipt);
  expect(t).toContain('Lift Me receipt AA842614');
  expect(t).toContain('From: Kenyatta Avenue, CBD');
  expect(t).toContain('Total: KES 264');
});

test('PDF page escapes addresses (no HTML can be injected)', () => {
  const h = receiptHtml(receipt);
  expect(h).toContain('Sarit &lt;Centre&gt; &amp; &quot;Mall&quot;');
  expect(h).not.toContain('<Centre>');
  expect(h).toContain('<tr class="b"><th>Total</th><td>KES 264</td></tr>');
});
