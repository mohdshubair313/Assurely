// Educational scenarios only. All amounts are whole rupees supplied for the example.
export const scenarioVersion = 1;
export type Scenario = {
  version: number;
  bill: number;
  nonPayable: number;
  deductible: number;
  copay: number;
  remaining: number;
  premium: number;
};

export const exampleScenario: Scenario = {
  version: scenarioVersion, bill: 500000, nonPayable: 50000,
  deductible: 25000, copay: 10, remaining: 500000, premium: 18000,
};

export function calculateScenario(value: Scenario) {
  const amounts = [value.bill, value.nonPayable, value.deductible, value.remaining, value.premium];
  if (value.version !== scenarioVersion || amounts.some(amount =>
    !Number.isSafeInteger(amount) || amount < 0 || amount > 100000000
  ) || !Number.isFinite(value.copay) || value.copay < 0 || value.copay > 100 ||
    Math.abs(Math.round(value.copay * 100) - value.copay * 100) > 0.000001 ||
    value.nonPayable > value.bill) {
    throw new Error("Use valid amounts and a co-payment from 0 to 100%. Non-payables cannot exceed the bill.");
  }
  const eligible = value.bill - value.nonPayable;
  const deductible = Math.min(eligible, value.deductible);
  const afterDeductible = eligible - deductible;
  const copayPaise = Math.round(afterDeductible * Math.round(value.copay * 100) / 100);
  const insurerPaise = Math.min(value.remaining * 100, afterDeductible * 100 - copayPaise);
  const userPaise = value.bill * 100 - insurerPaise;
  return { eligible, deductible, copayPaise, insurerPaise, userPaise,
    annualScenarioPaise: value.premium * 100 + userPaise };
}

export function validScenario(value: unknown): value is Scenario {
  if (!value || typeof value !== "object") return false;
  try {
    calculateScenario(value as Scenario);
    return true;
  } catch {
    return false;
  }
}

export type Comparison = { premium: string; nonPayable: string; deductible: string; copay: string; remaining: string };
export const exampleComparison: Comparison = { premium: "24000", nonPayable: "30000", deductible: "15000", copay: "5", remaining: "600000" };
export type SavedExample = { label: string; scenario: Scenario; comparison: Comparison | null };

export function validComparison(value: unknown): value is Comparison {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Comparison>;
  const amountsValid = [candidate.premium, candidate.nonPayable, candidate.deductible, candidate.remaining].every(amount =>
    typeof amount === "string" && amount.trim() !== "" &&
    Number.isSafeInteger(Number(amount)) && Number(amount) >= 0 && Number(amount) <= 100000000
  );
  return amountsValid && typeof candidate.copay === "string" && candidate.copay.trim() !== "" &&
    Number.isFinite(Number(candidate.copay)) && Number(candidate.copay) >= 0 && Number(candidate.copay) <= 100 &&
    Math.abs(Math.round(Number(candidate.copay) * 100) - Number(candidate.copay) * 100) <= 0.000001;
}

export function comparisonScenario(comparison: Comparison, bill: number): Scenario {
  if (!validComparison(comparison)) throw new Error("Invalid comparison inputs.");
  const scenario = { version: scenarioVersion, bill, nonPayable: Number(comparison.nonPayable),
    deductible: Number(comparison.deductible), copay: Number(comparison.copay),
    remaining: Number(comparison.remaining), premium: Number(comparison.premium) };
  calculateScenario(scenario);
  return scenario;
}

export function validSavedExample(value: unknown): value is SavedExample {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<SavedExample>;
  return typeof candidate.label === "string" && candidate.label.length > 0 && candidate.label.length <= 40 &&
    validScenario(candidate.scenario) && (candidate.comparison === null || validComparison(candidate.comparison));
}
