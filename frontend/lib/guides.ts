import type { FaqItem } from "./seo";

export interface GuideSection {
  heading: string;
  body: string;
  checklist: readonly string[];
}

export interface GuideSourceNote {
  label: string;
  detail: string;
}

export interface PolicyGuide {
  slug: string;
  title: string;
  shortTitle: string;
  eyebrow: string;
  summary: string;
  metaDescription: string;
  readTime: string;
  publishedAt: string;
  updatedAt: string;
  keywords: readonly string[];
  keyTakeaway: string;
  sections: readonly GuideSection[];
  sourceNotes: readonly GuideSourceNote[];
  faqs: readonly FaqItem[];
}

export const POLICY_GUIDES: readonly PolicyGuide[] = [
  {
    slug: "room-rent-deduction",
    title: "Room rent limits and proportionate deduction explained",
    shortTitle: "Room rent & deductions",
    eyebrow: "CLAUSE GUIDE · 01",
    summary:
      "How hospital room-category caps affect not only daily room charges, but also linked medical expenses when policy wording applies proportionate deduction.",
    metaDescription:
      "Learn how health insurance room rent limits and proportionate deduction clauses work in India, what to check in your policy wording, and questions to ask before admission.",
    readTime: "4 min read",
    publishedAt: "2026-12-20",
    updatedAt: "2026-12-20",
    keywords: [
      "room rent limit health insurance India",
      "proportionate deduction clause",
      "health insurance hospital room category",
      "policy wording room rent sub-limit",
    ],
    keyTakeaway:
      "Never read a room-rent cap in isolation — always check whether linked surgeon, specialist, operation-theatre, and diagnostic fees scale proportionately when a higher room category is selected.",
    sections: [
      {
        heading: "What a room-rent limit actually restricts",
        body: "Many health insurance policies in India specify a maximum allowed room category (such as shared room or single private room) or a daily ceiling linked to your sum insured. Choosing a room above that limit can trigger deductions beyond the difference in room tariff alone.",
        checklist: [
          "Locate the exact room-rent clause in the policy wording (not only the brochure headline).",
          "Check whether nursing charges and ICU tariffs share the same limit or have separate clauses.",
          "Confirm whether the limit applies per day, by category, or has no cap under your specific variant.",
        ],
      },
      {
        heading: "How proportionate deduction works conceptually",
        body: "Where a policy includes proportionate deduction wording, staying in a room costing more than the eligible limit can reduce reimbursement across associated medical charges in roughly the same ratio. Certain fixed-cost items such as medicines or implants are sometimes excluded from scaling — always read the exact list in your policy document.",
        checklist: [
          "Identify which billing heads are marked as associated medical expenses.",
          "Ask the insurer or hospital desk for the exact tariff difference before opting for an upgrade.",
          "Check your Customer Information Sheet (CIS) for any summary note on sub-limits, then verify against the full wording.",
        ],
      },
      {
        heading: "Questions to bring into your private workspace",
        body: "Before an elective admission or renewal comparison, bring the policy wording and schedule into Assurely's private workspace to trace room-rent and linked deduction wording side by side.",
        checklist: [
          "Does the clause mention single private AC room, twin sharing, or a percentage of sum insured?",
          "Are any specific hospital room categories excluded even without a numeric cap?",
          "If upgrading rooms voluntarily, which line items on the final bill remain protected?",
        ],
      },
    ],
    sourceNotes: [
      {
        label: "Primary verification source",
        detail: "Always verify the exact room-rent and proportionate deduction clause inside your own policy wording, schedule, and Customer Information Sheet (CIS).",
      },
      {
        label: "Verification status",
        detail: "Educational concept guide — no specific insurer plan, limit, or rupee figure is asserted here.",
      },
    ],
    faqs: [
      {
        question: "Does a room-rent limit only deduct the extra room charge?",
        answer:
          "Not always. If your policy wording contains a proportionate deduction clause, associated hospital charges such as doctor consultations or procedures may also be scaled down. Always check the exact clause inside your policy document.",
      },
      {
        question: "Are ICU charges treated the same as normal room rent?",
        answer:
          "Policies vary. Some apply separate caps to ICU accommodation, while others cover ICU charges differently from standard rooms. Read the specific room and ICU sub-section in your policy schedule and wording.",
      },
      {
        question: "Where should I verify room-rent terms before admission?",
        answer:
          "Check the Customer Information Sheet (CIS) for an overview, then confirm the operative clause in the full policy wording and verify the room tariff directly with the hospital TPA desk.",
      },
    ],
  },
  {
    slug: "waiting-periods",
    title: "Waiting periods: initial, specific ailments, and pre-existing conditions",
    shortTitle: "Waiting periods",
    eyebrow: "CLAUSE GUIDE · 02",
    summary:
      "Why active policy coverage does not automatically mean every condition is claimable from day one, and how to confirm exact waiting-period start dates.",
    metaDescription:
      "Understand initial, specific-ailment, and pre-existing disease (PED) waiting periods in Indian health insurance policies, plus how coverage start dates govern eligibility.",
    readTime: "4 min read",
    publishedAt: "2026-12-20",
    updatedAt: "2026-12-20",
    keywords: [
      "health insurance waiting period India",
      "pre-existing disease waiting period",
      "specific ailment waiting period",
      "initial waiting period health cover",
    ],
    keyTakeaway:
      "A waiting-period end date is a deterministic calculation anchored to the member's verified coverage start date and any confirmed continuity credits — never a rough guess.",
    sections: [
      {
        heading: "Initial waiting period",
        body: "Most policies apply an initial waiting period for non-accidental hospitalisations starting from the policy inception date. Check your issued wording and schedule before assuming any duration — accidental claims are often treated separately under specific wording.",
        checklist: [
          "Confirm the exact initial waiting-period wording in your issued policy schedule.",
          "Check how accidental injuries are defined and carved out.",
        ],
      },
      {
        heading: "Specific-ailment waiting period",
        body: "Named elective procedures and conditions often follow a separate list inside the policy document rather than the initial clock. Always read the named list inside your issued wording before planning a procedure.",
        checklist: [
          "Match your question against the exact named-condition list in the wording.",
          "Verify whether a sum-insured enhancement started a separate clock on the added amount.",
        ],
      },
      {
        heading: "Pre-existing disease (PED) waiting period",
        body: "Conditions diagnosed, treated, or existing prior to policy inception follow their own declared waiting period anchored to each member's verified coverage start date and any confirmed continuity credits. Never rely on a generic duration without your issued schedule and endorsements.",
        checklist: [
          "Record each member's verified first enrolment date from the policy schedule or endorsement.",
          "Disclose diagnosed conditions, past surgeries, and ongoing treatments accurately in the proposal form.",
          "Ask a qualified advisor to review unclear disclosure or exclusion wording.",
        ],
      },
    ],
    sourceNotes: [
      {
        label: "Primary verification source",
        detail: "Exact waiting-period durations, exclusions, and member inception dates come strictly from your issued policy schedule, endorsements, and wording.",
      },
      {
        label: "Verification status",
        detail: "Educational concept guide — no policy-specific waiting period or regulatory deadline is asserted without reading your document.",
      },
    ],
    faqs: [
      {
        question: "Do all family members share the same waiting-period end date?",
        answer:
          "Not necessarily. If a member joined the policy later through addition or marriage, that member's waiting-period clock usually starts from their own coverage inception date shown in the schedule or endorsement.",
      },
      {
        question: "Can Assurely calculate my exact waiting-period end date?",
        answer:
          "Inside the private workspace, deterministic calculations run only after your wording and schedule are uploaded, reviewed, and the member's verified start date is supplied.",
      },
      {
        question: "Does increasing my sum insured affect waiting periods?",
        answer:
          "Many policies apply fresh waiting periods specifically to the incremental sum insured added during an upgrade. Always check the endorsement and policy wording for enhancement terms.",
      },
    ],
  },
  {
    slug: "co-payment",
    title: "Co-payment clauses and out-of-pocket trade-offs",
    shortTitle: "Co-payment clauses",
    eyebrow: "CLAUSE GUIDE · 03",
    summary:
      "How mandatory and voluntary co-payment clauses split eligible hospital bills between you and the insurer, and where hidden triggers commonly sit.",
    metaDescription:
      "Understand co-payment clauses in Indian health insurance, including mandatory age or zone-based triggers, voluntary options, and how co-pay interacts with sub-limits.",
    readTime: "3 min read",
    publishedAt: "2026-12-20",
    updatedAt: "2026-12-20",
    keywords: [
      "co-payment health insurance India",
      "mandatory vs voluntary co-pay",
      "zonal co-payment health insurance",
      "out-of-pocket health claim share",
    ],
    keyTakeaway:
      "A lower annual premium can hide a substantial out-of-pocket share at claim time — evaluate co-payment clauses alongside city zone, entry age, and deductibles.",
    sections: [
      {
        heading: "Mandatory versus voluntary co-payment",
        body: "A voluntary co-payment is chosen intentionally in exchange for a premium trade-off. A mandatory co-payment applies automatically under conditions written into the policy — for example, based on entry age, specific ailments, or treatment received in a higher-cost city zone.",
        checklist: [
          "Check the policy schedule for both general co-payment and ailment-specific co-payment lines.",
          "Look for zone-based clauses if you hold cover priced in one city tier and may seek care in another.",
          "Verify whether co-payment applies before or after any sub-limit or deductible deduction.",
        ],
      },
      {
        heading: "Co-payment versus deductible (with assumptions)",
        body: "A co-payment is normally a percentage share of every eligible claim you pay alongside the insurer. A deductible is a fixed rupee threshold paid before the insurer begins paying eligible expenses. Illustrative example (100 normalized units, assuming no sub-limit or deductible applies first): under a hypothetical 10% co-payment wording, 90 units sit on the insurer side and 10 units stay out-of-pocket. Always verify your real percentage and calculation order in your issued wording.",
        checklist: [
          "Assumptions check: confirm whether sub-limits, room-rent scaling, or deductibles apply before co-pay.",
          "Distinguish percentage co-pay from fixed per-claim or annual aggregate deductibles.",
          "Check whether co-payment applies to both cashless and reimbursement claims in the linked wording.",
        ],
      },
    ],
    sourceNotes: [
      {
        label: "Primary verification source",
        detail: "Always check the co-payment schedule, zone definitions, and deductibles inside your issued policy wording and CIS.",
      },
      {
        label: "Verification status",
        detail: "Educational concept guide — no insurer-specific percentage or premium discount is asserted here.",
      },
    ],
    faqs: [
      {
        question: "Does a co-payment apply to cashless claims too?",
        answer:
          "Yes, when applicable under your policy wording, the co-payment share is typically collected from you at the hospital during cashless settlement or deducted during reimbursement.",
      },
      {
        question: "Can co-payment combine with room-rent deductions?",
        answer:
          "Policies specify their exact order of calculations. If both a sub-limit/proportionate deduction and a co-payment apply, your out-of-pocket share increases accordingly — verify the exact wording in your policy document.",
      },
      {
        question: "Is a policy with zero co-payment always the right fit?",
        answer:
          "Not necessarily. Choice depends on household budget, emergency savings, age, city of treatment, and total policy conditions — compare trade-offs based on need-fit rather than any single label.",
      },
    ],
  },
  {
    slug: "portability",
    title: "Health insurance portability and continuity credits",
    shortTitle: "Portability & continuity",
    eyebrow: "CLAUSE GUIDE · 04",
    summary:
      "How carrying forward waiting-period continuity works when switching health insurers at renewal, and what documentation keeps continuity intact.",
    metaDescription:
      "Learn how health insurance portability works in India, how continuity credits apply to waiting periods, what happens to riders or upgrades, and which records to keep.",
    readTime: "4 min read",
    publishedAt: "2026-12-20",
    updatedAt: "2026-12-20",
    keywords: [
      "health insurance portability India",
      "continuity credit health policy",
      "switching health insurer waiting period",
      "portability documentation checklist",
    ],
    keyTakeaway:
      "Portability carries continuity subject to underwriting approval and matching sum-insured rules — never cancel an existing policy until the new policy is issued and verified in writing.",
    sections: [
      {
        heading: "What to collect before requesting portability",
        body: "Portability requests are initiated ahead of renewal and remain subject to underwriting approval. Keep your existing cover active until acceptance is formally issued, and gather complete continuous records early.",
        checklist: [
          "Past continuous policy schedules showing renewal dates without breaks.",
          "Recent renewal notices, endorsements, and prior claim-history statements.",
          "Accurate, updated medical disclosures ready for the portability proposal form.",
        ],
      },
      {
        heading: "What must be checked on the new schedule",
        body: "Continuity credit applies strictly to what is endorsed in writing on the new policy schedule. Newly added benefits, riders, or incremental sum-insured amounts may carry fresh waiting periods.",
        checklist: [
          "Confirm an explicit continuity-credit endorsement for every covered member individually.",
          "Compare new exclusions, room-rent caps, co-payments, and network hospitals against the old policy.",
          "Never cancel the existing policy until the newly issued document and credit months are verified.",
        ],
      },
      {
        heading: "Keeping a clean audit trail",
        body: "Disputes around portability often trace back to missing older schedules or unconfirmed verbal assurances. Maintain a dated folder of every prior policy certificate and written communication.",
        checklist: [
          "Save PDF copies of prior policy schedules showing continuous renewal without breaks.",
          "Request written confirmation of credited waiting-period months from the new insurer.",
          "Use an independent advisor review if you have ongoing health conditions or active claims.",
        ],
      },
    ],
    sourceNotes: [
      {
        label: "Primary verification source",
        detail: "Always verify current portability timelines, submission windows, and continuity endorsements against your issued policy wording and current official insurer/regulatory communications.",
      },
      {
        label: "Verification status",
        detail: "Educational concept guide — verify exact notice days and underwriting terms for your renewal date.",
      },
    ],
    faqs: [
      {
        question: "Is the new insurer required to accept a portability request?",
        answer:
          "Acceptance is subject to the receiving insurer's underwriting evaluation and full health disclosure. Keep your existing policy active until the new policy document is issued.",
      },
      {
        question: "Do waiting-period credits automatically apply to a higher sum insured?",
        answer:
          "Continuity credits generally apply to the matching base sum insured as confirmed by the insurer, while any additional sum insured or new feature may carry its own waiting period. Check the issued endorsement carefully.",
      },
      {
        question: "How can I check if my policy has confirmed continuity credit?",
        answer:
          "Look for an explicit continuity-credit note or prior-policy reference table in the issued policy schedule and endorsement. In Assurely's workspace, unconfirmed continuity keeps eligibility held for verification.",
      },
    ],
  },
] as const;

export function getPolicyGuide(slug: string): PolicyGuide | undefined {
  return POLICY_GUIDES.find((guide) => guide.slug === slug);
}
