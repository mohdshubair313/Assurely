"use client";

import { useState } from "react";
import { ShieldCheckIcon } from "@/components/brand/AssurelyIcons";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/createui/accordion";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import { Separator } from "@/components/createui/separator";
import { deleteProfileMemory, updateConsent, getConsents, type ConsentScope } from "@/lib/api-client";
import { useCaseTask } from "@/hooks/use-case-task";

const choices: { scope: ConsentScope; label: string; hint: string }[] = [
  {
    scope: "process_comparison",
    label: "Process health-cover comparisons",
    hint: "Allows analyzing the health and family details submitted for this case.",
  },
  {
    scope: "process_life_policy",
    label: "Process private life policy documents",
    hint: "Allows reading uploaded life wording, schedule, and endorsements for independently reviewed explanations. Separate from health comparisons and voice sharing.",
  },
  {
    scope: "save_profile",
    label: "Remember your profile for returning visits",
    hint: "Allows signed-in profile reuse until you withdraw permission.",
  },
  {
    scope: "receive_updates",
    label: "Receive updates",
    hint: "Uses your account only when a delivery channel is configured.",
  },
];

export default function PrivacyControls() {
  const { run, busy, notice, notify, pendingAction } = useCaseTask("privacy");
  const [confirm, setConfirm] = useState(false);
  const [current, setCurrent] = useState<Awaited<ReturnType<typeof getConsents>> | null>(null);

  return (
    <Accordion type="single" collapsible appearance="outline-rounded">
      <AccordionItem value="privacy-controls">
        <AccordionTrigger icon={<ShieldCheckIcon size={16} accent="sky" />}>
          <span>Privacy and consent</span>
        </AccordionTrigger>
        <AccordionContent>
          <p className="text-body-xs leading-relaxed text-placeholder">
            Health, profile, and updates use purpose version 2026-11-04; private life policy documents use life-policy-2026-12-25. Audio, transcripts and voice vendors are not included. Withdrawal stops future use; existing case reports and audit records are retained.
          </p>

          <div>
            <Button
              type="button"
              size="md"
              variant="neutral-light"
              appearance="outline"
              className="min-h-11"
              loading={pendingAction === "load"}
              disabled={busy}
              onClick={() =>
                void run(async ({ signal, commit }) => {
                  const result = await getConsents({ signal });
                  commit(() => setCurrent(result));
                }, "load")
              }
            >
              <ButtonLabel>Load current choices</ButtonLabel>
            </Button>
          </div>

          <div className="flex flex-col gap-3">
            {choices.map(({ scope, label, hint }) => {
              const row = current?.find((item) => item.scope === scope);
              const badgeVariant = !current ? "neutral" : row?.granted ? "success" : "warning";
              const statusText = !current ? "Not loaded" : row?.granted ? "Allowed" : "Not allowed";
              return (
                <div
                  key={scope}
                  className="flex flex-col gap-2.5 rounded-xl border border-[var(--ws-line)] bg-[var(--ws-surface-alt)]/55 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-body-sm font-medium text-strongest">{label}</span>
                    <Badge variant={badgeVariant} appearance="soft" size="sm" shape="pill">
                      {statusText}
                    </Badge>
                  </div>
                  <p className="text-body-xs text-placeholder">{hint}</p>
                  <div className="flex flex-wrap gap-2">
                    {(["grant", "revoke"] as const).map((action) => (
                      <Button
                        key={action}
                        type="button"
                        size="md"
                        variant={action === "grant" ? "primary" : "neutral-light"}
                        appearance="outline"
                        className="min-h-11"
                        loading={pendingAction === `consent:${scope}:${action}`}
                        disabled={busy}
                        onClick={() =>
                          void run(async ({ signal, commit }) => {
                            const result = await updateConsent(scope, action, { signal });
                            commit(() => {
                              setCurrent(null);
                              notify(`${label}: ${result.status}. Receipt recorded at ${result.timestamp}.`);
                            });
                          }, `consent:${scope}:${action}`)
                        }
                      >
                        <ButtonLabel>{action === "grant" ? "Allow" : "Withdraw"}</ButtonLabel>
                      </Button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <Separator />

          {!confirm ? (
            <div>
              <Button
                type="button"
                size="md"
                variant="danger"
                appearance="outline"
                className="min-h-11"
                disabled={busy}
                onClick={() => setConfirm(true)}
              >
                <ButtonLabel>Delete saved profile</ButtonLabel>
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-3 rounded-xl border border-error-weak bg-error-weakest p-3.5">
              <p className="text-body-xs text-strongest">
                Delete the saved profile for your account? To also stop future saving, withdraw profile-memory consent above.
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="md"
                  variant="danger"
                  appearance="solid"
                  className="min-h-11"
                  loading={pendingAction === "delete-profile"}
                  disabled={busy}
                  onClick={() =>
                    void run(async ({ signal, commit }) => {
                      const result = await deleteProfileMemory({ signal });
                      commit(() => {
                        setConfirm(false);
                        notify(result.deleted ? "Saved profile deleted." : "No saved profile was present.");
                      });
                    }, "delete-profile")
                  }
                >
                  <ButtonLabel>Confirm profile deletion</ButtonLabel>
                </Button>
                <Button
                  type="button"
                  size="md"
                  variant="neutral-light"
                  appearance="ghost"
                  className="min-h-11"
                  disabled={busy}
                  onClick={() => setConfirm(false)}
                >
                  <ButtonLabel>Cancel</ButtonLabel>
                </Button>
              </div>
            </div>
          )}

          {notice && (
            <InlineAlert
              variant={notice.failed ? "danger" : "info"}
              appearance="soft"
              role={notice.failed ? "alert" : "status"}
            >
              <InlineAlertContent>
                <InlineAlertDescription className="line-clamp-none">
                  {notice.text}
                </InlineAlertDescription>
              </InlineAlertContent>
            </InlineAlert>
          )}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
