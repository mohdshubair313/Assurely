# Vaani documentation audit — 2026-11-29

The owner requested another comparison of the existing voice integration with
Vaani's documentation. Authentication and configured-agent ownership now pass
read-only provider checks. The inspected REST, BYOL and webhook wire formats
agree with the current reference. One connection-ordering issue remains open;
the integration has not completed actual call/audio acceptance.

This session changes documentation only. It creates no provider session, enables
no feature flag, changes no saved agent or credential, starts no service and
modifies no schema, graph routing or application lifecycle code.

## Sources checked

All sources below were retrieved on 2026-11-29. The documentation index reached
through `docs.vaani.dev/llms.txt` now advertises `docs.vaanivoice.ai` URLs.

- [Python SDK](https://docs.vaanivoice.ai/sdk.md).
- [BYOL protocol](https://docs.vaanivoice.ai/guides/byol.md).
- [Webhook delivery and signatures](https://docs.vaanivoice.ai/guides/webhook-setup.md).
- [Direct dispatch and captions](https://docs.vaanivoice.ai/api-reference/trigger-call.md).
- [Agent listing](https://docs.vaanivoice.ai/api-reference/list-agents.md).
- [Published OpenAPI](https://docs.vaanivoice.ai/api-reference/openapi.json).
- Published `vaani-sdk` 0.3.1 session-resource source, inspected in memory from
  its PyPI wheel, and 0.3.3 WebRTC response models. PyPI reports 0.3.3 as the
  current release. The application uses its own bounded HTTP adapter; no SDK
  dependency was installed or updated.

## Contract comparison

| Surface | Result |
|---|---|
| API origin and master-key header | `https://api.vaanivoice.ai` and `X-API-Key` match. Master credentials remain server-side. |
| Agent lookup | Paginated `GET /api/agents` and owned `GET /api/agents/{id}` work with the current private configuration. |
| Direct WebRTC dispatch | `/api/trigger-call/`, `medium=webrtc`, and the scoped `token`, `room_name`, `connection_url`, `live_captions_url` fields match. No dispatch was attempted. |
| Managed create/connect/status/end | The four `/api/webrtc/session/…` routes, token exchange, `session_ttl`, metadata and `explicit_end=true` agree with the inspected SDK. Response field names agree with 0.3.3 models. Actual provider sequencing remains unverified. |
| BYOL transport | Appended `/{call_id}`, Bearer upgrade credential, ordered config/greeting frames, response IDs, final `content_complete=true` and `ping_pong` match. |
| Fallback configuration | Direct dispatch specifies `fallback=none`. Managed sessions depend on the saved agent; write-only BYOL settings cannot be independently verified through agent GET. Dashboard and live evidence remain necessary. |
| Webhooks | Raw-body HMAC-SHA256, unprefixed lifecycle signatures, `sha256=` postprocessing signatures, room binding and durations measured in seconds match. Unknown or uncertain receipts do not gain financial authority. |
| Browser audio | The installed LiveKit adapter consumes scoped room URL/token material. Its existing mock tests pass; microphone, audible speech and real provider media were not exercised. |

The official OpenAPI retrieved here did not expose the managed session paths, so
their contract was checked against the official SDK documentation/source rather
than inferred from that schema. Matching fields and passing mocks do not establish
the behavior of the actual account's managed-session implementation.

## Open finding: BYOL can arrive before connect commits

Priority: resolve before enabling the reviewed-report BYOL bridge.

`backend/app/voice/managed.py:308` selects the connecting operation and persists
that phase before awaiting `provider.connect()` at line 333. It marks the
operation connected only after the provider returns and room validation and
credential persistence succeed, at line 388.

The inspected official SDK describes `sessions.connect()` as dispatching the
agent. If that agent opens BYOL while the HTTP request is still in flight,
`backend/app/voice/byol.py:175` rejects its already room-bound connection because,
when `voice_byol_evidence_enabled=true`, authorization requires the operation
phase to be exactly `connected`. The route closes before sending the documented
config/greeting handshake. The provider therefore cannot receive that handshake
in this ordering. Whether it retries successfully is not established here.

An isolated probe of the actual `authorize_connection()` function, with other
eligibility checks satisfied through mocks, reproduced:

```json
[
  {"phase": "connecting", "connection": "denied"},
  {"phase": "connected", "connection": "accepted"}
]
```

This proves the local timing-dependent rejection. It does not prove that a
real Vaani call has encountered that ordering. Existing lifecycle mocks return
connect credentials before a BYOL connection is opened and do not cover it.

The repair needs a reviewed lifecycle/handshake design: preserve immutable
server-owned room binding, identity and consent checks, allow the authenticated
handshake to complete during the connect operation, and withhold factual turns
until the connected state and fresh report-release authority are established.
Exercise a provider stub that opens BYOL before returning from connect, together
with connect failure, consent withdrawal, end requests and concurrent recovery.
Do not merely remove the current evidence authorization condition.

No lifecycle or routing adjustment was made during this audit.

## Current operational observations

- The private key is present, has the documented prefix and has no surrounding
  whitespace, Bearer prefix or control characters. Its value was not printed.
- The configured agent value is a valid UUID. The read-only account probe
  authenticated, returned one agent on the first page and confirmed ownership
  of the configured agent. Earlier authentication-failure/placeholder entries
  in historical checkpoints no longer describe the host configuration.
- `VOICE_DEVELOPMENT_ENABLED`, `VAANI_DISPATCH_ENABLED`,
  `VAANI_INGRESS_ENABLED`, `VAANI_BYOL_ENABLED`, `VAANI_DEV_AGENT_REVIEWED` and
  `VOICE_BYOL_EVIDENCE_ENABLED` are all false in the host configuration.
- `http://127.0.0.1:8000/health` and `/ready` were unreachable. The private
  `insurance-api` container comparison could not safely inspect that runtime.
  This does not establish a Docker engine diagnosis or validate any deployed
  environment. No temporary tunnel URL was certified as current.
- Saved-agent No fallback, webhook/BYOL secrets at the provider, genuine signed
  end events, room ordering, HTTP 410 expiry behavior, hard termination, browser
  audio, interruption and device acceptance remain live verification items.
  The existing finite report-read command bridge does not implement unrestricted
  natural spoken insurance follow-ups.

## Validation

| Check | Result |
|---|---|
| Focused offline backend: Vaani adapter/ingress, preflight, managed lifecycle and BYOL bridge | 104 passed |
| Frontend API/auth contracts | 30 passed |
| Frontend voice development/case/activity/account contracts | 32 passed |
| Browser media controller mocks | 14 passed |
| Isolated connecting-versus-connected BYOL authorization probe | Reproduced the open finding |
| Current provider account and configured-agent GET checks | Passed; no dispatch |
| Local API health/readiness | Unreachable |

Total existing tests executed: 180 passed. Backend receipt:
`artifacts/vaani-doc-audit-unit-20261129.xml`. Backend runs used
`tests.run_offline` with `PYTEST_DISABLE_PLUGIN_AUTOLOAD=1` and the explicit
pytest-asyncio plugin; no provider/database credentials were available to those
tests. The separate account probe intentionally used the private host settings.
There were existing dependency deprecation warnings. No PostgreSQL integration
suite, actual browser/device test, production build or real call ran here.

Next: review the connection-ordering finding, implement and test its bounded
lifecycle repair, then restore the intended development runtime and perform a
controlled fictional call with current verified HTTPS/WSS and saved-agent
settings. Customer calls and paid billing remain gated.
