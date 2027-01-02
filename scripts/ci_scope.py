"""Select checks from the entire PR merge or push, including deletions."""
import json
import os
import re
import subprocess
import sys

# Only editorial inputs are exempt. README also contains an executable diagram.
PROSE = {
    "docs/" + name + ".md" for name in (
        "STATUS", "PHASES", "SCOPE_LANES", "BUILD_GOAL", "SCOPE_REVIEW",
        "RISK_REGISTER", "DECISIONS", "EDI_EXCHANGE_DRAFT", "READINESS",
        "OPERATIONS", "CI",
    )
}
WORKBOOK = {"scripts/stage-schedules.py", "scripts/test-stage-schedules.py"}
CORE = {"scripts/release-ci.mjs", "scripts/release-review.mjs", "scripts/release-review.test.mjs",
        "docs/SCENARIO_INVENTORY.md", "scripts/scenario-inventory.mjs",
        "scripts/remittance-inventory.mjs", "scripts/write-inventory.mjs"}
# These entry points provide their own server. Never execute a path from the diff.
DRILLS = {
    "scripts/finance-enrolled.mjs": "batch_funding",
    "scripts/finance-selection.mjs": "batch_funding",
    "scripts/finance-selection-browser.mjs": "batch_funding",
    "scripts/batch-shortfall.mjs": "batch_funding",
    "scripts/route-scope-browser.mjs": "routes",
    "scripts/schedule-scope-browser.mjs": "schedule",
    "scripts/schedule-inbox-browser.mjs": "schedule",
    "scripts/settlement-replay.mjs": "schedule",
    "scripts/plan-manager-browser.mjs": "plans",
    "scripts/plan-approval-drill.mjs": "plans",
    "scripts/roster-freshness-browser.mjs": "plans",
    "scripts/copay-browser.mjs": "plans",
    "scripts/edi-template-drill.mjs": "templates",
    "scripts/bank-review-browser.mjs": "bank",
    "scripts/payment-settings-browser.mjs": "bank",
    "scripts/operations-stripe-drill.mjs": "bank",
    "scripts/funding-monitor-drill.mjs": "bank",
    "scripts/direct-test.mjs": "merchant",
    "scripts/dispatch-restore.mjs": "dispatch_restore",
    "scripts/prior-browser.mjs": "prior",
    "scripts/workspace-action-browser.mjs": "workspace",
    "scripts/workspace-evidence-browser.mjs": "workspace",
    "scripts/api-exchange-drill.mjs": "exchange",
    "scripts/reply-audit-browser.mjs": "exchange",
    "scripts/reply-restore.mjs": "exchange",
    "scripts/demo-parity.mjs": "demo",
    "scripts/demo-scenarios.mjs": "demo",
    "scripts/demo-handoff.mjs": "demo",
    "scripts/alert-browser.mjs": "alerts",
    "scripts/service-monitor-browser.mjs": "alerts",
    "scripts/workflows-browser.mjs": "diagrams",
    "scripts/provider-review-browser.mjs": "managed",
    "scripts/managed-finance-contact.mjs": "managed",
    "scripts/managed-processing.mjs": "managed",
    "scripts/posting-followup.mjs": "posting",
    "scripts/ledger-drill.mjs": "posting",
}
PROVIDER_AUDIT = {
    "apps/web/src/ClaimAudit.tsx", "apps/web/src/ReviewChecks.tsx",
    "apps/web/src/DemoResolution.tsx", "apps/web/src/ClaimFlow.tsx",
    "apps/web/src/main.tsx", "apps/web/src/demoResolution.css",
    "scripts/operations-browser.mjs", "packages/contracts/src/preview.ts",
    "apps/api/src/preview.ts",
}
POSTING = {
    "apps/web/src/CsvDownload.tsx", "apps/web/src/ServiceMonitor.tsx",
    "apps/web/src/serviceMonitor.css", "packages/db/src/postingFollowup.ts",
    "packages/db/src/serviceMonitor.ts", "packages/db/src/serviceDesk.ts",
    "packages/contracts/src/serviceClock.ts", "packages/contracts/src/financialClose.ts",
}
REPORT = re.compile(r"Report|AmountAlerts|dailyPdf|CsvDownload|operations-browser|operations\.css|Session|employeeAccess|report-browser|queue-aging|queueAging|QueueAging|apps/web/src/main\.tsx", re.I)


