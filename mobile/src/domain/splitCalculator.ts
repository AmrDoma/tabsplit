import { allocateProportionally, Piastres } from "./money";

export interface Participant {
  readonly id: string;
  readonly name: string;
  readonly instapayHandle: string;
}

export interface ReceiptLineItem {
  readonly id: string;
  readonly label: string;
  readonly quantity: number;
  readonly unitPricePiastres: number;
  readonly totalPricePiastres?: number;
  readonly assigneeIds: readonly string[];
}

export interface ReceiptConfig {
  readonly id: string;
  readonly merchantName: string;
  readonly receiptDate: string;
  readonly payerId: string;
  readonly serviceChargeBps: number;
  readonly vatBps: number;
  readonly discountPiastres: number;
  readonly items: readonly ReceiptLineItem[];
}

export interface MemberShareBreakdown {
  readonly participant: Participant;
  readonly subtotal: Piastres;
  readonly serviceCharge: Piastres;
  readonly vat: Piastres;
  readonly discount: Piastres;
  readonly total: Piastres;
  readonly assignedItemSummaries: readonly string[];
}

export interface ReceiptSplitSummary {
  readonly subtotal: Piastres;
  readonly serviceCharge: Piastres;
  readonly vat: Piastres;
  readonly discount: Piastres;
  readonly grandTotal: Piastres;
  readonly unassignedSubtotal: Piastres;
  readonly memberShares: readonly MemberShareBreakdown[];
}

export function lineTotalPiastres(item: ReceiptLineItem): Piastres {
  if (item.totalPricePiastres !== undefined) {
    return Piastres.fromPiastres(Math.round(item.totalPricePiastres));
  }
  return Piastres.fromPiastres(Math.round(item.quantity * item.unitPricePiastres));
}

export function computeReceiptSplit(
  receipt: ReceiptConfig,
  participants: readonly Participant[]
): ReceiptSplitSummary {
  const memberSubtotals = new Map<string, Piastres>();
  const memberItems = new Map<string, string[]>();
  const validIds = new Set(participants.map((p) => p.id));

  for (const p of participants) {
    memberSubtotals.set(p.id, Piastres.zero());
    memberItems.set(p.id, []);
  }

  let receiptSubtotal = Piastres.zero();
  let unassignedSubtotal = Piastres.zero();

  for (const item of receipt.items) {
    const lineTotal = lineTotalPiastres(item);
    receiptSubtotal = receiptSubtotal.add(lineTotal);

    const activeAssignees = Array.from(new Set(item.assigneeIds)).filter((id) =>
      validIds.has(id)
    );
    if (activeAssignees.length === 0) {
      unassignedSubtotal = unassignedSubtotal.add(lineTotal);
      continue;
    }

    const equalWeights = activeAssignees.map(() => 1);
    const splits = allocateProportionally(lineTotal, equalWeights);
    activeAssignees.forEach((memberId, idx) => {
      const share = splits[idx] ?? Piastres.zero();
      const prev = memberSubtotals.get(memberId) ?? Piastres.zero();
      memberSubtotals.set(memberId, prev.add(share));

      const bucket = memberItems.get(memberId);
      if (bucket) {
        const prefix =
          activeAssignees.length > 1
            ? `1/${activeAssignees.length} `
            : item.quantity > 1
              ? `${item.quantity}x `
              : "";
        bucket.push(`${prefix}${item.label}`);
      }
    });
  }

  const rawDiscount = Math.round(
    Math.min(Math.max(0, receipt.discountPiastres), receiptSubtotal.amount)
  );
  const discountTotal = Piastres.fromPiastres(rawDiscount);
  const netAfterDiscount = receiptSubtotal.subtract(discountTotal);

  const serviceTotal = Piastres.fromPiastres(
    Math.round((netAfterDiscount.amount * receipt.serviceChargeBps) / 10000)
  );
  const taxableBase = netAfterDiscount.add(serviceTotal);
  const vatTotal = Piastres.fromPiastres(
    Math.round((taxableBase.amount * receipt.vatBps) / 10000)
  );
  const grandTotal = taxableBase.add(vatTotal);

  const assignedSubweights = participants.map(
    (p) => (memberSubtotals.get(p.id) ?? Piastres.zero()).amount
  );
  const assignedSum = assignedSubweights.reduce((a, b) => a + b, 0);
  const assignedRatio =
    receiptSubtotal.amount > 0 ? assignedSum / receiptSubtotal.amount : 0;

  const allocatableDiscount = Piastres.fromPiastres(
    Math.round(discountTotal.amount * assignedRatio)
  );
  const allocatableService = Piastres.fromPiastres(
    Math.round(serviceTotal.amount * assignedRatio)
  );
  const allocatableVat = Piastres.fromPiastres(
    Math.round(vatTotal.amount * assignedRatio)
  );

  const discountShares = allocateProportionally(allocatableDiscount, assignedSubweights);
  const serviceShares = allocateProportionally(allocatableService, assignedSubweights);
  const vatShares = allocateProportionally(allocatableVat, assignedSubweights);

  const memberShares: MemberShareBreakdown[] = participants.map((participant, idx) => {
    const sub = memberSubtotals.get(participant.id) ?? Piastres.zero();
    const disc = discountShares[idx] ?? Piastres.zero();
    const srv = serviceShares[idx] ?? Piastres.zero();
    const vt = vatShares[idx] ?? Piastres.zero();
    const tot = sub.subtract(disc).add(srv).add(vt);
    return {
      participant,
      subtotal: sub,
      serviceCharge: srv,
      vat: vt,
      discount: disc,
      total: tot,
      assignedItemSummaries: memberItems.get(participant.id) ?? [],
    };
  });

  return {
    subtotal: receiptSubtotal,
    serviceCharge: serviceTotal,
    vat: vatTotal,
    discount: discountTotal,
    grandTotal,
    unassignedSubtotal,
    memberShares,
  };
}
