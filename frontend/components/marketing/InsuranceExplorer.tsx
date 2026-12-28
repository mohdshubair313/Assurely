"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { calculateScenario, comparisonScenario, exampleComparison, exampleScenario, validComparison, validSavedExample, validScenario, type Comparison, type SavedExample, type Scenario } from "@/lib/exploration";
import { decodeHistoryBackup, encodeHistoryBackup, historyBackupLimit, historyEntryLimit, mergeHistory } from "@/lib/exploration-history";
import { ApiError, updateConsent } from "@/lib/api-client";
import {
  deleteAccountScenario,
  deleteAllAccountScenarios,
  fetchAccountScenarioHistory,
  upsertAccountScenario,
  type AccountScenarioEntry,
} from "@/lib/scenario-history-api";
import styles from "./InsuranceExplorer.module.css";

const storageKey = "assurely:fictional-scenarios:v1";
const fields = [
  ["bill", "Hospital bill (₹)"], ["nonPayable", "Non-payable amount (₹)"],
  ["deductible", "Deductible (₹)"], ["copay", "Co-payment (%)"],
  ["remaining", "Remaining cover (₹)"], ["premium", "Annual premium (₹)"],
] as const;
const comparisonFields = [
  ["premium", "Example B annual premium (₹)"], ["nonPayable", "Example B non-payable amount (₹)"],
  ["deductible", "Example B deductible (₹)"], ["copay", "Example B co-payment (%)"],
  ["remaining", "Example B remaining cover (₹)"],
] as const;
const billPresets = [
  ["Low ₹1L", 100000],
  ["Moderate ₹5L", 500000],
  ["Major ₹10L", 1000000],
] as const;
const checklists = {
  Buying: ["Confirm the insurer, product, variant and wording version.", "Check waiting periods, exclusions, room limits and cost sharing.", "Ask for the Customer Information Sheet (CIS), premium quote and claim documentation guide.", "Verify hospital access with the insurer for your intended location.", "Consider annual premium and possible claim-time cash needs.", "Check disclosure, free-look, renewal, portability and grievance instructions with the insurer."],
  Claim: ["Collect the policy schedule and relevant wording.", "Keep itemised bills, receipts and discharge documents.", "Check the insurer's cashless or reimbursement instructions.", "Ask which forms, authorisations and submission deadlines apply to your case.", "Compare any deduction statement with the cited policy clauses.", "Contact the insurer for clarification and keep the response."],
};
const money = (paise: number) => new Intl.NumberFormat("en-IN", {
  style: "currency", currency: "INR", minimumFractionDigits: 0, maximumFractionDigits: 2,
}).format(paise / 100);
const shortMoney = (rupees: number) => {
  if (rupees === 0) return "₹0";
  if (rupees >= 100000 && rupees % 100000 === 0) return `₹${rupees / 100000}L`;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(rupees);
};

