/** Same-origin billing API client (test-mode Razorpay subscriptions, invoices, cancel & refund). */

export type BillingPlanCode = "free" | "voice_starter" | "family_pro";

export type BillingPlan = {
  code: BillingPlanCode;
  name: string;
  currency: string;
  amount_minor: number;
  usd_reference: string;
  billing_period: "forever" | "monthly";
  voice_minutes_per_period: number;
  voice_seconds_per_period: number;
  daily_minutes_cap: number;
  max_call_minutes: number;
  policy_question_limit: number;
  policy_question_scope: "account_lifetime" | "monthly";
  policy_folder_limit: number;
  summary: string;
  features: string[];
  checkout_ready: boolean;
};

export type BillingInvoice = {
  id: string;
  invoice_number: string;
  subscription_id: string;
  payment_id: string | null;
  plan_code: BillingPlanCode;
  plan_name: string;
  currency: string;
  subtotal_minor: number;
  tax_minor: number;
  total_minor: number;
  tax_label: string;
  status: string;
  test_mode: boolean;
  period_start: string;
  period_end: string;
  issued_at: string;
  refund_id: string | null;
  refunded_at: string | null;
};

export type BillingSubscription = {
  subscription_id: string;
  plan_code: BillingPlanCode;
  status: string;
  test_mode: boolean;
  cancel_requested: boolean;
  cancel_requested_at: string | null;
  refund_status: string | null;
  period_end: string | null;
  refund_eligible: boolean;
  refund_reason: string;
};

export type BillingSummary = {
  billing_enabled: boolean;
  live_billing_enabled: boolean;
  test_mode: boolean;
  quota_enforcement_active: boolean;
  seller_legal_name: string;
  gst_enabled: boolean;
  current_plan: BillingPlanCode;
  current_plan_name: string;
  plans: BillingPlan[];
  usage: {
    policy_questions_used: number;
    policy_questions_limit: number;
    policy_question_scope: "account_lifetime" | "monthly";
    policy_folders_used: number;
    policy_folders_limit: number;
    voice_seconds_included: number;
    voice_seconds_used: number;
    voice_seconds_remaining: number;
    voice_max_call_seconds: number;
    voice_daily_seconds_cap: number;
  };
  subscription: BillingSubscription | null;
  invoices: BillingInvoice[];
};

export type InvoiceReceiptPayload = {
  seller_legal_name: string;
  seller_gstin: string | null;
  invoice: BillingInvoice;
  policy_note: string;
};

export type CheckoutResult = {
  subscription_id: string;
  key_id: string;
  plan_code: BillingPlanCode;
  amount_minor: number;
  currency: string;
  test_mode: boolean;
};

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/backend/${path}`, {
    cache: "no-store",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    ...init,
  });
  const payload = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) {
    const detail =
      payload && typeof payload.detail === "string"
        ? payload.detail
        : "The billing request could not be completed.";
    throw new Error(detail);
  }
  return payload as T;
}

export function formatInrMinor(minor: number): string {
  const rupees = minor / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2,
  }).format(rupees);
}

export function getBillingSummary(signal?: AbortSignal): Promise<BillingSummary> {
  return requestJson<BillingSummary>("billing/summary", { method: "GET", signal });
}

export function startBillingCheckout(
  planCode: "voice_starter" | "family_pro",
  idempotencyKey: string
): Promise<CheckoutResult> {
  return requestJson<CheckoutResult>("billing/checkout", {
    method: "POST",
    body: JSON.stringify({ plan_code: planCode, idempotency_key: idempotencyKey }),
  });
}

export function cancelBillingSubscription(
  subscriptionId: string,
  idempotencyKey: string,
  reason?: string
): Promise<{ action: string; status: string; subscription_id: string; duplicate: boolean }> {
  return requestJson(`billing/subscriptions/${encodeURIComponent(subscriptionId)}/cancel`, {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: idempotencyKey,
      ...(reason ? { reason: reason.slice(0, 240) } : {}),
    }),
  });
}

export function refundBillingSubscription(
  subscriptionId: string,
  idempotencyKey: string,
  reason?: string
): Promise<{
  action: string;
  status: string;
  subscription_id: string;
  refund_id?: string;
  duplicate: boolean;
}> {
  return requestJson(`billing/subscriptions/${encodeURIComponent(subscriptionId)}/refund`, {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: idempotencyKey,
      ...(reason ? { reason: reason.slice(0, 240) } : {}),
    }),
  });
}

export function getInvoiceReceipt(invoiceId: string): Promise<InvoiceReceiptPayload> {
  return requestJson<InvoiceReceiptPayload>(
    `billing/invoices/${encodeURIComponent(invoiceId)}/receipt`,
    { method: "GET" }
  );
}
