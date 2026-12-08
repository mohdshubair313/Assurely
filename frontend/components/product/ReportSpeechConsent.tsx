"use client";

import { useState } from "react";
import { RiRefreshLine, RiShieldCheckLine } from "@create-ui/assets/icons";
import { Badge } from "@/components/createui/badge";
import { Button, ButtonLabel } from "@/components/createui/button";
import { InlineAlert, InlineAlertContent, InlineAlertDescription } from "@/components/createui/inline-alert";
import { getConsents, updateConsent } from "@/lib/api-client";
import { useCaseTask } from "@/hooks/use-case-task";

export default function ReportSpeechConsent({
  account,
  active,
  disabled,
  onStop,
}: {
  account: string;
  active: boolean;
  disabled: boolean;
  onStop: () => Promise<void>;
}) {
  const [current, setCurrent] = useState<{ available: boolean; granted: boolean } | null>(null);
  const { run, busy, notice, notify } = useCaseTask(account);

  const badgeText = current
    ? current.available
      ? current.granted
        ? "Report sharing allowed"
        : "Report sharing not allowed"
      : "Unavailable in backend"
    : "Not loaded";

  const badgeVariant = current?.available
    ? current.granted
      ? "success"
      : "warning"
    : "neutral";

  return (
    <section
      aria-label="Reviewed report speech permission"
      className="flex flex-col gap-3 rounded-2xl border border-light bg-static p-6 shadow-neutral-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-heading-h5 font-semibold text-strongest">
          Reviewed report speech permission
        </h2>
        <Badge variant={badgeVariant} appearance="soft" size="sm" shape="pill">
          {badgeText}
        </Badge>
      </div>

      <p className="text-body-sm text-body">
        Separate from microphone access: allow the report-reading bridge to share independently reviewed, currently released, bound reports with Vaani for speech. This account-level permission applies to future development sessions until you withdraw it. Use fictional staging cases only. This permission does not start a call.
      </p>
      <p className="text-body-xs text-placeholder">
        When the bridge is available, say “Read my reviewed report.” Other questions use the case workspace. Withdrawal blocks future report sends and requests call termination; previously sent audio cannot be recalled here.
      </p>

      <div className="flex flex-wrap gap-3">
        <Button
          variant="neutral-light"
          appearance="ghost"
          size="md"
          disabled={disabled || busy}
          onClick={() =>
            void run(async ({ signal, commit }) => {
              setCurrent(null);
              const choices = await getConsents({ signal });
              const selected = choices.find((row) => row.scope === "voice_report_speech");
              commit(() =>
                setCurrent({
                  available: Boolean(selected),
                  granted: selected?.granted === true,
                })
              );
            })
          }
        >
          <RiRefreshLine />
          <ButtonLabel>Load report-sharing choice</ButtonLabel>
        </Button>
        <Button
          variant="primary"
          appearance="outline"
          size="md"
          disabled={disabled || busy || !current?.available || current.granted}
          onClick={() =>
            void run(async ({ signal, commit }) => {
              setCurrent(null);
              await updateConsent("voice_report_speech", "grant", { signal });
              commit(() => {
                setCurrent({ available: true, granted: true });
                notify(
                  "Separate report-speech permission recorded. A report still requires current independent approval."
                );
              });
            })
          }
        >
          <RiShieldCheckLine />
          <ButtonLabel>Allow report speech</ButtonLabel>
        </Button>
        <Button
          variant="danger"
          appearance="outline"
          size="md"
          disabled={disabled || busy || current?.available === false}
          onClick={() =>
            void run(async ({ signal, commit }) => {
              setCurrent(null);
              try {
                await updateConsent("voice_report_speech", "revoke", { signal });
                commit(() => {
                  setCurrent({ available: true, granted: false });
                  notify(
                    "Report-sharing withdrawal recorded. Check the session status for confirmed termination."
                  );
                });
              } finally {
                if (active && !signal.aborted) await onStop();
              }
            })
          }
        >
          <ButtonLabel>
            {active ? "Withdraw and request call end" : "Withdraw report speech"}
          </ButtonLabel>
        </Button>
      </div>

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
    </section>
  );
}
