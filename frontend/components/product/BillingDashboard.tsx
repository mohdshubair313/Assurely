"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  CheckIcon,
  FileClauseIcon,
  RefreshIcon,
  ShieldCheckIcon,
  SparkBeaconIcon,
} from "@/components/brand/AssurelyIcons";
import {
  cancelBillingSubscription,
  formatInrMinor,
  getBillingSummary,
  getInvoiceReceipt,
  refundBillingSubscription,
  startBillingCheckout,
  type BillingInvoice,
  type BillingPlan,
  type BillingSummary,
  type InvoiceReceiptPayload,
} from "@/lib/billing-api";
import styles from "./BillingDashboard.module.css";

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => {
      open: () => void;
    };
  }
}

const FALLBACK_PLANS: BillingPlan[] = [
  {
    code: "free",
    name: "Free",
    currency: "INR",
    amount_minor: 0,
    usd_reference: "$0",
    billing_period: "forever",
    voice_minutes_per_period: 0,
    voice_seconds_per_period: 0,
    daily_minutes_cap: 0,
    max_call_minutes: 0,
    policy_question_limit: 3,
    policy_question_scope: "account_lifetime",
    policy_folder_limit: 1,
    summary: "Read clause guides, try the decoder, and ask up to 3 private policy questions.",
    features: [
      "3 written private policy questions per account",
      "1 private policy folder with source citations",
      "Public policy decoder, guides & cost explorer",
      "Silent text voice simulation (/voice-demo)",
    ],
    checkout_ready: false,
  },
  {
    code: "voice_starter",
    name: "Voice Starter",
    currency: "INR",
    amount_minor: 19900,
    usd_reference: "~$2.3",
    billing_period: "monthly",
    voice_minutes_per_period: 10,
    voice_seconds_per_period: 600,
    daily_minutes_cap: 10,
    max_call_minutes: 5,
    policy_question_limit: 50,
    policy_question_scope: "monthly",
    policy_folder_limit: 3,
    summary: "Designed for individual policy reading with 10 live Sanjay minutes each month.",
    features: [
      "10 live voice minutes per month (5 min/call max)",
      "50 written private policy questions per month",
      "3 private policy folders with citation links",
      "Cancel anytime; 7-day refund if under 2 voice mins used",
    ],
    checkout_ready: false,
  },
  {
    code: "family_pro",
    name: "Family Pro",
    currency: "INR",
    amount_minor: 49900,
    usd_reference: "~$5.8",
    billing_period: "monthly",
    voice_minutes_per_period: 25,
    voice_seconds_per_period: 1500,
    daily_minutes_cap: 10,
    max_call_minutes: 5,
    policy_question_limit: 200,
    policy_question_scope: "monthly",
    policy_folder_limit: 10,
    summary: "Built for households managing multiple policy PDFs and 25 live voice minutes.",
    features: [
      "25 live voice minutes per month (5 min/call, 10 min/day cap)",
      "200 written private policy questions per month",
      "10 household policy folders & comparison reports",
      "Cancel anytime; 7-day refund if under 2 voice mins used",
    ],
    checkout_ready: false,
  },
];

