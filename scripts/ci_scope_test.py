import re
import unittest
from pathlib import Path
from unittest.mock import patch

from ci_scope import DRILLS, changed, select


class ValidationScope(unittest.TestCase):
    def test_merchant_screen_and_server_changes_run_isolated_checkout(self):
        for path in ("apps/web/src/Operations.tsx", "apps/api/src/connect.ts",
                     "packages/integrations/src/StripeConnect.ts", "scripts/merchant-return.mjs",
                     "scripts/direct-test.mjs", "apps/web/src/EmployeeSession.tsx"):
            plan = select("pull_request", {path})
            self.assertTrue(plan["merchant"] and plan["postgres"] and plan["browser"], path)
        self.assertFalse(select("pull_request", {"docs/STATUS.md"})["merchant"])
        self.assertFalse(select("pull_request", {"apps/web/src/Queue.tsx"})["merchant"])

    def test_patient_link_review_runs_before_merge(self):
        for path in ("apps/web/src/LocalRunPage.tsx", "apps/web/src/PatientLinkEvidence.tsx",
                     "packages/db/src/patientLinkIssues.ts", "scripts/patient-link-browser.mjs"):
            plan = select("pull_request", {path})
            self.assertTrue(plan["patient_link"] and plan["postgres"] and plan["browser"], path)
        self.assertFalse(select("pull_request", {"apps/web/src/PaymentStages.tsx"})["patient_link"])
        self.assertTrue(select("push", {"apps/web/src/PaymentStages.tsx"})["patient_link"])

    def test_payment_stage_changes_run_bank_drill(self):
        for path in ("apps/web/src/PaymentStages.tsx", "apps/web/src/paymentStages.css"):
            plan = select("pull_request", {path})
            self.assertTrue(plan["runtime"] and plan["bank"])

    def test_prose_and_catalog(self):
        with patch("ci_scope.git", side_effect=[
            b"README.md\0docs/STATUS.md\0",
            b"# Before\n```mermaid\nflowchart TD\nA --> B\n```",
            b"# After\n```mermaid\nflowchart TD\nA --> B\n```",
            b'[{"file":"README.md"}]',
        ]):
            paths = changed("base", "head")
            for event in ("push", "pull_request"):
                self.assertFalse(any(select(event, paths).values()))
        with patch("ci_scope.git", side_effect=[
            b"docs/STATUS.md\0", b'[{"file":"docs/STATUS.md"}]',
        ]):
            self.assertTrue(select("push", changed("base", "head"))["diagrams"])

    def test_participant_guides(self):
        for event in ("pull_request", "push"):
            for path in ("docs/references/wakemed-claims-workflow.html",
                         "docs/references/claims-workflow-catalog.pdf", "docs/SOURCES.md",
                         "scripts/workflow-guide/navigation.js", "scripts/workflow-guide/export.mjs",
                         "scripts/workflow-guide/catalog.css", "scripts/workflow-guide/walkthrough.template"):
                with self.subTest(event=event, path=path):
                    plan = select(event, {path})
                    for check in ("diagrams", "build", "postgres", "browser"):
                        self.assertTrue(plan[check])
                    self.assertFalse(plan["runtime"])
                    for other in ("apps/web/src/main.tsx", "scripts/workflow-guide/unknown.js"):
                        self.assertTrue(select(event, {path, other})["runtime"])

    def test_changed_diagram(self):
        with patch("ci_scope.git", side_effect=[
            b"README.md\0", b"old", b"new",
        ]):
            plan = select("push", changed("base", "head"))
        for key in ("build", "postgres", "browser", "diagrams"):
            self.assertTrue(plan[key])
        self.assertFalse(plan["runtime"])

    def test_workbook(self):
        for event in ("push", "pull_request"):
            for script in ("scripts/stage-schedules.py", "scripts/test-stage-schedules.py"):
                plan = select(event, {script, "docs/STATUS.md"})
                self.assertEqual([k for k, v in plan.items() if v], ["workbook"])
                mixed = select(event, {script, "packages/db/src/ScheduleStore.ts"})
                self.assertTrue(mixed["workbook"] and mixed["runtime"])
            for path in (".github/workflows/validate.yml", "scripts/ci_scope.py"):
                self.assertTrue(select(event, {path})["workbook"])
            self.assertTrue(select(event, set())["workbook"])
            self.assertFalse(select(event, {"apps/web/src/main.tsx"})["workbook"])

    def test_core(self):
        plan = select("push", {"docs/SCENARIO_INVENTORY.md", "packages/domain/tests/a.test.ts"})
        self.assertEqual([k for k, v in plan.items() if v], ["build"])
        self.assertTrue(select("push", {"packages/db/tests/x.postgres.test.ts"})["full"])

    def test_offline_release_review(self):
        self.assertIn("scripts/release-review.test.mjs", Path("package.json").read_text())
        for name in ("release-ci", "release-review", "release-review.test"):
            path = f"scripts/{name}.mjs"
            for event in ("push", "pull_request"):
                plan = select(event, {path, "docs/READINESS.md"})
                self.assertEqual([k for k, v in plan.items() if v], ["build"])
                self.assertTrue(select(event, {path, "apps/api/src/workflows.ts"})["runtime"])

    def test_prior_comparison_scope(self):
        for event in ("pull_request", "push"):
            for path in ("packages/db/src/reviewTimeline.ts", "apps/web/src/PriorClaims.tsx",
                         "packages/db/prisma/migrations/20261225_comparison/migration.sql",
                         "scripts/isolated-operations.mjs", ".github/workflows/validate.yml"):
                plan = select(event, {path})
                self.assertTrue(plan["prior"] and plan["browser"] and plan["postgres"])
            self.assertEqual(select(event, {"apps/web/src/PaymentStages.tsx"})["prior"], event == "push")
            self.assertFalse(select(event, {"docs/STATUS.md"})["prior"])
        self.assertTrue(select("pull_request", set())["prior"])
        self.assertTrue(select("workflow_dispatch", set())["prior"])

    def test_drills(self):
        for path, key in DRILLS.items():
            plan = select("pull_request", {path})
            self.assertTrue(plan[key] and plan["build"])
            self.assertEqual(plan["browser"], key != "dispatch_restore")
            self.assertEqual(plan["postgres"], key != "demo")
            self.assertFalse(plan["runtime"])
        plan = select("pull_request", set(DRILLS) | {"scripts/recovery.mjs", "apps/web/src/main.tsx", "scripts/stage-schedules.py"})
        self.assertTrue(all(enabled for key, enabled in plan.items() if key != "full"))

    def test_rollback_inputs(self):
        for name in ("worker-rollback", "worker-rollback.test", "pilot-backup", "registry-backup"):
            plan = select("pull_request", {f"scripts/{name}.mjs"})
            self.assertTrue(plan["restore"] and plan["postgres"], name)
        self.assertFalse(select("pull_request", {"apps/web/src/Queue.tsx"})["restore"])

    def test_dispatch_restore(self):
        for path in ("apps/api/src/createApiServer.ts", "scripts/operator-lab.mjs",
                     "packages/contracts/src/reportLab.ts", "packages/domain/src/reportLab.ts",
                     "packages/db/src/LocalClaims.ts", "packages/db/src/reviewTimeline.ts",
                     "packages/domain/src/bank.ts", "packages/integrations/src/SyntheticBank.ts"):
            plan = select("pull_request", {path})
            self.assertTrue(plan["dispatch_restore"] and plan["postgres"])
            self.assertFalse(plan["full"])
        self.assertFalse(select("pull_request", {"apps/web/src/Queue.tsx"})["dispatch_restore"])
        workflow = (Path(__file__).resolve().parents[1] / ".github/workflows/validate.yml").read_text()
        self.assertIn("steps.scope.outputs.restore != 'true' && steps.scope.outputs.dispatch_restore == 'true'", workflow)
        import json
        scripts = json.loads((Path(__file__).resolve().parents[1] / "package.json").read_text())["scripts"]
        self.assertEqual(scripts["test:restore"].count("scripts/dispatch-restore.mjs"), 1)

    def test_selector_outputs_match_workflow(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github/workflows/validate.yml").read_text()
        used = set(re.findall(r"steps\.scope\.outputs\.(\w+)", workflow))
        self.assertEqual(used, set(select("push", set())) | {"tree"})

    def test_isolation_boundaries(self):
        for event in ("push", "pull_request"):
            for script in ("api-exchange-drill", "reply-restore", "reply-audit-browser"):
                plan = select(event, {"scripts/" + script + ".mjs"})
                self.assertTrue(plan["exchange"] and plan["return_first"])
                self.assertFalse(plan["runtime"] or plan["workspace"])
            scoped = select(event, {"scripts/workspace-action-browser.mjs", "docs/STATUS.md"})
            self.assertTrue(scoped["workspace"])
            self.assertFalse(scoped["exchange"] or scoped["runtime"])
            for script in ("employee-browser", "signed-employee-browser", "employee-audit", "operator-lab", "lab-db", "phone-layout"):
                self.assertTrue(select(event, {"scripts/" + script + ".mjs"})["runtime"])
        for path in (".github/workflows/validate.yml", "scripts/ci_scope.py"):
            launch = select("pull_request", {path})
            self.assertTrue(launch["runtime"] and launch["workspace"] and launch["return_first"])
        regular = select("pull_request", {"packages/db/src/LocalClaims.ts"})
        self.assertTrue(regular["exchange"])
        self.assertFalse(regular["return_first"] or regular["workspace"])
        plan = select("push", {"packages/db/src/LocalClaims.ts"})
        self.assertFalse(plan.pop("workbook"))
        self.assertTrue(all(plan.values()))

    def test_fallback(self):
        for paths in (set(), {"docs/GUIDED_ASSISTANCE.md"}, {"scripts/analysis/instructions.md"},
                      {".github/workflows/validate.yml"}, {"unknown", "docs/STATUS.md"}):
            plan = select("push", paths)
            self.assertEqual(plan.pop("workbook"), not paths or ".github/workflows/validate.yml" in paths)
            self.assertTrue(all(plan.values()))
            self.assertTrue(select("pull_request", paths)["runtime"])
        self.assertTrue(all(select("workflow_dispatch", {"docs/STATUS.md"}).values()))
        self.assertTrue(select("pull_request", set())["reports"])

    def test_stack_and_schema_regressions(self):
        for path in (".github/workflows/validate.yml", "scripts/ci_scope.py", "scripts/ci_scope_test.py"):
            self.assertTrue(all(select("pull_request", {path}).values()), path)
        self.assertTrue(all(select("pull_request", set()).values()))
        for path in ("packages/db/prisma/migrations/added/migration.sql", "packages/db/prisma/schema.prisma",
                     "scripts/lab-db.mjs", "scripts/ci-schema.mjs"):
            plan = select("pull_request", {path})
            for key in ("templates", "restore", "reports", "signed_employee", "browser", "postgres"):
                self.assertTrue(plan[key], (path, key))
            self.assertFalse(plan["full"])
        for path in ("packages/db/src/responseEvidence.ts", "packages/db/src/localLedger.ts",
                     "scripts/recovery.mjs", "scripts/replay-restore.mjs"):
            self.assertTrue(select("pull_request", {path})["restore"])
        self.assertFalse(select("pull_request", {"apps/web/src/Queue.tsx"})["restore"])
        self.assertFalse(select("pull_request", {"scripts/dispatch-restore.mjs"})["restore"])

    def test_database_setup(self):
        for path in ("scripts/ci-schema.mjs", "scripts/lab-db.mjs"):
            self.assertTrue(select("push", {path})["full"])
            self.assertTrue(select("pull_request", {path})["runtime"])
        self.assertFalse(select("pull_request", {"scripts/managed-processing.mjs"})["runtime"])

    def test_posting(self):
        for path in ("scripts/posting-followup.mjs", "scripts/ledger-drill.mjs"):
            for event in ("push", "pull_request"):
                plan = select(event, {path})
                self.assertFalse(plan["runtime"])
                self.assertTrue(plan["posting"] and plan["postgres"] and plan["browser"])
        for path in ("packages/db/src/serviceDesk.ts", "apps/web/src/CsvDownload.tsx"):
            plan = select("pull_request", {path})
            self.assertTrue(plan["posting"] and plan["runtime"])
        self.assertFalse(select("pull_request", {"apps/web/src/Queue.tsx"})["posting"])

    def test_browser_drills_have_executable_steps(self):
        workflow = (Path(__file__).resolve().parents[1] / ".github/workflows/validate.yml").read_text()
        for path, key in DRILLS.items():
            if key == "exchange":
                self.assertIn("npm run test:exchange", workflow)
                continue
            if path == "scripts/posting-followup.mjs":
                self.assertIn("./posting-followup.mjs", Path(__file__).with_name("ledger-drill.mjs").read_text())
                path = "scripts/ledger-drill.mjs"
            for event in ("push", "pull_request"):
                checks = select(event, {path, "docs/STATUS.md"})
                self.assertFalse(checks["runtime"] or checks["full"])
                self.assertTrue(checks[key])
            block = "steps.scope.outputs." + key + " == 'true'\n        run: "
            if key == "prior":
                launcher = Path(__file__).with_name("isolated-operations.mjs").read_text()
                self.assertIn("./prior-browser.mjs", launcher)
                self.assertIn("await verifyPriorClaims(store, db)", launcher)
                path = "scripts/isolated-operations.mjs --prior-only"
            self.assertTrue(any(path in line.splitlines()[0] for line in workflow.split(block)[1:]), path)
        mixed = select("pull_request", {"scripts/plan-approval-drill.mjs", "apps/api/src/server.ts"})
        self.assertTrue(mixed["runtime"] and mixed["plans"])
        self.assertTrue(select("pull_request", {"scripts/control-browser.mjs"})["runtime"])

    def test_regression_selection(self):
        for path in ("apps/web/src/ClaimAudit.tsx", "apps/web/src/DemoResolution.tsx",
                     "packages/contracts/src/preview.ts", "scripts/operations-browser.mjs"):
            plan = select("pull_request", {path})
            self.assertTrue(plan["runtime"] and plan["provider_audit"])
            self.assertFalse(plan["full"])
        self.assertFalse(select("pull_request", {"apps/web/src/Queue.tsx"})["provider_audit"])
        self.assertTrue(select("pull_request", {"scripts/certification-drill.mjs"})["templates"])
        self.assertTrue(select("pull_request", {"scripts/registered-report-browser.mjs"})["reports"])

    def test_signed_employee_handoff(self):
        for path in ("scripts/signed-employee-browser.mjs", "scripts/operator-lab.mjs",
                     "apps/web/src/main.tsx", "apps/web/src/EmployeeSession.tsx",
                     "apps/web/src/Operations.tsx", "packages/contracts/src/operations.ts",
                     "apps/api/src/employeeAccess.ts", ".github/workflows/validate.yml",
                     "scripts/ci_scope.py"):
            plan = select("pull_request", {path, "docs/STATUS.md"})
            self.assertTrue(plan["signed_employee"] and plan["browser"] and plan["postgres"])
            self.assertEqual(plan["full"], path in {".github/workflows/validate.yml", "scripts/ci_scope.py"})
        unrelated = {"packages/domain/src/adjustment.ts"}
        self.assertFalse(select("pull_request", unrelated)["signed_employee"])
        self.assertTrue(select("push", unrelated)["signed_employee"])
        self.assertTrue(select("workflow_dispatch", set())["signed_employee"])
        self.assertFalse(select("push", {"docs/STATUS.md"})["signed_employee"])

    def test_ledger_evidence(self):
        for path in ("packages/db/src/localLedger.ts",
                     "packages/db/prisma/migrations/20261222000100_funding_evidence/migration.sql"):
            plan = select("pull_request", {path})
            self.assertTrue(plan["batch_funding"] and plan["posting"])

    def test_batch_funding(self):
        for path in ("scripts/finance-enrolled.mjs", "packages/db/src/paymentSetup.ts",
                     "packages/db/src/paymentRuntime.ts", "packages/contracts/src/paymentSetup.ts",
                     "scripts/finance-selection.mjs", "scripts/finance-selection-browser.mjs",
                     "packages/db/src/financeSelection.ts", "packages/domain/src/financeRun.ts",
                     "apps/web/src/FinanceSelection.tsx", "apps/web/src/financeSelection.css",
                     "scripts/batch-shortfall.mjs", "apps/web/src/Operations.tsx",
                     "packages/db/src/LocalClaims.ts", "packages/domain/src/funding.ts"):
            plan = select("pull_request", {path})
            self.assertTrue(plan["batch_funding"] and plan["browser"] and plan["postgres"])
        self.assertFalse(select("pull_request", {"apps/web/src/Queue.tsx"})["batch_funding"])

    def test_reports(self):
        for path in ("apps/api/src/employeeAccess.ts", "apps/web/src/SomeReport.tsx",
                     "apps/web/src/AmountAlerts.tsx", "apps/web/src/operations.css",
                     "apps/web/src/CsvDownload.tsx", "apps/api/src/dailyPdf.ts",
                     "scripts/operations-browser.mjs", "scripts/daily-report-controls.mjs",
                     "apps/web/src/QueueAging.tsx", "scripts/registered-report-browser.mjs"):
            self.assertTrue(select("pull_request", {path})["reports"])


if __name__ == "__main__":
    unittest.main()
