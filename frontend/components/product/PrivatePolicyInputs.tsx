"use client";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/createui/field";
import { Input } from "@/components/createui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem } from "@/components/createui/select";
import type { PrivateAnswer, PrivatePolicy } from "@/lib/private-policy-api";
import MedicalDisclosures, { type MedicalInput } from "./MedicalDisclosures";

export default function PrivatePolicyInputs({ answer, policy, policies, values, onChange }: {
  answer: PrivateAnswer; policy: PrivatePolicy; policies: PrivatePolicy[];
  values: Record<string, string>; onChange: (key: string, value: string) => void;
}) {
  const get = (name: string) => values[`${answer.turn_id}:${name}`] ?? "";
  const set = (name: string, value: string) => onChange(`${answer.turn_id}:${name}`, value);
  const field = (name: string, label: string, type = "text") => <Field size="md" key={name}>
    <FieldLabel htmlFor={`${answer.turn_id}-${name}`}>{label}</FieldLabel>
    <Input id={`${answer.turn_id}-${name}`} type={type} maxLength={200} value={get(name)} onChange={event => set(name, event.target.value)} />
  </Field>;
  return <FieldGroup>{answer.missing_inputs.map(missing => {
    if (missing.kind === "documents") return null;
    if (missing.kind === "disclosures") {
      const selected = policy.members.find(item => item.id === answer.member_id);
      const initial: MedicalInput = { items: (selected?.details.disclosures ?? []) as MedicalInput["items"], complete: false };
      const medical: MedicalInput = get("medical") ? JSON.parse(get("medical")) : initial;
      return <MedicalDisclosures key={missing.key} id={`${answer.turn_id}-medical`} value={medical} onChange={value => set("medical", JSON.stringify(value))} />;
    }
    if (missing.key === "comparison_member_id") {
      const other = policies.find(item => item.id === missing.policy_id);
      return <Field key={missing.key} size="md"><FieldLabel>{missing.label}</FieldLabel><Select aria-label={missing.label} selectedKey={get(missing.key) || null} onSelectionChange={value => set(missing.key, String(value ?? ""))}>
        <SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectGroup>{other?.members.map(item => <SelectItem id={item.id} key={item.id}>{item.name}</SelectItem>)}</SelectGroup></SelectContent>
      </Select></Field>;
    }
    if (missing.kind === "bill") return <fieldset key={missing.key}><legend>{missing.label}</legend>
      {field("current_claim_reference", "Current bill reference")}
      <p>Leave unused categories blank. Do not rename charges to make them eligible. Unlisted charges require review.</p>
      {missing.categories?.map(category => field(`bill_${category}`, `${category} amount (INR)`))}
    </fieldset>;
    if (missing.kind === "room") return <fieldset key={missing.key}><legend>{missing.label}</legend>
      {field("room_days", "Number of room days", "number")}{field("room_rate", "Actual room rate per day (INR)")}
    </fieldset>;
    if (missing.kind === "history") {
      const count = Number(get("history_count") || 0);
      return <fieldset key={missing.key}><legend>Previous claims for this policy year</legend>
        <p>Include every covered member’s paid claims allocated to this policy year in the insurer record, not merely paid during it. Eligible amounts must be after room adjustments and before deductible/co-payment. Exclude the current bill. Pending, disputed or uncertain amounts need review.</p>
        {Array.from({ length: count }, (_, index) => <fieldset key={index}><legend>Previous claim {index + 1}</legend>
          {field(`claim_${index}_reference`, `Claim ${index + 1} reference`)}
          <Field size="md"><FieldLabel>Covered member for claim {index + 1}</FieldLabel><Select aria-label={`Covered member for claim ${index + 1}`} selectedKey={get(`claim_${index}_member`) || null} onSelectionChange={value => set(`claim_${index}_member`, String(value ?? ""))}>
            <SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectGroup>{policy.members.map(member => <SelectItem id={member.id} key={member.id}>{member.name}</SelectItem>)}</SelectGroup></SelectContent>
          </Select></Field>
          {field(`claim_${index}_date`, `Claim ${index + 1} policy-year allocation date`, "date")}
          {field(`claim_${index}_eligible`, `Claim ${index + 1} eligible amount (INR)`)}
          {field(`claim_${index}_paid`, `Claim ${index + 1} insurer paid amount (INR)`)}
        </fieldset>)}
        <Button type="button" variant="neutral-light" appearance="outline" size="sm" disabled={count >= 30} onClick={() => set("history_count", String(count + 1))}><ButtonLabel>Add previous claim</ButtonLabel></Button>
        {count > 0 && <Button type="button" variant="neutral-light" appearance="ghost" size="sm" onClick={() => set("history_count", String(count - 1))}><ButtonLabel>Remove last claim row</ButtonLabel></Button>}
        <Field><FieldLabel htmlFor={`${answer.turn_id}-history-confirmed`}><input id={`${answer.turn_id}-history-confirmed`} type="checkbox" checked={get("history_confirmed") === "true"} onChange={event => set("history_confirmed", String(event.target.checked))} /> I confirm this is the complete previous claim history, including zero claims if no rows were added</FieldLabel></Field>
      </fieldset>;
    }
    if (missing.key === "comparison_policy_id") return <Field key={missing.key} size="md"><FieldLabel>{missing.label}</FieldLabel>
      <Select aria-label={missing.label} selectedKey={get(missing.key) || null} onSelectionChange={value => set(missing.key, String(value ?? ""))}>
        <SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectGroup>{policies.filter(item => item.id !== policy.id).map(item => <SelectItem id={item.id} key={item.id}>{item.name}</SelectItem>)}</SelectGroup></SelectContent>
      </Select>
    </Field>;
    return field(missing.key, missing.label, missing.kind === "date" ? "date" : "text");
  })}</FieldGroup>;
}