def git(*args):
    return subprocess.check_output(["git", *args])


def diagram(text):
    match = re.search(rb"^```mermaid\r?\n(flowchart [\s\S]*?)\r?\n```", text, re.M)
    return match[1] if match else None


def changed(base, head):
    # No rename detection: both the removed and added paths must be classified.
    raw = git("diff", "--name-only", "-z", "--no-renames", base, head, "--")
    paths = set(raw.decode().split("\0")) - {""}
    if "README.md" in paths:
        old, new = (diagram(git("show", ref + ":README.md")) for ref in (base, head))
        if old and old == new:
            paths.remove("README.md")
            paths.add("README.md (prose)")
    if paths & PROSE:
        # A future catalog may promote a document to a runtime input.
        catalog = json.loads(git("show", head + ":docs/workflows/catalog.json"))
        if paths.intersection(item["file"] for item in catalog):
            paths.add("docs/workflows/catalog.json")
    return paths


def validate_scope_map():
    text = git("show", "HEAD:docs/SCOPE_LANES.md").decode()
    rows = [line for line in text.splitlines() if re.match(r"^\| \d+\.", line)]
    expected = [f"{lane}.{item}" for lane, count in enumerate(
        (9, 9, 9, 11, 10, 8, 7, 9, 5), 1) for item in range(1, count + 1)]
    actual = [line.split()[1] for line in rows]
    packages = [re.search(r"\| RP-\d+ · ([A-H]\d+) ", r) for r in rows]
    if actual != expected or not all(packages) or len({m[1] for m in packages}) != 24:
        raise ValueError("Check lane order, ticket and acceptance package for each scope item")


