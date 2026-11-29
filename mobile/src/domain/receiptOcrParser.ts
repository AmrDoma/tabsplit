import type { ReceiptLineItem } from "./splitCalculator";

const IGNORED_KEYWORDS = [
  "subtotal",
  "sub-total",
  "total",
  "service",
  "vat",
  "tax",
  "cash",
  "visa",
  "change",
  "thank",
  "table",
  "invoice",
  "receipt",
];

const LINE_PRICE_RE = /^(?:(\d{1,2})\s*[xX*]\s*)?([A-Za-z][A-Za-z0-9\s&'/-]{2,42}?)\s+(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:EGP|LE)?$/i;

export function parseReceiptOcrText(
  rawText: string,
  defaultAssignees: readonly string[] = []
): readonly ReceiptLineItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 4);

  const parsed: ReceiptLineItem[] = [];
  let seq = 1;

  for (const line of lines) {
    const lower = line.toLowerCase();
    if (IGNORED_KEYWORDS.some((kw) => lower.startsWith(kw) || lower.includes(`${kw}:`))) {
      continue;
    }

    const match = LINE_PRICE_RE.exec(line);
    if (!match) {
      continue;
    }

    const qtyRaw = match[1];
    const labelRaw = match[2];
    const priceRaw = match[3];
    if (!labelRaw || !priceRaw) {
      continue;
    }

    const qty = qtyRaw ? Math.max(1, Number.parseInt(qtyRaw, 10)) : 1;
    const totalFloat = Number.parseFloat(priceRaw.replace(",", "."));
    if (!Number.isFinite(totalFloat) || totalFloat <= 0) {
      continue;
    }

    const linePiastres = Math.round(totalFloat * 100);
    const unitPiastres = Math.round(linePiastres / qty);

    parsed.push({
      id: `ocr-item-${seq}`,
      label: labelRaw.trim(),
      quantity: qty,
      unitPricePiastres: unitPiastres,
      totalPricePiastres: linePiastres,
      assigneeIds: [...defaultAssignees],
    });
    seq += 1;
  }

  return parsed;
}
