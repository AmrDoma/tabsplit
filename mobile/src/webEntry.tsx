import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowSquareOut,
  CheckCircle,
  CornersOut,
  DeviceMobile,
  Moon,
  Sun,
} from "@phosphor-icons/react";
import { TabSplitMobileScreen } from "./components/TabSplitMobileScreen";
import { Piastres } from "./domain/money";
import {
  fetchSharedSplit,
  TABSPLIT_API_URL,
  toggleMemberPaidRemote,
  type SharedSplitRecord,
} from "./services/shareClient";
import "./webStudio.css";

function StudioShell() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [bezelMode, setBezelMode] = useState<boolean>(true);
  const [sharedSplit, setSharedSplit] = useState<SharedSplitRecord | null>(null);
  const [shareErr, setShareErr] = useState<string | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  useEffect(() => {
    const pathMatch = /^\/s\/([a-z0-9_-]+)/i.exec(window.location.pathname);
    const initialSlug = pathMatch?.[1] ?? "zooba26";
    fetchSharedSplit(initialSlug)
      .then((rec) => setSharedSplit(rec))
      .catch(() =>
        setShareErr("Publish a split from the phone app to preview its live settlement link.")
      );
  }, []);

  const handleTogglePaid = async (memberId: string) => {
    if (!sharedSplit) return;
    try {
      const updated = await toggleMemberPaidRemote(sharedSplit.slug, memberId);
      setSharedSplit(updated);
    } catch (err) {
      setShareErr(err instanceof Error ? err.message : "Could not toggle paid status.");
    }
  };

  return (
    <div className="ts-studio">
      <header className="ts-topbar">
        <div>
          <h1>TabSplit Mobile</h1>
          <p>
            React Native &amp; Expo bill-splitting app with local Tesseract OCR, Hamilton piastre-accurate 12% service + 14% Egypt VAT allocation, and InstaPay share links.
          </p>
        </div>

        <div className="ts-actions">
          <button
            type="button"
            className="ts-btn"
            onClick={() => setBezelMode((prev) => !prev)}
          >
            {bezelMode ? (
              <CornersOut size={16} weight="regular" aria-hidden="true" />
            ) : (
              <DeviceMobile size={16} weight="regular" aria-hidden="true" />
            )}
            <span>{bezelMode ? "Expand Viewport" : "Phone Frame"}</span>
          </button>
          <a
            href={`${TABSPLIT_API_URL}/docs`}
            target="_blank"
            rel="noreferrer"
            className="ts-btn"
          >
            <span>Share API Docs</span>
            <ArrowSquareOut size={15} weight="regular" aria-hidden="true" />
          </a>
          <button
            type="button"
            className="ts-btn"
            onClick={() => setTheme((prev) => (prev === "dark" ? "light" : "dark"))}
            aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
          >
            {theme === "dark" ? (
              <Sun size={16} weight="regular" aria-hidden="true" />
            ) : (
              <Moon size={16} weight="regular" aria-hidden="true" />
            )}
            <span>{theme === "dark" ? "Light" : "Dark"}</span>
          </button>
        </div>
      </header>

      <main className={bezelMode ? "ts-stage" : "ts-stage-full"}>
        {bezelMode ? (
          <div className="ts-phone-bezel" aria-label="Interactive iPhone preview">
            <div className="ts-phone-notch" aria-hidden="true" />
            <div className="ts-phone-viewport">
              <TabSplitMobileScreen
                onPublishedShare={(rec) => {
                  setSharedSplit(rec);
                  setShareErr(null);
                  window.history.replaceState(null, "", `/s/${rec.slug}`);
                }}
              />
            </div>
          </div>
        ) : (
          <div className="ts-full-viewport">
            <TabSplitMobileScreen
              onPublishedShare={(rec) => {
                setSharedSplit(rec);
                setShareErr(null);
              }}
            />
          </div>
        )}

        {bezelMode && (
          <aside className="ts-share-panel" aria-labelledby="live-share-heading">
            <h2 id="live-share-heading">Live Recipient Settlement Link</h2>
            <p className="ts-share-lead">
              Tap &ldquo;Publish Share Link&rdquo; inside the phone to generate a web card where friends inspect itemized shares and mark their InstaPay transfer paid in SQLite.
            </p>

            {sharedSplit ? (
              <>
                <div className="ts-slug-box">
                  <span>
                    {window.location.origin}/s/{sharedSplit.slug}
                  </span>
                  <span className="tabular">
                    {Piastres.fromPiastres(sharedSplit.total_piastres).toEgpString()} EGP
                  </span>
                </div>

                <p style={{ margin: "0 0 0.75rem", fontSize: "0.83rem", color: "var(--text-sub)" }}>
                  <strong style={{ color: "var(--text-main)" }}>
                    {sharedSplit.details.merchant_name}
                  </strong>{" "}
                  · Send InstaPay to{" "}
                  <code style={{ color: "var(--money-ink)" }}>
                    {sharedSplit.details.payer_instapay}
                  </code>
                </p>

                {sharedSplit.details.members.map((m) => {
                  const isPaid = sharedSplit.paid_member_ids.includes(m.member_id);
                  return (
                    <div key={m.member_id} className="ts-shared-member">
                      <div>
                        <div style={{ fontWeight: 600, fontSize: "0.9rem" }}>
                          {m.name} ·{" "}
                          <span className="tabular" style={{ color: "var(--money-ink)" }}>
                            {Piastres.fromPiastres(m.total_piastres).toEgpString()} EGP
                          </span>
                        </div>
                        <div style={{ fontSize: "0.77rem", color: "var(--text-sub)", marginTop: "0.18rem" }}>
                          {m.assigned_items.join(", ") || "No items assigned"}
                        </div>
                      </div>

                      <button
                        type="button"
                        className="ts-paid-toggle"
                        aria-pressed={isPaid}
                        onClick={() => void handleTogglePaid(m.member_id)}
                      >
                        <CheckCircle size={14} weight="regular" aria-hidden="true" />
                        <span>{isPaid ? "Paid" : "Mark Paid"}</span>
                      </button>
                    </div>
                  );
                })}
              </>
            ) : (
              <p style={{ fontSize: "0.84rem", color: "var(--text-sub)" }}>
                {shareErr ?? "Loading shared split..."}
              </p>
            )}
          </aside>
        )}
      </main>
    </div>
  );
}

const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing #root mount element.");
}

createRoot(root).render(
  <StrictMode>
    <StudioShell />
  </StrictMode>
);
