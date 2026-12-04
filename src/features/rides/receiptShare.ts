/**
 * A trip receipt people can send on (WhatsApp, SMS, email) or save as a PDF — e.g. to claim the trip as a work expense.
 * Pure functions: the screen gathers the values, these turn them into plain text or a printable page.
 */

/** gapBefore: a divider above this line on screen (before the money part). */
export type ReceiptLine = { label: string; value: string; bold?: boolean; gapBefore?: boolean };

export type ReceiptData = {
  /** Short reference printed on the receipt (first 8 characters of the ride id, upper case). */
  number: string;
  date: string;
  lines: ReceiptLine[];
};

export function receiptNumber(rideId: string): string {
  return rideId.replace(/-/g, '').slice(0, 8).toUpperCase();
}

/** Plain text for the Share sheet (WhatsApp, SMS…). */
export function receiptText(r: ReceiptData): string {
  return [
    `Lift Me receipt ${r.number}`,
    r.date,
    '',
    ...r.lines.map((l) => `${l.label}: ${l.value}`),
    '',
    'Thank you for riding with Lift Me — rideliftme.com',
  ].join('\n');
}

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** A one-page receipt for "Save as PDF" (the browser's print dialog). */
export function receiptHtml(r: ReceiptData): string {
  const rows = r.lines
    .map((l) => `<tr${l.bold ? ' class="b"' : ''}><th>${escape(l.label)}</th><td>${escape(l.value)}</td></tr>`)
    .join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Lift Me receipt ${escape(r.number)}</title>
<style>
body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#101010;background:#fff;margin:0;padding:32px 16px}
main{max-width:520px;margin:0 auto}
.brand{display:inline-block;background:#DB006E;color:#ffffff;font-weight:800;font-size:22px;padding:6px 14px;border-radius:10px}
h1{font-size:20px;margin:20px 0 2px}
p{margin:0;color:#555}
table{width:100%;border-collapse:collapse;margin-top:20px}
th,td{padding:9px 0;border-bottom:1px solid #e5e5e5;vertical-align:top;font-size:15px}
th{text-align:left;font-weight:500;color:#555;width:38%;padding-right:12px}
td{text-align:right}
tr.b th,tr.b td{font-weight:800;color:#101010;font-size:17px}
footer{margin-top:24px;font-size:13px;color:#555}
@media print{body{padding:0}}
</style></head><body><main>
<div class="brand">Lift Me</div>
<h1>Receipt ${escape(r.number)}</h1>
<p>${escape(r.date)}</p>
<table>${rows}</table>
<footer>Thank you for riding with Lift Me · rideliftme.com</footer>
</main></body></html>`;
}