function loadRazorpayScript(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export default function BillingDashboard() {
  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "info" | "ok" | "error"; text: string } | null>(
    null
  );
  const [receipt, setReceipt] = useState<InvoiceReceiptPayload | null>(null);
  const [confirmAction, setConfirmAction] = useState<"cancel" | "refund" | null>(null);

  const loadSummary = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const data = await getBillingSummary(signal);
      if (!signal?.aborted) {
        setSummary(data);
      }
    } catch (err) {
      if (!signal?.aborted) {
        setNotice({
          kind: "info",
          text:
            err instanceof Error
              ? `${err.message} Showing plan preview.`
              : "Showing plan preview while billing status is unavailable.",
        });
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void getBillingSummary(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setSummary(data);
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setNotice({
            kind: "info",
            text:
              err instanceof Error
                ? `${err.message} Showing plan preview.`
                : "Showing plan preview while billing status is unavailable.",
          });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  async function handleCheckout(planCode: "voice_starter" | "family_pro") {
    setBusyAction(`checkout:${planCode}`);
    setNotice(null);
    try {
      const result = await startBillingCheckout(planCode, crypto.randomUUID());
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        setNotice({
          kind: "error",
          text: "Could not load Razorpay Checkout script. Verify network access and retry.",
        });
        return;
      }
      const rzp = new window.Razorpay({
        key: result.key_id,
        subscription_id: result.subscription_id,
        name: summary?.seller_legal_name ?? "Assurely",
        description:
          planCode === "family_pro"
            ? "Family Pro — Test Mode (25 voice min/mo)"
            : "Voice Starter — Test Mode (10 voice min/mo)",
        theme: { color: "#C79246" },
        handler: () => {
          setNotice({
            kind: "ok",
            text: "Test checkout completed. Voice minutes and your invoice activate once Razorpay's signed webhook is verified.",
          });
          void loadSummary();
        },
        modal: {
          ondismiss: () => {
            setNotice({
              kind: "info",
              text: "Checkout closed. No charge or voice entitlement was activated.",
            });
          },
        },
      });
      rzp.open();
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not start test checkout.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSubscriptionAction(action: "cancel" | "refund") {
    const subId = summary?.subscription?.subscription_id;
    if (!subId) return;
    setBusyAction(action);
    setNotice(null);
    try {
      if (action === "cancel") {
        await cancelBillingSubscription(subId, crypto.randomUUID(), "Requested from billing page");
        setNotice({
          kind: "ok",
          text: "Renewal cancellation scheduled. Remaining minutes stay active until the end of your current period.",
        });
      } else {
        const res = await refundBillingSubscription(
          subId,
          crypto.randomUUID(),
          "Requested within 7-day refund policy"
        );
        setNotice({
          kind: "ok",
          text: `Full refund initiated${res.refund_id ? ` (${res.refund_id})` : ""}. Invoice marked Refunded and remaining voice minutes revoked.`,
        });
      }
      setConfirmAction(null);
      await loadSummary();
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : `Could not complete ${action}.`,
      });
    } finally {
      setBusyAction(null);
    }
  }

  async function handleOpenReceipt(inv: BillingInvoice) {
    setBusyAction(`receipt:${inv.id}`);
    setNotice(null);
    try {
      const data = await getInvoiceReceipt(inv.id);
      setReceipt(data);
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error ? err.message : "Could not load invoice receipt.",
      });
    } finally {
      setBusyAction(null);
    }
  }

  const plans = summary?.plans ?? FALLBACK_PLANS;
  const currentPlan = summary?.current_plan ?? "free";
  const usage = summary?.usage;
  const sub = summary?.subscription ?? null;
  const invoices = summary?.invoices ?? [];
  const voiceRemainingMin = usage ? Math.floor(usage.voice_seconds_remaining / 60) : 0;

  return (
    <div className={styles.page}>
      <header className={`${styles.heroBand} ${styles.noPrint}`}>
        <p className={styles.eyebrow}>
          <span aria-hidden="true" />
          {summary?.billing_enabled ? "Razorpay Test Mode · No real charges" : "Test Mode Ready · Keys not set"}
        </p>
        <h1 className={styles.title}>Plans &amp; subscription settings</h1>
        <p className={styles.lede}>
          Compare need-fit tiers, monitor policy question and voice quotas, manage renewal cancellations or 7-day refunds, and print itemized receipts. No real card charges occur in test mode.
        </p>
      </header>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`${styles.notice} ${
            notice.kind === "error"
              ? styles.noticeError
              : notice.kind === "ok"
                ? styles.noticeOk
                : ""
          } ${styles.noPrint}`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            className={styles.noticeDismiss}
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Current subscription & quota summary */}
      <section className={`${styles.subCard} ${styles.noPrint}`} aria-labelledby="current-plan-heading">
        <div className={styles.subMain}>
          <span className={styles.subBadge}>
            <ShieldCheckIcon size={13} accent="gold" aria-hidden="true" />
            {loading ? "Loading plan..." : "Current workspace plan"}
          </span>
          <h2 id="current-plan-heading" className={styles.subTitle}>
            {summary?.current_plan_name ?? "Free"}
          </h2>
          <p className={styles.subDesc}>
            {summary?.billing_enabled
              ? "Razorpay Test Mode checkout and signed webhooks are active. Paid minutes only activate after verified webhook reconciliation."
              : "Razorpay test keys (rzp_test_*) are not enabled on this server yet. Quota tracking, cancel/refund rules, and invoice receipts are ready to test once enabled."}
          </p>
          <div className={styles.subActions}>
            <button
              type="button"
              className={styles.planBtn}
              disabled={loading || busyAction !== null}
              onClick={() => void loadSummary()}
            >
              <RefreshIcon size={14} aria-hidden="true" />
              Refresh status
            </button>
          </div>
        </div>

        <div className={styles.subStats}>
          <div className={styles.statBox}>
            <span>Policy questions</span>
            <strong>
              {usage
                ? `${usage.policy_questions_used} / ${usage.policy_questions_limit}`
                : "0 / 3"}
            </strong>
          </div>
          <div className={styles.statBox}>
            <span>Policy folders</span>
            <strong>
              {usage ? `${usage.policy_folders_used} / ${usage.policy_folders_limit}` : "0 / 1"}
            </strong>
          </div>
          <div className={styles.statBox}>
            <span>Voice minutes</span>
            <strong>
              {usage && usage.voice_seconds_included > 0
                ? `${voiceRemainingMin} min left`
                : "0 min (text demo free)"}
            </strong>
          </div>
        </div>
      </section>

      {/* Active subscription management: cancel & refund */}
      {sub && (
        <section className={`${styles.manageCard} ${styles.noPrint}`} aria-labelledby="manage-sub-heading">
          <div className={styles.manageHead}>
            <div>
              <h2 id="manage-sub-heading" className={styles.sectionTitleSmall}>
                Subscription management
              </h2>
              <p className={styles.subDesc}>
                ID: <code>{sub.subscription_id}</code> · Status: <strong>{sub.status}</strong>
                {sub.period_end ? ` · Period ends ${formatDate(sub.period_end)}` : ""}
                {sub.cancel_requested ? " · Auto-renewal stopped" : ""}
                {sub.refund_status ? ` · Refund: ${sub.refund_status}` : ""}
              </p>
            </div>
            <div className={styles.manageBtns}>
              {sub.status === "active" && !sub.cancel_requested && (
                <button
                  type="button"
                  className={styles.planBtn}
                  disabled={busyAction !== null}
                  onClick={() => setConfirmAction("cancel")}
                >
                  Cancel renewal
                </button>
              )}
              <button
                type="button"
                className={styles.dangerBtn}
                disabled={!sub.refund_eligible || busyAction !== null}
                title={sub.refund_reason}
                onClick={() => setConfirmAction("refund")}
              >
                Request full refund
              </button>
            </div>
          </div>
          <p className={styles.policyHint}>{sub.refund_reason}</p>

          {confirmAction && (
            <div className={styles.confirmBox} role="alertdialog" aria-label="Confirm billing action">
              <p>
                {confirmAction === "cancel"
                  ? "Stop future renewals? Your remaining paid minutes stay usable until the end of this billing period."
                  : "Issue a full test-mode refund? Your remaining voice minutes will be revoked immediately and the invoice marked Refunded."}
              </p>
              <div className={styles.manageBtns}>
                <button
                  type="button"
                  className={confirmAction === "refund" ? styles.dangerBtnSolid : styles.planBtnPrimary}
                  disabled={busyAction !== null}
                  onClick={() => void handleSubscriptionAction(confirmAction)}
                >
                  {busyAction === confirmAction
                    ? "Processing..."
                    : confirmAction === "cancel"
                      ? "Confirm cancel renewal"
                      : "Confirm full refund"}
                </button>
                <button
                  type="button"
                  className={styles.planBtn}
                  disabled={busyAction !== null}
                  onClick={() => setConfirmAction(null)}
                >
                  Keep plan
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Plan cards */}
      <section className={styles.noPrint} aria-labelledby="plans-heading">
        <div className={styles.sectionHead}>
          <h2 id="plans-heading" className={styles.sectionTitle}>
            Available plans
          </h2>
          <p className={styles.sectionNote}>
            Need-fit tiers built around verified voice unit costs — 5 min/call cap, no minute rollover, hard cutoff at zero balance.
          </p>
        </div>

        <div className={styles.planGrid}>
          {plans.map((plan) => {
            const isCurrent = plan.code === currentPlan;
            const isPaid = plan.code !== "free";
            const featured = plan.code === "voice_starter";
            return (
              <article
                key={plan.code}
                className={`${styles.planCard} ${featured ? styles.planFeatured : ""}`}
              >
                <div className={styles.planHead}>
                  <span className={styles.planBadge}>
                    <SparkBeaconIcon size={12} accent="gold" aria-hidden="true" />
                    {isCurrent ? "Current plan" : isPaid ? "Test mode plan" : "Always free"}
                  </span>
                  <h3 className={styles.planName}>{plan.name}</h3>
                  <div className={styles.planPriceRow}>
                    <strong>{plan.amount_minor === 0 ? "₹0" : formatInrMinor(plan.amount_minor)}</strong>
                    <span>
                      {plan.billing_period === "forever"
                        ? "No card required"
                        : `/ month (${plan.usd_reference})`}
                    </span>
                  </div>
                  <p className={styles.planSummary}>{plan.summary}</p>
                </div>

                <ul className={styles.featureList}>
                  {plan.features.map((feature) => (
                    <li key={feature}>
                      <CheckIcon size={15} aria-hidden="true" />
                      <span>{feature}</span>
                    </li>
                  ))}
                </ul>

                {!isPaid ? (
                  <Link href="/workspace" prefetch={false} className={styles.planBtn}>
                    Open workspace
                    <ArrowRightIcon size={14} aria-hidden="true" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    className={featured ? styles.planBtnPrimary : styles.planBtn}
                    disabled={
                      !plan.checkout_ready ||
                      isCurrent ||
                      busyAction !== null
                    }
                    onClick={() =>
                      void handleCheckout(plan.code as "voice_starter" | "family_pro")
                    }
                  >
                    {isCurrent
                      ? "Active on this account"
                      : busyAction === `checkout:${plan.code}`
                        ? "Opening checkout..."
                        : plan.checkout_ready
                          ? `Start test checkout (${formatInrMinor(plan.amount_minor)})`
                          : "Test keys not enabled"}
                    {!isCurrent && <ArrowRightIcon size={14} aria-hidden="true" />}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      </section>

      {/* Refund & cancellation policy strip */}
      <section className={`${styles.policyCard} ${styles.noPrint}`} aria-labelledby="policy-heading">
        <h2 id="policy-heading" className={styles.sectionTitleSmall}>
          Cancellation, refund &amp; invoice policy
        </h2>
        <div className={styles.policyGrid}>
          <div>
            <strong>Cancel anytime</strong>
            <p>
              Stops next auto-renewal immediately. Paid minutes stay usable until the end of the current cycle.
            </p>
          </div>
          <div>
            <strong>7-day refund window</strong>
            <p>
              Full refund within 7 calendar days of payment if under 2 live voice minutes have been used in that period.
            </p>
          </div>
          <div>
            <strong>Itemized receipts</strong>
            <p>
              Every captured payment generates a sequential invoice number (`ASR-TEST-YYYY-NNNNN` in test mode) with print-ready PDF output.
            </p>
          </div>
        </div>
      </section>

      {/* Invoice history */}
      <section className={`${styles.invoiceCard} ${styles.noPrint}`} aria-labelledby="invoices-heading">
        <div className={styles.invoiceHead}>
          <FileClauseIcon size={17} accent="sky" aria-hidden="true" />
          <h2 id="invoices-heading">Invoice history</h2>
        </div>

        {invoices.length === 0 ? (
          <p className={styles.invoiceEmpty}>
            No invoices recorded yet. Once a Razorpay test payment clears webhook verification, your printable receipt appears here automatically.
          </p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.invoiceTable}>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Plan</th>
                  <th>Issued</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Receipt</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td>
                      <code>{inv.invoice_number}</code>
                    </td>
                    <td>{inv.plan_name}</td>
                    <td>{formatDate(inv.issued_at)}</td>
                    <td>{formatInrMinor(inv.total_minor)}</td>
                    <td>
                      <span
                        className={
                          inv.status === "refunded" ? styles.statusRefunded : styles.statusPaid
                        }
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className={styles.receiptLinkBtn}
                        disabled={busyAction !== null}
                        onClick={() => void handleOpenReceipt(inv)}
                      >
                        View / print
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Printable Invoice Receipt Modal */}
      {receipt && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="receipt-title"
        >
          <div className={styles.receiptSheet}>
            <div className={styles.receiptHeader}>
              <div>
                <p className={styles.receiptBrand}>{receipt.seller_legal_name}</p>
                <h2 id="receipt-title" className={styles.receiptTitle}>
                  {receipt.invoice.test_mode ? "Test Invoice / Receipt" : "Tax Invoice / Receipt"}
                </h2>
              </div>
              <span className={styles.receiptTag}>
                {receipt.invoice.test_mode ? "TEST MODE" : receipt.invoice.status.toUpperCase()}
              </span>
            </div>

            <dl className={styles.receiptMeta}>
              <div>
                <dt>Invoice No.</dt>
                <dd>{receipt.invoice.invoice_number}</dd>
              </div>
              <div>
                <dt>Issued Date</dt>
                <dd>{formatDate(receipt.invoice.issued_at)}</dd>
              </div>
              <div>
                <dt>Billing Period</dt>
                <dd>
                  {formatDate(receipt.invoice.period_start)} – {formatDate(receipt.invoice.period_end)}
                </dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{receipt.invoice.status.toUpperCase()}</dd>
              </div>
              <div>
                <dt>Subscription ID</dt>
                <dd>{receipt.invoice.subscription_id}</dd>
              </div>
              <div>
                <dt>Payment ID</dt>
                <dd>{receipt.invoice.payment_id ?? "—"}</dd>
              </div>
              {receipt.seller_gstin && (
                <div>
                  <dt>Seller GSTIN</dt>
                  <dd>{receipt.seller_gstin}</dd>
                </div>
              )}
              {receipt.invoice.refund_id && (
                <div>
                  <dt>Refund Reference</dt>
                  <dd>
                    {receipt.invoice.refund_id} ({formatDate(receipt.invoice.refunded_at)})
                  </dd>
                </div>
              )}
            </dl>

            <div className={styles.receiptLines}>
              <div className={styles.receiptRow}>
                <span>{receipt.invoice.plan_name} (monthly subscription)</span>
                <strong>{formatInrMinor(receipt.invoice.subtotal_minor)}</strong>
              </div>
              <div className={styles.receiptRow}>
                <span>{receipt.invoice.tax_label}</span>
                <strong>{formatInrMinor(receipt.invoice.tax_minor)}</strong>
              </div>
              <div className={`${styles.receiptRow} ${styles.receiptTotal}`}>
                <span>Total</span>
                <strong>{formatInrMinor(receipt.invoice.total_minor)}</strong>
              </div>
            </div>

            <p className={styles.receiptNote}>{receipt.policy_note}</p>

            <div className={`${styles.receiptActions} ${styles.noPrint}`}>
              <button
                type="button"
                className={styles.planBtnPrimary}
                onClick={() => window.print()}
              >
                Print / Save PDF
              </button>
              <button
                type="button"
                className={styles.planBtn}
                onClick={() => setReceipt(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
