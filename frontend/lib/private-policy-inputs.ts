import type { PrivateAnswer, PrivatePolicy } from "./private-policy-api";

export function paise(value: string): number {
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(value.trim())) throw new Error("Enter an INR amount with up to two decimal places, without commas.");
  const [whole, fraction = ""] = value.trim().split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function missingPolicyInputs(answer: PrivateAnswer, values: Record<string, string>, policy: PrivatePolicy) {
  const get = (name: string) => values[`${answer.turn_id}:${name}`]?.trim() ?? "";
  const result: Record<string, unknown> = {};
  for (const missing of answer.missing_inputs) {
    if (missing.kind === "documents") continue;
    if (missing.kind === "disclosures") {
      const medical = JSON.parse(get("medical") || "null");
      if (!medical?.complete || !Array.isArray(medical.items)) throw new Error("Confirm this member's medical declarations, including an empty list when appropriate.");
      if (medical.items.some((item: { condition: string }) => !item.condition.trim())) throw new Error("Name each declared condition or remove the empty row.");
      result.disclosures = medical.items; result.disclosures_complete = true;
    } else if (missing.kind === "history") {
      if (get("history_confirmed") !== "true") throw new Error("Confirm whether this is the complete previous claim history, including zero claims.");
      result.history_confirmed = true;
      result.claims = Array.from({ length: Number(get("history_count") || 0) }, (_, index) => {
        const prefix = `claim_${index}`;
        const member = get(`${prefix}_member`);
        if (!policy.members.some(item => item.id === member)) throw new Error("Select the covered member for every previous claim.");
        const date = get(`${prefix}_date`), reference = get(`${prefix}_reference`);
        if (!date || !reference) throw new Error("Each previous claim needs its reference and insurer policy-year allocation date.");
        return { member_id: member, date, reference, eligible_paise: paise(get(`${prefix}_eligible`)), paid_paise: paise(get(`${prefix}_paid`)) };
      });
    } else if (missing.kind === "bill") {
      const reference = get("current_claim_reference");
      if (!reference) throw new Error("Add a unique reference for the current bill, not a previous claim.");
      result.current_claim_reference = reference;
      const bill = (missing.categories ?? []).filter(category => get(`bill_${category}`) !== "")
        .map(category => ({ category, amount_paise: paise(get(`bill_${category}`)) }));
      if (!bill.length) throw new Error("Add at least one bill amount.");
      result.bill = bill;
    } else if (missing.kind === "room") {
      const days = get("room_days");
      if (!/^\d{1,3}$/.test(days) || Number(days) < 1 || Number(days) > 365) throw new Error("Enter room days between 1 and 365.");
      result.room_days = Number(days); result.room_rate_paise = paise(get("room_rate"));
    } else {
      const value = get(missing.key);
      if (!value) throw new Error(missing.label);
      result[missing.key] = value;
    }
  }
  return result;
}
