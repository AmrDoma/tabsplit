import type { Participant, ReceiptConfig, ReceiptSplitSummary } from "../domain/splitCalculator";

export interface SharedMemberRecord {
  readonly member_id: string;
  readonly name: string;
  readonly instapay_handle: string;
  readonly subtotal_piastres: number;
  readonly service_piastres: number;
  readonly vat_piastres: number;
  readonly discount_piastres: number;
  readonly total_piastres: number;
  readonly assigned_items: readonly string[];
}

export interface SharedSplitRecord {
  readonly slug: string;
  readonly merchant_name: string;
  readonly currency: string;
  readonly total_piastres: number;
  readonly created_at: number;
  readonly paid_member_ids: readonly string[];
  readonly details: {
    readonly merchant_name: string;
    readonly receipt_date: string;
    readonly payer_name: string;
    readonly payer_instapay: string;
    readonly service_charge_bps: number;
    readonly vat_bps: number;
    readonly total_piastres: number;
    readonly members: readonly SharedMemberRecord[];
  };
}

function resolveApiUrl(): string {
  const configured = import.meta.env.VITE_API_URL as string | undefined;
  if (configured && configured.trim().length > 0) {
    return configured.replace(/\/+$/, "");
  }
  if (typeof window !== "undefined") {
    return `${window.location.protocol}//${window.location.hostname}:8089`;
  }
  return "http://localhost:8089";
}

export const TABSPLIT_API_URL = resolveApiUrl();

export async function publishSharedSplit(
  receipt: ReceiptConfig,
  summary: ReceiptSplitSummary,
  payer: Participant
): Promise<SharedSplitRecord> {
  const response = await fetch(`${TABSPLIT_API_URL}/api/splits`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      merchant_name: receipt.merchantName,
      receipt_date: receipt.receiptDate,
      currency: "EGP",
      payer_name: payer.name,
      payer_instapay: payer.instapayHandle,
      service_charge_bps: receipt.serviceChargeBps,
      vat_bps: receipt.vatBps,
      total_piastres: summary.grandTotal.amount,
      members: summary.memberShares.map((ms) => ({
        member_id: ms.participant.id,
        name: ms.participant.name,
        instapay_handle: ms.participant.instapayHandle,
        subtotal_piastres: ms.subtotal.amount,
        service_piastres: ms.serviceCharge.amount,
        vat_piastres: ms.vat.amount,
        discount_piastres: ms.discount.amount,
        total_piastres: ms.total.amount,
        assigned_items: ms.assignedItemSummaries,
      })),
    }),
  });
  if (!response.ok) {
    throw new Error(`Failed to publish split link (${response.status})`);
  }
  return (await response.json()) as SharedSplitRecord;
}

export async function fetchSharedSplit(slug: string): Promise<SharedSplitRecord> {
  const response = await fetch(`${TABSPLIT_API_URL}/api/splits/${encodeURIComponent(slug)}`);
  if (!response.ok) {
    throw new Error("Shared split link not found.");
  }
  return (await response.json()) as SharedSplitRecord;
}

export async function toggleMemberPaidRemote(
  slug: string,
  memberId: string
): Promise<SharedSplitRecord> {
  const response = await fetch(
    `${TABSPLIT_API_URL}/api/splits/${encodeURIComponent(slug)}/toggle-paid`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ member_id: memberId }),
    }
  );
  if (!response.ok) {
    throw new Error("Could not update paid status.");
  }
  return (await response.json()) as SharedSplitRecord;
}
