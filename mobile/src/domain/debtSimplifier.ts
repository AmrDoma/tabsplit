import { Piastres } from "./money";

export interface GroupBillLedgerEntry {
  readonly id: string;
  readonly title: string;
  readonly paidByMemberId: string;
  readonly totalPaidPiastres: number;
  readonly owedByMemberPiastres: Readonly<Record<string, number>>;
}

export interface SimplifiedTransfer {
  readonly fromMemberId: string;
  readonly toMemberId: string;
  readonly amount: Piastres;
}

/**
 * Min-Cash-Flow greedy net-balance graph solver.
 * Includes every referenced ledger participant so balances strictly sum to zero.
 */
export function simplifyGroupDebts(
  entries: readonly GroupBillLedgerEntry[],
  memberIds: readonly string[]
): {
  readonly netBalances: Readonly<Record<string, Piastres>>;
  readonly transfers: readonly SimplifiedTransfer[];
  readonly rawEdgeCount: number;
} {
  const allIds = Array.from(
    new Set([
      ...memberIds,
      ...entries.flatMap((b) => [
        b.paidByMemberId,
        ...Object.keys(b.owedByMemberPiastres),
      ]),
    ])
  );

  const netMap = new Map<string, number>();
  for (const id of allIds) {
    netMap.set(id, 0);
  }

  let rawEdgeCount = 0;

  for (const bill of entries) {
    const owedEntries = Object.entries(bill.owedByMemberPiastres).map(
      ([id, val]) => [id, Math.round(val)] as const
    );
    const sumOwed = owedEntries.reduce((acc, [, val]) => acc + val, 0);
    netMap.set(
      bill.paidByMemberId,
      (netMap.get(bill.paidByMemberId) ?? 0) + sumOwed
    );

    for (const [debtorId, owed] of owedEntries) {
      if (owed > 0 && debtorId !== bill.paidByMemberId) {
        rawEdgeCount += 1;
      }
      netMap.set(debtorId, (netMap.get(debtorId) ?? 0) - owed);
    }
  }

  const netBalances: Record<string, Piastres> = {};
  const debtors: { id: string; amount: number }[] = [];
  const creditors: { id: string; amount: number }[] = [];

  for (const id of allIds) {
    const bal = netMap.get(id) ?? 0;
    netBalances[id] = Piastres.fromPiastres(bal);
    if (bal < 0) {
      debtors.push({ id, amount: -bal });
    } else if (bal > 0) {
      creditors.push({ id, amount: bal });
    }
  }

  const transfers: SimplifiedTransfer[] = [];

  while (debtors.length > 0 && creditors.length > 0) {
    debtors.sort((a, b) => b.amount - a.amount);
    creditors.sort((a, b) => b.amount - a.amount);

    const maxDebtor = debtors[0];
    const maxCreditor = creditors[0];
    if (!maxDebtor || !maxCreditor) {
      break;
    }

    const settled = Math.min(maxDebtor.amount, maxCreditor.amount);
    if (settled > 0) {
      transfers.push({
        fromMemberId: maxDebtor.id,
        toMemberId: maxCreditor.id,
        amount: Piastres.fromPiastres(settled),
      });
    }

    maxDebtor.amount -= settled;
    maxCreditor.amount -= settled;

    if (maxDebtor.amount === 0) {
      debtors.shift();
    }
    if (maxCreditor.amount === 0) {
      creditors.shift();
    }
  }

  if (debtors.length !== 0 || creditors.length !== 0) {
    throw new Error("Conservation invariant violated: unsettled balance remained.");
  }

  return { netBalances, transfers, rawEdgeCount };
}