def select(event, paths):
    launch = bool(paths & {".github/workflows/validate.yml", "scripts/ci_scope.py",
                           "scripts/ci_scope_test.py", "scripts/stack_check.py"})
    full = event != "pull_request" or launch or not paths
    runtime = full or not paths
    flags = set()
    if paths and event in ("push", "pull_request"):
        runtime = False
        for path in paths - PROSE - WORKBOOK - {"README.md (prose)"}:
            if path in DRILLS:
                flags.add(DRILLS[path])
            elif path in CORE or re.fullmatch(
                r"(?:apps/(?:api|worker)|packages/(?:contracts|domain|integrations|x12))/tests/[\w.-]+\.test\.ts",
                path,
            ):
                flags.add("core")
            elif path.startswith("docs/workflows/") or path in {
                "README.md", "docs/PLAN_MANAGER.md", "docs/CLAIMS_AUTOMATION.md",
                "docs/CONNECTOR_MAP.md", "docs/SOURCES.md",
                "docs/references/wakemed-claims-workflow.html",
                "docs/references/claims-workflow-catalog.pdf",
                "scripts/workflow-guide/export.mjs", "scripts/workflow-guide/navigation.js",
                "scripts/workflow-guide/catalog.css", "scripts/workflow-guide/walkthrough.template",
            }:
                flags.add("diagrams")
            else:
                runtime = True
    schema = any(path.startswith("packages/db/prisma/") for path in paths) or bool(paths & {
        "scripts/ci-schema.mjs", "scripts/lab-db.mjs", "scripts/recovery-lab.mjs",
    })
    recovery = schema or any(re.fullmatch(r"packages/db/src/\w*(?:Evidence|Ledger|Recovery|Audit)\.ts", p, re.I)
                             for p in paths) or bool(paths & {
        "scripts/recovery.mjs", "scripts/replay-restore.mjs", "scripts/service-review-restore.mjs",
        "scripts/acknowledgment-restore.mjs", "scripts/worker-rollback.test.mjs",
        "scripts/worker-rollback.mjs", "scripts/pilot-backup.mjs", "scripts/registry-backup.mjs",
        "packages/db/src/ReceiptStore.ts", "apps/worker/src/localRuns.ts",
    })
    ledger = "packages/db/src/localLedger.ts" in paths or any(
        re.search(r"^packages/db/prisma/migrations/[^/]*(ledger|funding)[^/]*/migration.sql$", p)
        for p in paths)
    reports = runtime and (full or schema or not paths or any(REPORT.search(p) for p in paths))
    return dict(
        workbook=launch or not paths or event not in ("push", "pull_request") or bool(paths & WORKBOOK),
        runtime=runtime, full=runtime and full, reports=reports,
        patient_link=runtime and (full or schema or bool(paths & {
            "apps/web/src/main.tsx", "apps/web/src/LocalRunPage.tsx", "apps/web/src/LocalGuidance.tsx",
            "apps/web/src/PatientLinkEvidence.tsx", "apps/web/src/ClaimJourney.tsx",
            "apps/web/src/Investigation.tsx", "apps/web/src/InvestigationPlan.tsx",
            "apps/web/src/InvestigationEvidence.tsx", "packages/db/src/patientLinkIssues.ts",
            "packages/db/src/claimsPatients.ts", "packages/db/src/LocalClaims.ts",
            "packages/db/src/ReceiptStore.ts", "scripts/patient-link-browser.mjs",
        })),
        batch_funding=(runtime and (full or launch or ledger or not paths or bool(paths & {
            "apps/web/src/Operations.tsx", "apps/web/src/operations.css",
            "packages/contracts/src/operations.ts", "packages/db/src/LocalClaims.ts",
            "packages/db/src/reservationGroups.ts", "packages/domain/src/funding.ts",
            "packages/db/src/financeSelection.ts", "packages/domain/src/financeRun.ts",
            "packages/db/src/paymentSetup.ts", "packages/db/src/paymentRuntime.ts",
            "packages/contracts/src/paymentSetup.ts",
            "apps/web/src/FinanceSelection.tsx", "apps/web/src/financeSelection.css",
            "apps/web/src/ClaimFinance.tsx", "packages/contracts/src/payee.ts",
            "scripts/contention.mjs",
        }))) or "batch_funding" in flags,
        build=runtime or bool(flags),
        postgres=runtime or bool(flags - {"core", "demo"}),
        browser=runtime or bool(flags - {"core", "dispatch_restore"}),
        posting=(runtime and (full or ledger or not paths or bool(paths & POSTING))) or "posting" in flags,
        provider_audit=runtime and (full or not paths or bool(paths & PROVIDER_AUDIT)),
        routes=(runtime and full) or "routes" in flags,
        schedule=runtime or "schedule" in flags,
        plans=(runtime and full) or "plans" in flags,
        restore=runtime and (full or recovery),
        templates=(runtime and (full or schema or bool(paths & {
            "scripts/certification-drill.mjs", "apps/web/src/CertificationPanel.tsx",
            "packages/db/src/ediDrafts.ts", "packages/contracts/src/certification.ts",
            "apps/web/src/EdiTemplates.tsx",
        }))) or "templates" in flags,
        dispatch_restore=(runtime and (full or launch or not paths or bool(paths & {
            "packages/db/src/LocalClaims.ts", "packages/db/src/reviewTimeline.ts",
            "packages/db/src/bankDispatch.ts", "packages/db/src/bankEvidence.ts",
            "packages/domain/src/bank.ts", "packages/integrations/src/SyntheticBank.ts",
            "packages/integrations/src/mock-bank.mjs",
            "apps/api/src/createApiServer.ts", "scripts/operator-lab.mjs",
            "packages/contracts/src/reportLab.ts", "packages/domain/src/reportLab.ts",
        }))) or "dispatch_restore" in flags,
        merchant=(runtime and (full or schema or bool(paths & {
            "apps/web/src/Operations.tsx", "apps/web/src/EmployeeSession.tsx",
            "apps/web/src/main.tsx", "apps/web/src/StripeConnectPanel.tsx",
            "apps/web/src/stripeConnect.css", "apps/api/src/connect.ts",
            "apps/api/src/createApiServer.ts", "apps/api/src/server.ts",
            "apps/api/src/sellerAdapter.ts", "packages/contracts/src/connect.ts",
            "packages/integrations/src/StripeConnect.ts", "packages/db/src/stripeWorkspace.ts",
            "scripts/merchant-return.mjs", "scripts/merchant-api.mjs", "scripts/stripe-listeners.mjs",
        }))) or "merchant" in flags,
        bank=(runtime and (full or bool(paths & {
            "apps/web/src/PaymentStages.tsx", "apps/web/src/paymentStages.css",
            "apps/web/src/PaymentIntegrations.tsx", "apps/web/src/paymentIntegrations.css",
            "packages/db/src/paymentSetup.ts", "packages/contracts/src/paymentSetup.ts",
            "packages/domain/src/paymentRoutes.ts", "packages/db/src/operationsPayout.ts",
            "apps/web/src/OperationsPayout.tsx", "apps/web/src/operationsPayout.css",
            "packages/integrations/src/StripeSandbox.ts", "packages/db/src/paymentRuntime.ts",
        }))) or "bank" in flags,
        diagrams=runtime or "diagrams" in flags,
        alerts=runtime or "alerts" in flags,
        managed=runtime or "managed" in flags,
        prior=(runtime and full) or "prior" in flags or launch or not paths or bool(paths & {
            "scripts/isolated-operations.mjs", "packages/db/src/reviewTimeline.ts",
            "packages/db/src/LocalClaims.ts", "packages/db/src/priorClaims.ts",
            "packages/contracts/src/comparison.ts", "apps/web/src/PriorClaims.tsx",
            "apps/web/src/ComparisonEvidence.tsx", "apps/web/src/priorClaims.css",
        }) or any("comparison" in path.lower() and path.startswith("packages/db/prisma/migrations/")
                  for path in paths),
        signed_employee=runtime and (full or schema or launch or not paths or bool(paths & {
            "scripts/signed-employee-browser.mjs", "scripts/operator-lab.mjs",
            "apps/web/src/EmployeeSession.tsx", "apps/web/src/main.tsx",
            "apps/web/src/Operations.tsx", "packages/contracts/src/operations.ts",
        }) or any("employeeaccess" in p.lower() for p in paths)),
        workspace=(runtime and full) or launch or "workspace" in flags,
        exchange=runtime or "exchange" in flags,
        return_first=(runtime and full) or launch or "exchange" in flags,
        demo=(runtime and full) or "demo" in flags,
    )


def main():
    event = os.environ["GITHUB_EVENT_NAME"]
    paths = set()
    if event in ("pull_request", "push"):
        try:
            with open(os.environ["GITHUB_EVENT_PATH"]) as data:
                payload = json.load(data)
            base = payload["before"] if event == "push" else payload["pull_request"]["base"]["sha"]
            if not re.fullmatch("[0-9a-f]{40}", base):
                raise ValueError("Invalid base")
            paths = changed(base, "HEAD")
        except (OSError, KeyError, ValueError, subprocess.CalledProcessError):
            print("Change range unavailable. Using broad checks.", file=sys.stderr)
    validate_scope_map()
    checks = select(event, paths)
    for key, enabled in checks.items():
        print(f"{key}={str(enabled).lower()}")
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as summary:
        chosen = ", ".join(k for k, v in checks.items() if v) or "editorial only"
        print("### Validation scope\n\n" + chosen, file=summary)


if __name__ == "__main__":
    main()
