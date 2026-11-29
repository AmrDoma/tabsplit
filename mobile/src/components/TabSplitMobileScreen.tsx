import { useMemo, useState } from "react";
import { styles } from "./TabSplitMobileScreen.styles";
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import {
  ArrowRight,
  Camera,
  Check,
  Copy,
  LinkSimple,
  Plus,
  Receipt,
  ShareNetwork,
  Users,
} from "@phosphor-icons/react";
import {
  CAIRO_RECEIPT_PRESETS,
  DEFAULT_PARTICIPANTS,
  INITIAL_GROUP_LEDGER,
} from "../data/cairoPresets";
import {
  simplifyGroupDebts,
  type GroupBillLedgerEntry,
} from "../domain/debtSimplifier";
import { Piastres } from "../domain/money";
import { parseReceiptOcrText } from "../domain/receiptOcrParser";
import {
  computeReceiptSplit,
  lineTotalPiastres,
  type Participant,
  type ReceiptConfig,
  type ReceiptLineItem,
} from "../domain/splitCalculator";
import {
  generateSampleReceiptBlob,
  recognizeReceiptImageFile,
} from "../services/ocrRunner";
import {
  publishSharedSplit,
  type SharedSplitRecord,
} from "../services/shareClient";

type MobileTab = "split" | "ocr" | "settle";

interface TabSplitMobileScreenProps {
  readonly onPublishedShare?: (record: SharedSplitRecord) => void;
}

