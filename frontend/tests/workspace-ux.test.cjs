const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  resolveInitialWorkspaceCase,
  parseWorkspaceCaseInput,
  formatCaseReference,
  buildVoiceCaseLink,
} = require("../../artifacts/workspace-ux/workspace-case.js");

const SAMPLE_UUID = "12345678-1234-4234-8234-1234567890ab";
const GENERATED_UUID = "abcdef01-0000-4000-8000-000000000777";

test("empty hash cold-start auto-initializes a valid lowercase case UUID in PDF mode", () => {
  const resolved = resolveInitialWorkspaceCase("", () =>
    GENERATED_UUID.toUpperCase()
  );
  assert.deepEqual(resolved, {
    sessionId: GENERATED_UUID,
    mode: "pdf",
    autoInitialized: true,
  });
});

test("explicit UUID hash resumes directly into ask mode without replacing the case ID", () => {
  let called = false;
  const resolved = resolveInitialWorkspaceCase(`#${SAMPLE_UUID.toUpperCase()}`, () => {
    called = true;
    return GENERATED_UUID;
  });
  assert.equal(called, false);
  assert.deepEqual(resolved, {
    sessionId: SAMPLE_UUID,
    mode: "ask",
    autoInitialized: false,
  });
});

test("mode-only hashes initialize a valid case UUID and open the requested mode", () => {
  assert.deepEqual(resolveInitialWorkspaceCase("#voice", () => GENERATED_UUID), {
    sessionId: GENERATED_UUID,
    mode: "voice",
    autoInitialized: true,
  });
  assert.deepEqual(resolveInitialWorkspaceCase("#ask", () => GENERATED_UUID), {
    sessionId: GENERATED_UUID,
    mode: "ask",
    autoInitialized: true,
  });
});

test("resume case parser accepts raw UUIDs, #hash strings, and full links while rejecting invalid strings", () => {
  assert.deepEqual(parseWorkspaceCaseInput(SAMPLE_UUID.toUpperCase()), {
    valid: true,
    sessionId: SAMPLE_UUID,
  });
  assert.deepEqual(
    parseWorkspaceCaseInput(`https://assurely.shubair.in/workspace#${SAMPLE_UUID}`),
    { valid: true, sessionId: SAMPLE_UUID }
  );
  assert.equal(parseWorkspaceCaseInput("").valid, false);
  assert.equal(parseWorkspaceCaseInput("not-a-uuid").valid, false);
});

test("short case reference and voice companion deep link preserve valid IDs", () => {
  assert.equal(formatCaseReference(SAMPLE_UUID), "Case #12345678");
  assert.equal(formatCaseReference(""), "Preparing case");
  assert.equal(
    buildVoiceCaseLink(SAMPLE_UUID.toUpperCase()),
    `/voice-development#${SAMPLE_UUID}`
  );
  assert.equal(buildVoiceCaseLink("bad"), "/voice-development");
});

test("AGENTS.md Hard Rule #1: product UI contains no rank, ranking, best, or top words in user-facing copy", () => {
  const roots = [
    path.resolve("app/(product)"),
    path.resolve("components/product"),
  ];
  const forbidden = /\b(rank|ranking|best|top)\b/i;
  const ignoreAttributePattern =
    /(?:top-\S+|top:\s*\d|border-t|margin-top|padding-top|scroll-margin-top|border-top|slide-in-from-top|side="top"|side:\s*"top"|top\s*:)/i;

  for (const root of roots) {
    const stack = [root];
    while (stack.length) {
      const current = stack.pop();
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(full);
          continue;
        }
        if (!/\.(tsx?|jsx?)$/.test(entry.name)) continue;
        const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
        lines.forEach((line, index) => {
          const trimmed = line.trim();
          if (trimmed.startsWith("//") || trimmed.startsWith("*")) return;
          const sanitized = trimmed
            .replace(/className=\{?["'`][^"'`]*["'`]\}?/g, "")
            .replace(ignoreAttributePattern, "");
          if (forbidden.test(sanitized)) {
            assert.fail(
              `Forbidden Hard Rule #1 term found in ${path.relative(process.cwd(), full)}:${index + 1}: ${trimmed}`
            );
          }
        });
      }
    }
  }
});
