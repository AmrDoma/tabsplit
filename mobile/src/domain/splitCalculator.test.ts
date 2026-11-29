import { describe, expect, it } from "vitest";
import { simplifyGroupDebts, type GroupBillLedgerEntry } from "./debtSimplifier";
import { allocateProportionally, Piastres } from "./money";
import { parseReceiptOcrText } from "./receiptOcrParser";
import {
  computeReceiptSplit,
  type Participant,
  type ReceiptConfig,
} from "./splitCalculator";

const FRIENDS: readonly Participant[] = [
  { id: "amr", name: "Amr", instapayHandle: "amrdoma@instapay" },
  { id: "salma", name: "Salma", instapayHandle: "salma@instapay" },
  { id: "omar", name: "Omar", instapayHandle: "omar@instapay" },
];

describe("TabSplit exact piastre math & graph solver", () => {
  it("rejects non-integer input in Piastres.fromPiastres", () => {
    expect(() => Piastres.fromPiastres(12.5)).toThrow(RangeError);
  });

  it("allocates indivisible 100.00 EGP 3-way split with zero piastre drift (3334 + 3333 + 3333)", () => {
    const shares = allocateProportionally(Piastres.fromEgp(100), [1, 1, 1]);
    expect(shares.map((s) => s.amount)).toEqual([3334, 3333, 3333]);
    expect(shares.reduce((acc, s) => acc + s.amount, 0)).toBe(10000);
  });

  it("breaks exact mathematical remainder ties deterministically via BigInt without IEEE-754 float drift", () => {
    // 10 piastres across weights [1, 7, 4] (sum = 12): remainders are 10/12, 70%12=10/12, 40%12=4/12
    // Index 0 and Index 1 have identical mathematical remainder 10/12; Index 0 must win first tie-break!
    const shares = allocateProportionally(Piastres.fromPiastres(10), [1, 7, 4]);
    expect(shares.map((s) => s.amount)).toEqual([1, 6, 3]);
    const decShares = allocateProportionally(Piastres.fromPiastres(3), [0.1, 0.2]);
    expect(decShares.map((s) => s.amount)).toEqual([1, 2]);
  });

  it("preserves exact 100.00 EGP total when OCR parses 3x Mint Tea 100.00", () => {
    const ocrItems = parseReceiptOcrText("3x Mint Tea 100.00 EGP", ["amr", "salma", "omar"]);
    const split = computeReceiptSplit(
      {
        id: "r-ocr",
        merchantName: "Tea House",
        receiptDate: "2026-11-29",
        payerId: "amr",
        serviceChargeBps: 0,
        vatBps: 0,
        discountPiastres: 0,
        items: ocrItems,
      },
      FRIENDS
    );
    expect(split.subtotal.amount).toBe(10000);
    expect(split.grandTotal.amount).toBe(10000);
    expect(split.memberShares.reduce((a, m) => a + m.total.amount, 0)).toBe(10000);
  });

  it("guarantees member totals sum to exact grandTotal with 12% service + 14% Egypt VAT + discount", () => {
    const receipt: ReceiptConfig = {
      id: "r-zooba",
      merchantName: "Zooba Zamalek",
      receiptDate: "2026-11-29",
      payerId: "amr",
      serviceChargeBps: 1200,
      vatBps: 1400,
      discountPiastres: 5000,
      items: [
        { id: "i1", label: "Shared Taameya Platter", quantity: 1, unitPricePiastres: 19000, assigneeIds: ["amr", "salma", "omar", "amr"] },
        { id: "i2", label: "Hawawshi Baladi", quantity: 1, unitPricePiastres: 21500, assigneeIds: ["amr"] },
        { id: "i3", label: "Koshari Bowl", quantity: 1, unitPricePiastres: 16500, assigneeIds: ["salma"] },
        { id: "i4", label: "Sujuk Sandwich", quantity: 1, unitPricePiastres: 20500, assigneeIds: ["omar"] },
      ],
    };

    const result = computeReceiptSplit(receipt, FRIENDS);
    expect(result.unassignedSubtotal.amount).toBe(0);
    const sumOfMembers = result.memberShares.reduce((acc, m) => acc + m.total.amount, 0);
    expect(sumOfMembers).toBe(result.grandTotal.amount);
  });

  it("conserves balances in simplifyGroupDebts even when a bill includes a guest member", () => {
    const ledger: readonly GroupBillLedgerEntry[] = [
      { id: "b1", title: "Dinner", paidByMemberId: "amr", totalPaidPiastres: 30000, owedByMemberPiastres: { amr: 10000, salma: 10000, guest_ali: 10000 } },
      { id: "b2", title: "Coffee", paidByMemberId: "salma", totalPaidPiastres: 15000, owedByMemberPiastres: { amr: 5000, salma: 5000, omar: 5000 } },
    ];
    const simplified = simplifyGroupDebts(ledger, ["amr", "salma", "omar"]);
    const sumNet = Object.values(simplified.netBalances).reduce((a, b) => a + b.amount, 0);
    expect(sumNet).toBe(0);
    const totalSettled = simplified.transfers.reduce((a, t) => a + t.amount.amount, 0);
    expect(totalSettled).toBe(15000);
  });
});
