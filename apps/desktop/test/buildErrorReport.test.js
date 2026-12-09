// Error Report popup - the report assembler. Proves the report never
// contains a stack trace (the one field Mike's version always includes,
// reference source line 1416), caps the user's typed description, and
// trims recentActivity down to trigger+resultStatus only (no track/seed
// names - CLAUDE.md 5.4's "don't include what isn't needed").

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { buildErrorReport, errorReportToJson, extractRecentActivity } = require("../src/main/diagnostics/buildErrorReport.ts");

const fixedNow = () => new Date("2026-12-10T12:00:00.000Z");

test("buildErrorReport: basic shape", () => {
  const report = buildErrorReport({
    appVersion: "0.1.0",
    platform: "win32",
    userDescription: "it froze while building a crate",
    capturedErrorMessage: "TypeError: x is not a function",
    diagnostics: [{ t: 1, source: "renderer.windowError", message: "TypeError: x is not a function" }],
    recentActivity: [],
    now: fixedNow
  });

  assert.equal(report.appVersion, "0.1.0");
  assert.equal(report.platform, "win32");
  assert.equal(report.timestamp, "2026-12-10T12:00:00.000Z");
  assert.equal(report.userDescription, "it froze while building a crate");
  assert.deepEqual(report.capturedError, { message: "TypeError: x is not a function" });
  assert.equal(report.recentDiagnostics.length, 1);
});

test("buildErrorReport: a manual report (no captured error) has capturedError:null", () => {
  const report = buildErrorReport({
    appVersion: "0.1.0",
    platform: "darwin",
    userDescription: "just checking in",
    capturedErrorMessage: null,
    diagnostics: [],
    recentActivity: [],
    now: fixedNow
  });
  assert.equal(report.capturedError, null);
});

test("buildErrorReport: never contains a stack trace, even if one is handed in somehow", () => {
  const json = errorReportToJson(
    buildErrorReport({
      appVersion: "0.1.0",
      platform: "win32",
      userDescription: "",
      capturedErrorMessage: "Error: boom\n    at foo (C:\\Users\\kumar\\project\\file.ts:10:5)",
      diagnostics: [],
      recentActivity: [],
      now: fixedNow
    })
  );
  // The message itself is allowed (it came from errorBuffer.ts's own
  // scrubbing upstream of this function in real use) - what this
  // function itself must never do is add a `stack` KEY at all.
  assert.doesNotMatch(json, /"stack"/);
});

test("buildErrorReport: userDescription is capped at 2000 characters", () => {
  const huge = "x".repeat(5000);
  const report = buildErrorReport({
    appVersion: "0.1.0",
    platform: "win32",
    userDescription: huge,
    capturedErrorMessage: null,
    diagnostics: [],
    recentActivity: [],
    now: fixedNow
  });
  assert.equal(report.userDescription.length, 2000);
});

test("buildErrorReport: recentDiagnostics keeps only the last 50", () => {
  const diagnostics = Array.from({ length: 80 }, (_, i) => ({ t: i, source: "database", message: `#${i}` }));
  const report = buildErrorReport({
    appVersion: "0.1.0",
    platform: "win32",
    userDescription: "",
    capturedErrorMessage: null,
    diagnostics,
    recentActivity: [],
    now: fixedNow
  });
  assert.equal(report.recentDiagnostics.length, 50);
  assert.equal(report.recentDiagnostics[0].message, "#30");
});

test("buildErrorReport: recentActivity strips everything except t/trigger/resultStatus - no track/seed names", () => {
  const report = buildErrorReport({
    appVersion: "0.1.0",
    platform: "win32",
    userDescription: "",
    capturedErrorMessage: null,
    diagnostics: [],
    recentActivity: [
      // Simulates a caller accidentally passing a richer object through -
      // the function itself must still only keep the 3 named fields.
      { t: 10, trigger: "freshSeed", resultStatus: "ok", seed: { name: "Some Real Song - Some Real Artist" }, results: [{ name: "another real song" }] }
    ],
    now: fixedNow
  });
  assert.deepEqual(report.recentActivity, [{ t: 10, trigger: "freshSeed", resultStatus: "ok" }]);
});

test("buildErrorReport: recentActivity keeps only the last 10", () => {
  const recentActivity = Array.from({ length: 15 }, (_, i) => ({ t: i, trigger: "freshSeed", resultStatus: "ok" }));
  const report = buildErrorReport({
    appVersion: "0.1.0",
    platform: "win32",
    userDescription: "",
    capturedErrorMessage: null,
    diagnostics: [],
    recentActivity,
    now: fixedNow
  });
  assert.equal(report.recentActivity.length, 10);
  assert.equal(report.recentActivity[0].t, 5);
});

test("extractRecentActivity: reads trigger/resultStatus from a real history row, strips everything else", () => {
  const rows = [
    { timestamp: 1000, entry: { trigger: "freshSeed", resultStatus: "ok", seed: { name: "Real Song" }, results: [{ name: "x" }] } },
    { timestamp: 2000, entry: { trigger: "daisyChain", resultStatus: "cachedFallback" } }
  ];
  assert.deepEqual(extractRecentActivity(rows), [
    { t: 1000, trigger: "freshSeed", resultStatus: "ok" },
    { t: 2000, trigger: "daisyChain", resultStatus: "cachedFallback" }
  ]);
});

test("extractRecentActivity: a malformed or unexpected entry shape never throws", () => {
  const rows = [
    { timestamp: 1000, entry: null },
    { timestamp: 2000, entry: "not an object" },
    { timestamp: 3000, entry: {} },
    { timestamp: 4000, entry: { trigger: 123, resultStatus: {} } }
  ];
  assert.deepEqual(extractRecentActivity(rows), [
    { t: 1000, trigger: null, resultStatus: null },
    { t: 2000, trigger: null, resultStatus: null },
    { t: 3000, trigger: null, resultStatus: null },
    { t: 4000, trigger: null, resultStatus: null }
  ]);
});

test("errorReportToJson: produces pretty-printed, parseable JSON", () => {
  const json = errorReportToJson(
    buildErrorReport({ appVersion: "0.1.0", platform: "win32", userDescription: "", capturedErrorMessage: null, diagnostics: [], recentActivity: [], now: fixedNow })
  );
  assert.ok(json.includes("\n"));
  const parsed = JSON.parse(json);
  assert.equal(parsed.appVersion, "0.1.0");
});