export default function InsuranceExplorer() {
  const [scenario, setScenario] = useState<Scenario>({ ...exampleScenario });
  const [comparison, setComparison] = useState<Comparison>({ ...exampleComparison });
  const [saved, setSaved] = useState<SavedExample[]>([]);
  const [label, setLabel] = useState("");
  const [saveConsent, setSaveConsent] = useState(false);
  const [message, setMessage] = useState("");
  const [importPreview, setImportPreview] = useState<SavedExample[] | null>(null);
  const importRequest = useRef(0);
  const [accountEntries, setAccountEntries] = useState<AccountScenarioEntry[]>([]);
  const [accountRevision, setAccountRevision] = useState<number | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountStatus, setAccountStatus] = useState("");
  const [checklist, setChecklist] = useState<keyof typeof checklists>("Buying");
  const [checked, setChecked] = useState<string[]>([]);
  let result: ReturnType<typeof calculateScenario> | null = null;
  try { result = calculateScenario(scenario); } catch { /* Show the input guidance below. */ }
  const alternativeValid = validComparison(comparison);

  function readSaved() {
    try {
      const data: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      const entries: SavedExample[] = Array.isArray(data) ? data.flatMap((item: unknown, index: number) => {
        if (validSavedExample(item)) return [item];
        // Earlier entries contained only Example A. Keep them readable.
        if (validScenario(item)) return [{ label: `Scenario ${index + 1}`, scenario: item, comparison: null }];
        if (item && typeof item === "object" && "scenario" in item && validScenario(item.scenario)) {
          const oldLabel = "label" in item && typeof item.label === "string" ? item.label.slice(0, 40) : "";
          return [{ label: oldLabel || `Scenario ${index + 1}`, scenario: item.scenario, comparison: null }];
        }
        return [];
      }).slice(0, 10) : [];
      setSaved(entries);
      return entries;
    } catch {
      setMessage("Saved scenarios could not be read on this device.");
      return null;
    }
  }
  function saveEntries(entries: SavedExample[], success: string) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(entries));
      setSaved(entries);
      setMessage(success);
      return true;
    } catch { setMessage("Device storage is unavailable."); return false; }
  }
  function saveCurrent() {
    if (!result || !alternativeValid || !saveConsent) return;
    const entries = readSaved();
    if (!entries) return;
    if (entries.length >= historyEntryLimit) { setMessage("Remove a saved scenario before adding another."); return; }
    saveEntries([...entries, { label: label.trim().slice(0, 40) || `Scenario ${entries.length + 1}`, scenario: { ...scenario }, comparison: { ...comparison } }], "Fictional scenarios saved on this device.");
  }
  function removeEntry(index: number) {
    const entries = readSaved();
    if (!entries || !entries[index] || JSON.stringify(entries[index]) !== JSON.stringify(saved[index])) {
      setMessage("History changed. Load it again before removing an entry.");
      return;
    }
    saveEntries(entries.filter((_, position) => position !== index), "Scenario removed from this device.");
  }
  function clearSaved() {
    try {
      localStorage.removeItem(storageKey);
      setSaved([]);
      setSaveConsent(false);
      setMessage("Saved scenarios removed from this device.");
    } catch { setMessage("Device storage is unavailable."); }
  }

  function exportHistory() {
    const entries = readSaved();
    if (!entries?.length) { setMessage("There are no readable scenarios to export."); return; }
    try {
      const blob = new Blob([encodeHistoryBackup(entries)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "assurely-fictional-scenarios.json";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMessage("Backup prepared. Keep it private and import it on your other device.");
    } catch {
      setMessage("The backup could not be prepared.");
    }
  }

  async function previewImport(file: File | undefined) {
    const request = ++importRequest.current;
    setImportPreview(null);
    if (!file) return;
    try {
      if (file.size > historyBackupLimit) throw new Error("This backup exceeds the 64 KB limit.");
      const entries = decodeHistoryBackup(await file.text());
      if (request !== importRequest.current) return;
      if (!entries.length) throw new Error("This backup has no scenarios.");
      setImportPreview(entries);
      setMessage("Review the backup before importing it to this browser.");
    } catch (error) {
      if (request === importRequest.current) {
        setMessage(error instanceof Error ? error.message : "The backup could not be read.");
      }
    }
  }

  function importHistory() {
    if (!importPreview || !saveConsent) return;
    const entries = readSaved();
    if (!entries) return;
    try {
      const merged = mergeHistory(entries, importPreview);
      if (saveEntries(merged, "Backup merged with this browser's scenarios. Duplicate entries were skipped.")) {
        setImportPreview(null);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "The backup could not be imported.");
    }
  }

  async function loadAccountHistory() {
    setAccountBusy(true);
    setAccountStatus("Loading account scenarios…");
    try {
      const state = await fetchAccountScenarioHistory();
      setAccountEntries(state.entries);
      setAccountRevision(state.revision);
      setAccountStatus(
        state.entries.length === 0
          ? `Account sync ready (revision ${state.revision}). No scenarios saved yet.`
          : `Loaded ${state.entries.length} account ${state.entries.length === 1 ? "scenario" : "scenarios"} (revision ${state.revision}, kept up to ${state.retention_days} days).`
      );
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setAccountStatus("Sign in to use optional account scenario sync.");
      } else if (error instanceof ApiError && error.status === 403) {
        setAccountStatus("Allow optional account scenario sync below before loading or saving.");
      } else {
        setAccountStatus(error instanceof Error ? error.message : "Account scenarios could not be loaded.");
      }
    } finally {
      setAccountBusy(false);
    }
  }

  async function grantAccountSyncConsent() {
    setAccountBusy(true);
    setAccountStatus("Saving account sync consent…");
    try {
      await updateConsent("save_scenario_history", "grant");
      const state = await fetchAccountScenarioHistory();
      setAccountEntries(state.entries);
      setAccountRevision(state.revision);
      setAccountStatus(`Account sync enabled (revision ${state.revision}). Browser history is never uploaded automatically.`);
    } catch (error) {
      setAccountStatus(error instanceof ApiError ? error.message : "Account sync consent could not be saved.");
    } finally {
      setAccountBusy(false);
    }
  }

  async function withdrawAccountSyncConsent() {
    setAccountBusy(true);
    setAccountStatus("Withdrawing consent and clearing account copy…");
    try {
      await updateConsent("save_scenario_history", "revoke");
      setAccountEntries([]);
      setAccountRevision(null);
      setAccountStatus("Account sync consent withdrawn and saved account scenarios removed.");
    } catch (error) {
      setAccountStatus(error instanceof ApiError ? error.message : "Could not withdraw account sync consent.");
    } finally {
      setAccountBusy(false);
    }
  }

  async function saveCurrentToAccount() {
    if (!result || !alternativeValid || accountRevision === null) return;
    setAccountBusy(true);
    setAccountStatus("Saving fictional scenario to your account…");
    try {
      const value: SavedExample = {
        label: label.trim().slice(0, 40) || `Scenario ${accountEntries.length + 1}`,
        scenario: { ...scenario },
        comparison: { ...comparison },
      };
      const outcome = await upsertAccountScenario({
        requestKey: crypto.randomUUID(),
        expectedRevision: accountRevision,
        entryId: crypto.randomUUID(),
        value,
      });
      if (outcome.entries) {
        setAccountEntries(outcome.entries);
        setAccountRevision(outcome.revision);
      } else {
        const fresh = await fetchAccountScenarioHistory();
        setAccountEntries(fresh.entries);
        setAccountRevision(fresh.revision);
      }
      setAccountStatus(`Saved to account (revision ${outcome.revision}, retained up to ${outcome.retention_days} days).`);
    } catch (error) {
      setAccountStatus(error instanceof ApiError ? error.message : "Could not save scenario to your account.");
    } finally {
      setAccountBusy(false);
    }
  }

  async function removeAccountEntry(entryId: string) {
    if (accountRevision === null) return;
    setAccountBusy(true);
    setAccountStatus("Removing scenario from your account…");
    try {
      const outcome = await deleteAccountScenario({
        requestKey: crypto.randomUUID(),
        expectedRevision: accountRevision,
        entryId,
      });
      if (outcome.entries) {
        setAccountEntries(outcome.entries);
        setAccountRevision(outcome.revision);
      } else {
        const fresh = await fetchAccountScenarioHistory();
        setAccountEntries(fresh.entries);
        setAccountRevision(fresh.revision);
      }
      setAccountStatus(`Scenario removed from account (revision ${outcome.revision}).`);
    } catch (error) {
      setAccountStatus(error instanceof ApiError ? error.message : "Could not remove account scenario.");
    } finally {
      setAccountBusy(false);
    }
  }

  async function clearAccountHistory() {
    setAccountBusy(true);
    setAccountStatus("Deleting all saved account scenarios…");
    try {
      const outcome = await deleteAllAccountScenarios();
      setAccountEntries([]);
      setAccountRevision(outcome.revision);
      setAccountStatus(`Deleted ${outcome.deleted} saved account ${outcome.deleted === 1 ? "scenario" : "scenarios"} (revision ${outcome.revision}).`);
    } catch (error) {
      setAccountStatus(error instanceof ApiError ? error.message : "Could not delete account scenarios.");
    } finally {
      setAccountBusy(false);
    }
  }

  // Derive deterministic cascading waterfall coordinates strictly from calculateScenario().
  const waterfallSteps = (() => {
    if (!result || scenario.bill <= 0) return null;
    const scaleMax = scenario.bill * 100;
    const pct = (paise: number) => Math.max(0, Math.min(100, (paise / scaleMax) * 100));
    const afterNonPayablePaise = result.eligible * 100;
    const dedPaise = result.deductible * 100;
    const afterDeductiblePaise = Math.max(0, afterNonPayablePaise - dedPaise);
    const afterCopayPaise = Math.max(0, afterDeductiblePaise - result.copayPaise);
    const capExcessPaise = Math.max(0, afterCopayPaise - result.insurerPaise);
    return {
      scaleMaxRupees: scenario.bill,
      pct,
      afterNonPayablePaise,
      dedPaise,
      afterDeductiblePaise,
      afterCopayPaise,
      capExcessPaise,
    };
  })();

  const matrixRows = ([
    ["No claim", 0],
    ["Low bill · ₹1,00,000", 100000],
    ["Bill · ₹5,00,000", 500000],
    ["Bill · ₹10,00,000", 1000000],
    ["Entered bill", scenario.bill],
  ] as const).map(([name, bill]) => {
    let a: ReturnType<typeof calculateScenario> | null = null;
    let b: ReturnType<typeof calculateScenario> | null = null;
    if (bill === 0) {
      a = { eligible: 0, deductible: 0, copayPaise: 0, insurerPaise: 0, userPaise: 0, annualScenarioPaise: scenario.premium * 100 };
      if (alternativeValid) {
        b = { eligible: 0, deductible: 0, copayPaise: 0, insurerPaise: 0, userPaise: 0, annualScenarioPaise: Number(comparison.premium) * 100 };
      }
    } else {
      try { a = calculateScenario({ ...scenario, bill }); } catch { /* Inputs exceed this bill. */ }
      try { if (alternativeValid) b = calculateScenario(comparisonScenario(comparison, bill)); } catch { /* Inputs exceed this bill. */ }
    }
    return { name, bill, a, b };
  });
  const maxMatrixPaise = Math.max(
    100,
    ...matrixRows.map((row) => Math.max(row.a?.annualScenarioPaise ?? 0, row.b?.annualScenarioPaise ?? 0))
  );

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <Link href="/guides" className={styles.backLink}>← Clause guides</Link>
          <p className={styles.eyebrow}>Quantitative playground · India · Illustrative model</p>
          <h1>Explore claim-time costs</h1>
          <p className={styles.headerDesc}>
            Try a fictional bill and see how each assumption changes the insurer share and your out-of-pocket cost. No policy or personal details are needed.
          </p>
        </div>
        <span className={styles.disclaimerPill}>User input · Illustrative only</span>
      </header>

      <div className={styles.dashboardGrid}>
        {/* Left Sticky Input Ledger */}
        <section className={`${styles.panel} ${styles.stickyRail}`} aria-labelledby="scenario-heading">
          <div className={styles.panelHead}>
            <div>
              <h2 id="scenario-heading">Fictional scenario · Example A</h2>
              <p className={styles.panelLead}>Whole rupees · INR (₹)</p>
            </div>
            <span className={styles.tag}>User input</span>
          </div>

          <div className={styles.presetRow} aria-label="Bill presets">
            {billPresets.map(([presetLabel, amount]) => (
              <button
                key={presetLabel}
                type="button"
                className={`${styles.presetBtn} ${scenario.bill === amount ? styles.presetBtnActive : ""}`}
                onClick={() => setScenario({ ...scenario, bill: amount })}
              >
                {presetLabel}
              </button>
            ))}
          </div>

          <div className={styles.grid}>
            {fields.map(([key, fieldLabel]) => (
              <label key={key}>
                {fieldLabel}
                <input
                  type="number"
                  min="0"
                  max={key === "copay" ? 100 : 100000000}
                  step={key === "copay" ? "0.01" : "1"}
                  value={Number.isNaN(scenario[key]) ? "" : scenario[key]}
                  onChange={(event) => setScenario({ ...scenario, [key]: event.target.valueAsNumber })}
                />
              </label>
            ))}
          </div>

          {result ? (
            <div className={styles.result} aria-live="polite">
              <h3>Illustrative breakdown</h3>
              <dl>
                <div><dt>Eligible bill before deductible</dt><dd>{money(result.eligible * 100)}</dd></div>
                <div><dt>Deductible applied</dt><dd>{money(result.deductible * 100)}</dd></div>
                <div><dt>Co-payment applied</dt><dd>{money(result.copayPaise)}</dd></div>
                <div><dt>Insurer share</dt><dd>{money(result.insurerPaise)}</dd></div>
                <div><dt>Your share</dt><dd>{money(result.userPaise)}</dd></div>
              </dl>
              <p className={styles.footnote}>Illustrative estimate. Actual admissibility and settlement depend on the policy and insurer.</p>
            </div>
          ) : (
            <p role="alert" className={styles.errorText}>Enter valid amounts. Non-payables cannot exceed the bill.</p>
          )}

          <button type="button" onClick={() => setScenario({ ...exampleScenario })}>Reset example</button>
        </section>

        {/* Right Analytical Stage */}
        <div className={styles.stageStack}>
          {/* Live Cascading Step-Down Claim-Payable Waterfall */}
          <section className={styles.panel} aria-labelledby="waterfall-heading">
            <div className={styles.panelHead}>
              <div>
                <h2 id="waterfall-heading">Claim-payable waterfall</h2>
                <p className={styles.panelLead}>
                  {result
                    ? `On a ${money(scenario.bill * 100)} bill, deductions reduce the insurer share to ${money(result.insurerPaise)} (your share ${money(result.userPaise)}).`
                    : "Enter valid Example A amounts to view the cascading cost breakdown."}
                </p>
              </div>
              <span className={`${styles.tag} ${styles.tagTeal}`}>Deterministic math</span>
            </div>

            {result && waterfallSteps ? (
              <div className={styles.waterfallWrap}>
                <div className={styles.axisRow} aria-hidden="true">
                  <span>Step</span>
                  <div className={styles.axisTicks}>
                    <span>₹0</span>
                    <span>{shortMoney(Math.round(waterfallSteps.scaleMaxRupees * 0.25))}</span>
                    <span>{shortMoney(Math.round(waterfallSteps.scaleMaxRupees * 0.5))}</span>
                    <span>{shortMoney(Math.round(waterfallSteps.scaleMaxRupees * 0.75))}</span>
                    <span>{shortMoney(waterfallSteps.scaleMaxRupees)}</span>
                  </div>
                  <span style={{ textAlign: "right" }}>Amount</span>
                </div>

                <div className={styles.wfRow}>
                  <span className={styles.wfLabel}>Hospital bill</span>
                  <div className={styles.wfTrack}>
                    <div className={`${styles.wfBar} ${styles.wfBill}`} style={{ left: "0%", width: "100%" }} />
                  </div>
                  <span className={styles.wfAmount}>{money(scenario.bill * 100)}</span>
                </div>

                <div className={styles.wfRow}>
                  <span className={styles.wfLabel}>− Non-payables</span>
                  <div className={styles.wfTrack}>
                    {scenario.nonPayable > 0 ? (
                      <div
                        className={`${styles.wfBar} ${styles.wfDeduction}`}
                        style={{ left: `${waterfallSteps.pct(waterfallSteps.afterNonPayablePaise)}%`, width: `${waterfallSteps.pct(scenario.nonPayable * 100)}%` }}
                      />
                    ) : (
                      <><div className={styles.wfZeroTick} style={{ left: "100%" }} /><span className={styles.wfZeroText} style={{ left: "6px" }}>₹0 · None entered</span></>
                    )}
                  </div>
                  <span className={`${styles.wfAmount} ${scenario.nonPayable > 0 ? styles.wfAmountDeduct : ""}`}>
                    {scenario.nonPayable > 0 ? `−${money(scenario.nonPayable * 100)}` : "₹0"}
                  </span>
                </div>

                <div className={styles.wfRow}>
                  <span className={styles.wfLabel}>− Deductible</span>
                  <div className={styles.wfTrack}>
                    {waterfallSteps.dedPaise > 0 ? (
                      <div
                        className={`${styles.wfBar} ${styles.wfDeduction}`}
                        style={{ left: `${waterfallSteps.pct(waterfallSteps.afterDeductiblePaise)}%`, width: `${waterfallSteps.pct(waterfallSteps.dedPaise)}%` }}
                      />
                    ) : (
                      <>
                        <div className={styles.wfZeroTick} style={{ left: `${waterfallSteps.pct(waterfallSteps.afterNonPayablePaise)}%` }} />
                        <span className={styles.wfZeroText} style={{ left: "8px" }}>₹0 · No deductible</span>
                      </>
                    )}
                  </div>
                  <span className={`${styles.wfAmount} ${waterfallSteps.dedPaise > 0 ? styles.wfAmountDeduct : ""}`}>
                    {waterfallSteps.dedPaise > 0 ? `−${money(waterfallSteps.dedPaise)}` : "₹0"}
                  </span>
                </div>

                <div className={styles.wfRow}>
                  <span className={styles.wfLabel}>− Co-pay ({scenario.copay}%)</span>
                  <div className={styles.wfTrack}>
                    {result.copayPaise > 0 ? (
                      <div
                        className={`${styles.wfBar} ${styles.wfCopay}`}
                        style={{ left: `${waterfallSteps.pct(waterfallSteps.afterCopayPaise)}%`, width: `${waterfallSteps.pct(result.copayPaise)}%` }}
                      />
                    ) : (
                      <span className={styles.wfZeroText} style={{ left: "8px" }}>₹0 · No co-pay</span>
                    )}
                  </div>
                  <span className={`${styles.wfAmount} ${result.copayPaise > 0 ? styles.wfAmountUser : ""}`}>
                    {result.copayPaise > 0 ? `−${money(result.copayPaise)}` : "₹0"}
                  </span>
                </div>

                {waterfallSteps.capExcessPaise > 0 && (
                  <div className={styles.wfRow}>
                    <span className={styles.wfLabel}>− Above cover cap</span>
                    <div className={styles.wfTrack}>
                      <div
                        className={`${styles.wfBar} ${styles.wfDeduction}`}
                        style={{ left: `${waterfallSteps.pct(result.insurerPaise)}%`, width: `${waterfallSteps.pct(waterfallSteps.capExcessPaise)}%` }}
                      />
                    </div>
                    <span className={`${styles.wfAmount} ${styles.wfAmountDeduct}`}>
                      −{money(waterfallSteps.capExcessPaise)}
                    </span>
                  </div>
                )}

                <div className={styles.wfDivider} aria-hidden="true" />

                <div className={styles.wfRow}>
                  <span className={`${styles.wfLabel} ${styles.wfLabelStrong}`}>= Insurer share</span>
                  <div className={styles.wfTrack}>
                    <div className={`${styles.wfBar} ${styles.wfInsurer}`} style={{ left: "0%", width: `${waterfallSteps.pct(result.insurerPaise)}%` }} />
                  </div>
                  <span className={`${styles.wfAmount} ${styles.wfAmountInsurer}`}>= {money(result.insurerPaise)}</span>
                </div>

                <div className={styles.wfRow}>
                  <span className={`${styles.wfLabel} ${styles.wfLabelStrong}`}>= Your share</span>
                  <div className={styles.wfTrack}>
                    <div className={`${styles.wfBar} ${styles.wfUser}`} style={{ left: "0%", width: `${waterfallSteps.pct(result.userPaise)}%` }} />
                  </div>
                  <span className={`${styles.wfAmount} ${styles.wfAmountUser}`}>= {money(result.userPaise)}</span>
                </div>
              </div>
            ) : (
              <p className={styles.footnote}>Enter a hospital bill greater than ₹0 to render the waterfall.</p>
            )}

            <p className={styles.footnote}>
              Calculation order shown as explicit assumption: non-payables → deductible → co-payment → remaining cover cap. Actual policy rules may differ. Units: INR (₹).
            </p>
          </section>

          {/* Premium & Annual Exposure Scenario Matrix */}
          <section className={styles.panel} aria-labelledby="compare-heading">
            <div className={styles.panelHead}>
              <div>
                <h2 id="compare-heading">Premium and scenario comparison</h2>
                <p className={styles.panelLead}>
                  Compare annual premiums separately from hypothetical claims. Each row assumes one claim at the stated bill, except the no-claim row. Each example uses its own fixed non-payable amount, deductible, co-payment and remaining cover.
                </p>
              </div>
              <span className={styles.tag}>Illustrative example</span>
            </div>

            <div className={styles.gridCompare}>
              {comparisonFields.map(([key, name]) => (
                <label key={key}>
                  {name}
                  <input
                    type="number"
                    min="0"
                    max={key === "copay" ? 100 : 100000000}
                    step={key === "copay" ? "0.01" : "1"}
                    value={comparison[key]}
                    onChange={(event) => setComparison({ ...comparison, [key]: event.target.value })}
                  />
                </label>
              ))}
            </div>

            {result && alternativeValid && (
              <>
                <div className={styles.matrixBars} aria-label="Example A annual exposure chart">
                  {matrixRows.filter((row) => row.name !== "Entered bill" && row.a).map((row) => {
                    const premW = Math.min(100, ((scenario.premium * 100) / maxMatrixPaise) * 100);
                    const userW = Math.min(100 - premW, ((row.a!.userPaise) / maxMatrixPaise) * 100);
                    return (
                      <div key={row.name} className={styles.wfRow}>
                        <span className={styles.wfLabel}>{row.name}</span>
                        <div className={styles.wfTrack}>
                          <div className={`${styles.wfBar} ${styles.wfBill}`} style={{ left: "0%", width: `${premW}%`, borderRadius: userW > 0 ? "3px 0 0 3px" : "3px" }} />
                          {userW > 0 && (
                            <div className={`${styles.wfBar} ${styles.wfDeduction}`} style={{ left: `${premW}%`, width: `${userW}%`, borderRadius: "0 3px 3px 0" }} />
                          )}
                        </div>
                        <span className={styles.wfAmount}>{money(row.a!.annualScenarioPaise)}</span>
                      </div>
                    );
                  })}
                  <div className={styles.matrixLegend}>
                    <span className={styles.legendItem}><span className={styles.legendSwatch} style={{ background: "var(--exp-bar-navy)" }} /> Annual premium (Example A)</span>
                    <span className={styles.legendItem}><span className={styles.legendSwatch} style={{ background: "#9E4738" }} /> Personal claim share (Example A)</span>
                  </div>
                </div>

                <div className={styles.tableWrap}>
                  <table>
                    <caption>Fictional annual scenarios · premium plus personal claim share</caption>
                    <thead>
                      <tr>
                        <th>Scenario</th>
                        <th>Example A</th>
                        <th>Example B</th>
                        <th>Diff (B − A)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {matrixRows.map(({ name, a, b }) => {
                        const diffPaise = a && b ? b.annualScenarioPaise - a.annualScenarioPaise : null;
                        return (
                          <tr key={name}>
                            <th scope="row">{name}</th>
                            <td>
                              {a ? <>{money(a.annualScenarioPaise)}{name !== "No claim" && <small>({money(a.userPaise)} share)</small>}</> : "Not modeled"}
                            </td>
                            <td>
                              {b ? <>{money(b.annualScenarioPaise)}{name !== "No claim" && <small>({money(b.userPaise)} share)</small>}</> : "Not modeled"}
                            </td>
                            <td className={diffPaise === null ? "" : diffPaise > 0 ? styles.diffPos : diffPaise < 0 ? styles.diffNeg : ""}>
                              {diffPaise === null ? "—" : `${diffPaise > 0 ? "+" : diffPaise < 0 ? "−" : ""}${money(Math.abs(diffPaise))}`}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className={styles.footnote}>Not modeled means the fixed non-payable amount exceeds that bill. The entered bill comes from Example A.</p>
              </>
            )}
            {!alternativeValid && <p role="alert" className={styles.errorText}>Enter valid whole rupee amounts and a co-payment from 0 to 100% for Example B.</p>}
          </section>
        </div>
      </div>

      {/* History & Sync Split */}
      <div className={styles.twoCol}>
        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <div>
              <h2>Scenario history</h2>
              <p className={styles.panelLead}>
                Save both examples and their inputs on this browser only. Avoid entering personal information. Saving is optional and does not sync across devices.
              </p>
            </div>
            <span className={styles.tag}>Browser-local</span>
          </div>

          <div className={styles.grid}>
            <label>
              Optional fictional label
              <input type="text" maxLength={40} value={label} onChange={(event) => setLabel(event.target.value)} />
            </label>
          </div>
          <label className={styles.check}>
            <input type="checkbox" checked={saveConsent} onChange={(event) => setSaveConsent(event.target.checked)} />
            Allow saving fictional scenarios on this device
          </label>
          <div className={styles.actions}>
            <button type="button" className={styles.primaryBtn} disabled={!result || !alternativeValid || !saveConsent} onClick={saveCurrent}>
              Save fictional scenario
            </button>
            <button type="button" onClick={() => { if (readSaved()) setMessage("Device history loaded."); }}>Load history</button>
            <button type="button" onClick={exportHistory}>Export backup</button>
            <button type="button" onClick={clearSaved}>Delete device history</button>
          </div>

          <p className={styles.panelLead}>
            Move fictional scenarios between devices with a backup file. Avoid personal information. Importing requires the saving permission above.
          </p>
          <label className={styles.check}>
            Choose a scenario backup
            <input
              type="file"
              accept=".json,application/json"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                void previewImport(file);
              }}
            />
          </label>
          {importPreview && (
            <div>
              <p className={styles.panelLead}>Ready to import {importPreview.length} fictional {importPreview.length === 1 ? "scenario" : "scenarios"}.</p>
              <ul className={styles.savedList}>
                {importPreview.map((entry, index) => <li key={index} className={styles.savedItem}>{entry.label}</li>)}
              </ul>
              <div className={styles.actions}>
                <button type="button" className={styles.primaryBtn} disabled={!saveConsent} onClick={importHistory}>Import scenarios</button>
                <button type="button" onClick={() => { ++importRequest.current; setImportPreview(null); setMessage("Import cancelled."); }}>Cancel import</button>
              </div>
            </div>
          )}
          <p role="status" className={styles.statusLine}>{message}</p>
          {saved.length > 0 && (
            <ul className={styles.savedList}>
              {saved.map((item, index) => (
                <li key={index} className={styles.savedItem}>
                  <span>
                    <strong>{item.label}</strong> · Bill {money(item.scenario.bill * 100)} · Premium A {money(item.scenario.premium * 100)} · Claim share A {money(calculateScenario(item.scenario).userPaise)}
                    {item.comparison ? ` · Premium B ${money(Number(item.comparison.premium) * 100)}` : " · Example B was not saved"}
                  </span>
                  <span className={styles.actions} style={{ margin: 0 }}>
                    <button type="button" onClick={() => { setScenario({ ...item.scenario }); if (item.comparison) setComparison({ ...item.comparison }); setLabel(item.label); setMessage(item.comparison ? "Scenario restored." : "Example A restored. Example B was not saved."); }}>Restore</button>
                    <button type="button" onClick={() => removeEntry(index)}>Remove</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.panel} aria-labelledby="account-sync-heading">
          <div className={styles.panelHead}>
            <div>
              <h2 id="account-sync-heading">Optional account sync</h2>
              <p className={styles.panelLead}>
                Keep up to 10 fictional examples in your signed-in account for up to 90 days after last update. Browser-local history is never uploaded automatically. Do not enter policy documents, medical details or personal identifiers.
              </p>
            </div>
            <span className={`${styles.tag} ${styles.tagTeal}`}>Explicit consent</span>
          </div>

          <div className={styles.actions}>
            <button type="button" disabled={accountBusy} onClick={() => void loadAccountHistory()}>Load account history</button>
            <button type="button" className={styles.primaryBtn} disabled={accountBusy} onClick={() => void grantAccountSyncConsent()}>Allow account sync</button>
            <button type="button" disabled={accountBusy || !result || !alternativeValid || accountRevision === null} onClick={() => void saveCurrentToAccount()}>Save current to account</button>
            <button type="button" disabled={accountBusy} onClick={() => void clearAccountHistory()}>Delete all account scenarios</button>
            <button type="button" disabled={accountBusy} onClick={() => void withdrawAccountSyncConsent()}>Withdraw consent &amp; delete</button>
          </div>
          {accountStatus && <p role="status" className={styles.statusLine}>{accountStatus}</p>}
          {accountEntries.length > 0 && (
            <ul className={styles.savedList}>
              {accountEntries.map((item) => (
                <li key={item.id} className={styles.savedItem}>
                  <span>
                    <strong>{item.value.label}</strong> · Bill {money(item.value.scenario.bill * 100)} · Premium A {money(item.value.scenario.premium * 100)}
                  </span>
                  <span className={styles.actions} style={{ margin: 0 }}>
                    <button type="button" disabled={accountBusy} onClick={() => { setScenario({ ...item.value.scenario }); if (item.value.comparison) setComparison({ ...item.value.comparison }); setLabel(item.value.label); setAccountStatus("Account scenario restored into editor."); }}>Restore</button>
                    <button type="button" disabled={accountBusy} onClick={() => void removeAccountEntry(item.id)}>Delete from account</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Reference Checklists & Source Desk Split */}
      <div className={styles.twoCol}>
        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <h2>Checklists</h2>
            <span className={styles.tag}>Self-check</span>
          </div>
          <div className={styles.actions}>
            {(Object.keys(checklists) as (keyof typeof checklists)[]).map((name) => (
              <button key={name} type="button" aria-pressed={checklist === name} onClick={() => setChecklist(name)}>
                {name}
              </button>
            ))}
          </div>
          {checklists[checklist].map((item) => (
            <label className={styles.check} key={item}>
              <input
                type="checkbox"
                checked={checked.includes(item)}
                onChange={(event) =>
                  setChecked(event.target.checked ? [...checked, item] : checked.filter((value) => value !== item))
                }
              />
              {item}
            </label>
          ))}
          <p className={styles.footnote}>
            For grievance information, consult{" "}
            <a href="https://bimabharosa.irdai.gov.in/Home/AboutUs" target="_blank" rel="noreferrer">
              IRDAI Bima Bharosa
            </a>.
          </p>
        </section>

        <section className={styles.panel}>
          <div className={styles.panelHead}>
            <h2>Source and update desk</h2>
            <span className={styles.tag}>Unverified live</span>
          </div>
          <p className={styles.panelLead}>
            Check the regulator&apos;s publications for amendments and effective dates. Current applicability has not been verified for this example.
          </p>
          <div className={styles.sourceLinks}>
            <a href="https://irdai.gov.in/circulars" target="_blank" rel="noreferrer">IRDAI circulars and notices</a>
            <a href="https://irdai.gov.in/health-dept" target="_blank" rel="noreferrer">IRDAI health department</a>
          </div>
          <p className={styles.panelLead}>
            The fictional assumptions above do not change automatically when a publication changes. Hospital access and quotes need current insurer confirmation. This explorer has no live insurer connection.
          </p>
          <h3 style={{ marginTop: "14px" }}>Before relying on a hospital or price</h3>
          <ol className={styles.sourceSteps}>
            <li>Identify the exact insurer, product and hospital branch.</li>
            <li>Ask the insurer to confirm current cashless access and any restrictions.</li>
            <li>Request a dated quote for your circumstances and enter it in the comparison if appropriate.</li>
          </ol>
          <Link href="/workspace">Open private workspace →</Link>
        </section>
      </div>
    </div>
  );
}