export function TabSplitMobileScreen({
  onPublishedShare,
}: TabSplitMobileScreenProps) {
  const [activeTab, setActiveTab] = useState<MobileTab>("split");
  const [participants] = useState<readonly [Participant, ...Participant[]]>(DEFAULT_PARTICIPANTS);
  const [receipt, setReceipt] = useState<ReceiptConfig>(
    CAIRO_RECEIPT_PRESETS[0]
  );
  const [ledger, setLedger] =
    useState<readonly GroupBillLedgerEntry[]>(INITIAL_GROUP_LEDGER);

  const [newItemLabel, setNewItemLabel] = useState<string>("");
  const [newItemPriceEgp, setNewItemPriceEgp] = useState<string>("");

  const [ocrDraftText, setOcrDraftText] = useState<string>(
    "ZOOBA ZAMALEK\n2x Hawawshi Baladi 430.00\n1x Shared Taameya 165.00\n2x Hibiscus Tea 170.00"
  );
  const [ocrBusy, setOcrBusy] = useState<boolean>(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [publishing, setPublishing] = useState<boolean>(false);

  const splitSummary = useMemo(
    () => computeReceiptSplit(receipt, participants),
    [receipt, participants]
  );

  const simplifiedGroup = useMemo(
    () =>
      simplifyGroupDebts(
        ledger,
        participants.map((p) => p.id)
      ),
    [ledger, participants]
  );

  const payer = useMemo(
    () =>
      participants.find((p) => p.id === receipt.payerId) ?? participants[0],
    [participants, receipt.payerId]
  );

  const toggleItemAssignee = (itemId: string, memberId: string) => {
    setReceipt((prev) => ({
      ...prev,
      items: prev.items.map((item) => {
        if (item.id !== itemId) {
          return item;
        }
        const exists = item.assigneeIds.includes(memberId);
        const nextIds = exists
          ? item.assigneeIds.filter((id) => id !== memberId)
          : [...item.assigneeIds, memberId];
        return { ...item, assigneeIds: nextIds };
      }),
    }));
  };

  const assignEveryone = (itemId: string) => {
    const allIds = participants.map((p) => p.id);
    setReceipt((prev) => ({
      ...prev,
      items: prev.items.map((item) =>
        item.id === itemId ? { ...item, assigneeIds: allIds } : item
      ),
    }));
  };

  const handleAddManualItem = () => {
    const cleanName = newItemLabel.trim();
    const parsedEgp = Number.parseFloat(newItemPriceEgp);
    if (cleanName.length < 2 || !Number.isFinite(parsedEgp) || parsedEgp <= 0) {
      setStatusNote("Enter a valid item name and EGP price above 0.");
      return;
    }
    const created: ReceiptLineItem = {
      id: `manual-${Date.now()}`,
      label: cleanName,
      quantity: 1,
      unitPricePiastres: Math.round(parsedEgp * 100),
      assigneeIds: [payer.id],
    };
    setReceipt((prev) => ({ ...prev, items: [...prev.items, created] }));
    setNewItemLabel("");
    setNewItemPriceEgp("");
    setStatusNote(`Added ${cleanName}.`);
  };

  const handleRunLiveSampleOcr = async () => {
    setOcrBusy(true);
    setStatusNote("Running local Tesseract.js WASM OCR on thermal receipt...");
    try {
      const sampleBlob = await generateSampleReceiptBlob();
      const extractedText = await recognizeReceiptImageFile(sampleBlob);
      setOcrDraftText(extractedText.trim());
      const parsedItems = parseReceiptOcrText(extractedText, [payer.id]);
      if (parsedItems.length > 0) {
        setReceipt((prev) => ({
          ...prev,
          id: `ocr-${Date.now()}`,
          merchantName: "Cairo Kitchen · OCR Scan",
          items: parsedItems,
        }));
        setStatusNote(
          `OCR extracted ${parsedItems.length} line items into Bill Split.`
        );
        setActiveTab("split");
      } else {
        setStatusNote("OCR finished. Review text below and tap Import Lines.");
      }
    } catch (err) {
      setStatusNote(
        err instanceof Error ? err.message : "OCR scan encountered an error."
      );
    } finally {
      setOcrBusy(false);
    }
  };

  const handleImportParsedText = () => {
    const items = parseReceiptOcrText(ocrDraftText, [payer.id]);
    if (items.length === 0) {
      setStatusNote(
        "No priced items detected. Format each line like: 2x Shawarma 290.00"
      );
      return;
    }
    setReceipt((prev) => ({
      ...prev,
      id: `parsed-${Date.now()}`,
      merchantName: "Scanned Receipt",
      items,
    }));
    setStatusNote(`Imported ${items.length} items into active receipt.`);
    setActiveTab("split");
  };

  const handleLogToGroupLedger = () => {
    const owedMap: Record<string, number> = {};
    for (const ms of splitSummary.memberShares) {
      owedMap[ms.participant.id] = ms.total.amount;
    }
    const entry: GroupBillLedgerEntry = {
      id: `led-${Date.now()}`,
      title: receipt.merchantName,
      paidByMemberId: payer.id,
      totalPaidPiastres: splitSummary.grandTotal.amount,
      owedByMemberPiastres: owedMap,
    };
    setLedger((prev) => [entry, ...prev]);
    setStatusNote(`Added ${receipt.merchantName} to group ledger.`);
    setActiveTab("settle");
  };

  const handlePublishShareUrl = async () => {
    setPublishing(true);
    setStatusNote(null);
    try {
      const saved = await publishSharedSplit(receipt, splitSummary, payer);
      onPublishedShare?.(saved);
      setStatusNote(`Live split link /s/${saved.slug} ready!`);
    } catch (err) {
      setStatusNote(
        err instanceof Error ? err.message : "Failed to publish share link."
      );
    } finally {
      setPublishing(false);
    }
  };

  const handleCopyInstapaySummary = async () => {
    const lines = splitSummary.memberShares
      .filter((m) => m.total.amount > 0)
      .map(
        (m) =>
          `- ${m.participant.name}: ${m.total.toEgpString()} EGP (Sub ${m.subtotal.toEgpString()} + Svc/VAT)`
      );
    const message = [
      `${receipt.merchantName} (${receipt.receiptDate})`,
      `Total: ${splitSummary.grandTotal.toEgpString()} EGP`,
      `InstaPay to ${payer.name}: ${payer.instapayHandle}`,
      ...lines,
    ].join("\n");

    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(message);
      setStatusNote("Copied WhatsApp / InstaPay breakdown to clipboard.");
    }
  };

  const findName = (memberId: string): string =>
    participants.find((p) => p.id === memberId)?.name ?? memberId;

  const findHandle = (memberId: string): string =>
    participants.find((p) => p.id === memberId)?.instapayHandle ?? "";

  return (
    <View style={styles.screen}>
      {/* Top Receipt Header */}
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View>
            <Text style={styles.appTitle}>TabSplit</Text>
            <Text style={styles.merchantSubtitle}>
              {receipt.merchantName} · {receipt.receiptDate}
            </Text>
          </View>
          <View style={styles.totalPill}>
            <Text style={styles.totalPillValue}>
              {splitSummary.grandTotal.toEgpString()} EGP
            </Text>
          </View>
        </View>

        {/* Cairo Receipt Presets */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.presetStrip}
        >
          {CAIRO_RECEIPT_PRESETS.map((preset) => {
            const selected = preset.id === receipt.id;
            return (
              <Pressable
                key={preset.id}
                onPress={() => {
                  setReceipt(preset);
                  setStatusNote(null);
                }}
                style={[
                  styles.presetChip,
                  selected ? styles.presetChipActive : null,
                ]}
              >
                <Text
                  style={[
                    styles.presetChipText,
                    selected ? styles.presetChipTextActive : null,
                  ]}
                >
                  {preset.merchantName}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {statusNote ? (
        <View style={styles.toastBanner}>
          <Text style={styles.toastText}>{statusNote}</Text>
        </View>
      ) : null}

      {/* Scrollable Body */}
      <ScrollView
        style={styles.bodyScroll}
        contentContainerStyle={styles.bodyContent}
      >
        {activeTab === "split" && (
          <View>
            {/* Tax & Service Toggles */}
            <View style={styles.taxBar}>
              <Pressable
                onPress={() =>
                  setReceipt((r) => ({
                    ...r,
                    serviceChargeBps: r.serviceChargeBps === 1200 ? 0 : 1200,
                  }))
                }
                style={[
                  styles.taxToggle,
                  receipt.serviceChargeBps > 0 ? styles.taxToggleOn : null,
                ]}
              >
                <Text style={styles.taxToggleText}>
                  Service {receipt.serviceChargeBps / 100}%
                </Text>
              </Pressable>

              <Pressable
                onPress={() =>
                  setReceipt((r) => ({
                    ...r,
                    vatBps: r.vatBps === 1400 ? 0 : 1400,
                  }))
                }
                style={[
                  styles.taxToggle,
                  receipt.vatBps > 0 ? styles.taxToggleOn : null,
                ]}
              >
                <Text style={styles.taxToggleText}>
                  Egypt VAT {receipt.vatBps / 100}%
                </Text>
              </Pressable>

              <Pressable
                onPress={() =>
                  setReceipt((r) => {
                    const idx = participants.findIndex(
                      (p) => p.id === r.payerId
                    );
                    const next =
                      participants[(idx + 1) % participants.length] ??
                      participants[0];
                    return { ...r, payerId: next.id };
                  })
                }
                style={styles.payerChip}
              >
                <Text style={styles.payerChipText}>Paid by {payer.name}</Text>
              </Pressable>
            </View>

            {/* Line Items */}
            {receipt.items.map((item) => {
              const lineTotal = lineTotalPiastres(item);
              return (
                <View key={item.id} style={styles.itemCard}>
                  <View style={styles.itemTopRow}>
                    <Text style={styles.itemTitle}>
                      {item.quantity > 1 ? `${item.quantity}x ` : ""}
                      {item.label}
                    </Text>
                    <Text style={styles.itemPrice}>
                      {lineTotal.toEgpString()} EGP
                    </Text>
                  </View>

                  <View style={styles.assigneeRow}>
                    {participants.map((person) => {
                      const assigned = item.assigneeIds.includes(person.id);
                      return (
                        <Pressable
                          key={person.id}
                          onPress={() => toggleItemAssignee(item.id, person.id)}
                          style={[
                            styles.personPill,
                            assigned ? styles.personPillAssigned : null,
                          ]}
                        >
                          {assigned && (
                            <Check size={12} weight="bold" color="#052e16" />
                          )}
                          <Text
                            style={[
                              styles.personPillText,
                              assigned ? styles.personPillTextAssigned : null,
                            ]}
                          >
                            {person.name}
                          </Text>
                        </Pressable>
                      );
                    })}

                    <Pressable
                      onPress={() => assignEveryone(item.id)}
                      style={styles.allPill}
                    >
                      <Text style={styles.allPillText}>All {participants.length}</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}

            {/* Add Quick Item */}
            <View style={styles.quickAddRow}>
              <TextInput
                accessibilityLabel="New item name"
                placeholder="Item name"
                placeholderTextColor="#94a3b8"
                value={newItemLabel}
                onChangeText={setNewItemLabel}
                style={[styles.textInput, { flex: 1.5 }]}
              />
              <TextInput
                accessibilityLabel="New item price in EGP"
                placeholder="Price EGP"
                placeholderTextColor="#94a3b8"
                keyboardType="decimal-pad"
                value={newItemPriceEgp}
                onChangeText={setNewItemPriceEgp}
                style={[styles.textInput, { flex: 0.75 }]}
              />
              <Pressable onPress={handleAddManualItem} accessibilityLabel="Add item" style={styles.iconBtn}>
                <Plus size={16} weight="bold" color="#052e16" />
              </Pressable>
            </View>

            {/* Exact Piastre Breakdown */}
            <View style={styles.summaryReceipt}>
              <View style={styles.receiptLine}>
                <Text style={styles.receiptMuted}>Subtotal</Text>
                <Text style={styles.receiptMono}>
                  {splitSummary.subtotal.toEgpString()} EGP
                </Text>
              </View>
              {splitSummary.discount.amount > 0 && (
                <View style={styles.receiptLine}>
                  <Text style={styles.receiptMuted}>Promo Discount</Text>
                  <Text style={styles.receiptMono}>
                    -{splitSummary.discount.toEgpString()} EGP
                  </Text>
                </View>
              )}
              <View style={styles.receiptLine}>
                <Text style={styles.receiptMuted}>
                  Service ({receipt.serviceChargeBps / 100}%)
                </Text>
                <Text style={styles.receiptMono}>
                  {splitSummary.serviceCharge.toEgpString()} EGP
                </Text>
              </View>
              <View style={styles.receiptLine}>
                <Text style={styles.receiptMuted}>
                  Egypt VAT ({receipt.vatBps / 100}%)
                </Text>
                <Text style={styles.receiptMono}>
                  {splitSummary.vat.toEgpString()} EGP
                </Text>
              </View>

              <View style={styles.dividerDashed} />

              {splitSummary.memberShares.map((ms) => (
                <View key={ms.participant.id} style={styles.memberShareRow}>
                  <View>
                    <Text style={styles.memberShareName}>
                      {ms.participant.name}
                    </Text>
                    <Text style={styles.memberShareSub}>
                      Sub {ms.subtotal.toEgpString()} + Tax/Svc{" "}
                      {ms.serviceCharge.add(ms.vat).toEgpString()}
                    </Text>
                  </View>
                  <Text style={styles.memberShareTotal}>
                    {ms.total.toEgpString()} EGP
                  </Text>
                </View>
              ))}
            </View>

            {/* Primary Settlement CTAs */}
            <View style={styles.ctaStack}>
              <Pressable
                onPress={() => void handlePublishShareUrl()}
                disabled={publishing}
                style={styles.primaryCta}
              >
                <LinkSimple size={16} weight="bold" color="#052e16" />
                <Text numberOfLines={1} style={styles.primaryCtaText}>
                  {publishing ? "Publishing..." : "Publish Share Link"}
                </Text>
              </Pressable>

              <View style={styles.secondaryCtaRow}>
                <Pressable
                  onPress={() => void handleCopyInstapaySummary()}
                  style={styles.secondaryCta}
                >
                  <Copy size={15} weight="regular" color="#e2e8f0" />
                  <Text numberOfLines={1} style={styles.secondaryCtaText}>Copy InstaPay</Text>
                </Pressable>
                <Pressable
                  onPress={handleLogToGroupLedger}
                  style={styles.secondaryCta}
                >
                  <ShareNetwork size={15} weight="regular" color="#e2e8f0" />
                  <Text numberOfLines={1} style={styles.secondaryCtaText}>Add to Group IOU</Text>
                </Pressable>
              </View>
            </View>
          </View>
        )}

        {activeTab === "ocr" && (
          <View style={styles.ocrContainer}>
            <Text style={styles.sectionHeading}>Local Tesseract Receipt OCR</Text>
            <Text style={styles.sectionBody}>
              Run WASM OCR directly in-browser on a thermal receipt image or paste raw receipt lines to auto-extract items and prices.
            </Text>

            <Pressable
              onPress={() => void handleRunLiveSampleOcr()}
              disabled={ocrBusy}
              style={styles.primaryCta}
            >
              <Camera size={16} weight="bold" color="#052e16" />
              <Text numberOfLines={1} style={styles.primaryCtaText}>
                {ocrBusy ? "Scanning Receipt..." : "Scan Sample Receipt"}
              </Text>
            </Pressable>

            <Text style={styles.inputLabel}>Extracted Receipt Lines</Text>
            <TextInput
              accessibilityLabel="Extracted receipt lines"
              multiline
              numberOfLines={6}
              value={ocrDraftText}
              onChangeText={setOcrDraftText}
              style={styles.ocrTextArea}
            />

            <Pressable
              onPress={handleImportParsedText}
              style={styles.secondaryCtaFull}
            >
              <Text numberOfLines={1} style={styles.secondaryCtaText}>
                Parse &amp; Import Line Items
              </Text>
            </Pressable>
          </View>
        )}

        {activeTab === "settle" && (
          <View style={styles.ocrContainer}>
            <Text style={styles.sectionHeading}>
              Min-Cash-Flow Debt Simplifier
            </Text>
            <Text style={styles.sectionBody}>
              Collapsed {simplifiedGroup.rawEdgeCount} pairwise bill IOUs across{" "}
              {ledger.length} group bills into{" "}
              {simplifiedGroup.transfers.length} direct InstaPay transfers.
            </Text>

            {simplifiedGroup.transfers.map((tr, i) => (
              <View
                key={`${tr.fromMemberId}-${tr.toMemberId}-${i}`}
                style={styles.transferCard}
              >
                <View style={styles.transferTop}>
                  <View style={styles.transferNamesRow}>
                    <Text style={styles.transferNames}>{findName(tr.fromMemberId)}</Text>
                    <ArrowRight size={13} weight="regular" color="#94a3b8" />
                    <Text style={styles.transferNames}>{findName(tr.toMemberId)}</Text>
                  </View>
                  <Text style={styles.transferAmount}>
                    {tr.amount.toEgpString()} EGP
                  </Text>
                </View>
                <Text style={styles.transferHandle}>
                  InstaPay to: {findHandle(tr.toMemberId)}
                </Text>
              </View>
            ))}

            <Text style={[styles.sectionHeading, { marginTop: 14 }]}>
              Logged Group Bills ({ledger.length})
            </Text>
            {ledger.map((bill) => (
              <View key={bill.id} style={styles.ledgerRow}>
                <View>
                  <Text style={styles.itemTitle}>{bill.title}</Text>
                  <Text style={styles.memberShareSub}>
                    Paid by {findName(bill.paidByMemberId)}
                  </Text>
                </View>
                <Text style={styles.receiptMono}>
                  {Piastres.fromPiastres(bill.totalPaidPiastres).toEgpString()}{" "}
                  EGP
                </Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Bottom Native Tab Bar */}
      <View style={styles.bottomBar}>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "split" }}
          onPress={() => setActiveTab("split")}
          style={[styles.bottomTab, activeTab === "split" ? styles.bottomTabSelectedBar : null]}
        >
          <Receipt
            size={19}
            weight={activeTab === "split" ? "bold" : "regular"}
            color={activeTab === "split" ? "#10b981" : "#94a3b8"}
          />
          <Text
            style={[
              styles.bottomTabLabel,
              activeTab === "split" ? styles.bottomTabActive : null,
            ]}
          >
            Split Bill
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "ocr" }}
          onPress={() => setActiveTab("ocr")}
          style={[styles.bottomTab, activeTab === "ocr" ? styles.bottomTabSelectedBar : null]}
        >
          <Camera
            size={19}
            weight={activeTab === "ocr" ? "bold" : "regular"}
            color={activeTab === "ocr" ? "#10b981" : "#94a3b8"}
          />
          <Text
            style={[
              styles.bottomTabLabel,
              activeTab === "ocr" ? styles.bottomTabActive : null,
            ]}
          >
            Scan OCR
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: activeTab === "settle" }}
          onPress={() => setActiveTab("settle")}
          style={[styles.bottomTab, activeTab === "settle" ? styles.bottomTabSelectedBar : null]}
        >
          <Users
            size={19}
            weight={activeTab === "settle" ? "bold" : "regular"}
            color={activeTab === "settle" ? "#10b981" : "#94a3b8"}
          />
          <Text
            style={[
              styles.bottomTabLabel,
              activeTab === "settle" ? styles.bottomTabActive : null,
            ]}
          >
            Group IOU ({simplifiedGroup.transfers.length})
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

