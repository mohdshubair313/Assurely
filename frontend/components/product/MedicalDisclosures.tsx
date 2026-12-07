"use client";
import { Button, ButtonLabel } from "@/components/createui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/createui/field";
import { Input } from "@/components/createui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectGroup, SelectItem } from "@/components/createui/select";

export interface MedicalRecord {
  condition: string; diagnosed_on: string | null; treatment: string; disclosed_in_proposal: boolean | null;
}
export interface MedicalInput { items: MedicalRecord[]; complete: boolean }
export default function MedicalDisclosures({ id, value, onChange }: { id: string; value: MedicalInput; onChange: (value: MedicalInput) => void }) {
  const change = (index: number, update: Partial<MedicalRecord>) => onChange({ ...value, items: value.items.map((item, position) => position === index ? { ...item, ...update } : item) });
  return <fieldset><legend>Medical disclosures for this member</legend><p>This is your record, not a verified insurer proposal. Leave unknown dates blank; do not guess.</p>
    {value.items.map((item, index) => <FieldGroup key={index}>
      <Field size="md"><FieldLabel htmlFor={`${id}-${index}-condition`}>Condition {index + 1}</FieldLabel><Input id={`${id}-${index}-condition`} maxLength={100} value={item.condition} onChange={event => change(index, { condition: event.target.value })} /></Field>
      <Field size="md"><FieldLabel htmlFor={`${id}-${index}-diagnosis`}>Diagnosis date {index + 1} (if known)</FieldLabel><Input id={`${id}-${index}-diagnosis`} type="date" value={item.diagnosed_on ?? ""} onChange={event => change(index, { diagnosed_on: event.target.value || null })} /></Field>
      <Field size="md"><FieldLabel htmlFor={`${id}-${index}-treatment`}>Treatment or medicines {index + 1}</FieldLabel><Input id={`${id}-${index}-treatment`} maxLength={300} value={item.treatment} onChange={event => change(index, { treatment: event.target.value })} /></Field>
      <Field size="md"><FieldLabel>Proposal disclosure {index + 1}</FieldLabel><Select aria-label={`Proposal disclosure ${index + 1}`} selectedKey={item.disclosed_in_proposal === null ? "unknown" : item.disclosed_in_proposal ? "yes" : "no"} onSelectionChange={key => change(index, { disclosed_in_proposal: key === "unknown" ? null : key === "yes" })}>
        <SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectGroup><SelectItem id="unknown">I do not know</SelectItem><SelectItem id="yes">I disclosed this</SelectItem><SelectItem id="no">Not disclosed</SelectItem></SelectGroup></SelectContent>
      </Select></Field>
      <Button type="button" variant="neutral-light" appearance="ghost" size="sm" onClick={() => onChange({ ...value, items: value.items.filter((_, position) => position !== index) })}><ButtonLabel>Remove condition {index + 1}</ButtonLabel></Button>
    </FieldGroup>)}
    <Button type="button" variant="neutral-light" appearance="outline" size="sm" disabled={value.items.length >= 30} onClick={() => onChange({ ...value, items: [...value.items, { condition: "", diagnosed_on: null, treatment: "", disclosed_in_proposal: null }] })}><ButtonLabel>Add a condition for this member</ButtonLabel></Button>
    <Field><FieldLabel htmlFor={`${id}-complete`}><input id={`${id}-complete`} type="checkbox" checked={value.complete} onChange={event => onChange({ ...value, complete: event.target.checked })} /> I have checked this member’s condition list, including no declared conditions if the list is empty</FieldLabel></Field>
  </fieldset>;
}
