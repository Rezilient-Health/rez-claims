import unittest
from unittest.mock import patch

from ci_scope import DRILLS, changed, select


class ValidationScope(unittest.TestCase):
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

    def test_changed_diagram(self):
        with patch("ci_scope.git", side_effect=[
            b"README.md\0", b"old", b"new",
        ]):
            plan = select("push", changed("base", "head"))
        for key in ("build", "postgres", "browser", "diagrams"):
            self.assertTrue(plan[key])
        self.assertFalse(plan["runtime"])

    def test_core(self):
        plan = select("push", {"docs/SCENARIO_INVENTORY.md", "packages/domain/tests/a.test.ts"})
        self.assertEqual([k for k, v in plan.items() if v], ["build"])
        self.assertTrue(select("push", {"packages/db/tests/x.postgres.test.ts"})["full"])

    def test_drills(self):
        for path, key in DRILLS.items():
            plan = select("pull_request", {path})
            self.assertTrue(plan[key] and plan["browser"] and plan["build"])
            self.assertEqual(plan["postgres"], key != "demo")
            self.assertFalse(plan["runtime"])
        plan = select("pull_request", set(DRILLS) | {"apps/web/src/main.tsx"})
        self.assertTrue(all(enabled for key, enabled in plan.items() if key != "full"))

    def test_fallback(self):
        for paths in (set(), {"docs/GUIDED_ASSISTANCE.md"}, {"scripts/analysis/instructions.md"},
                      {".github/workflows/validate.yml"}, {"unknown", "docs/STATUS.md"}):
            self.assertTrue(all(select("push", paths).values()))
            self.assertTrue(select("pull_request", paths)["runtime"])
        self.assertTrue(all(select("workflow_dispatch", {"docs/STATUS.md"}).values()))
        self.assertTrue(select("pull_request", set())["reports"])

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

    def test_reports(self):
        for path in ("apps/api/src/employeeAccess.ts", "apps/web/src/SomeReport.tsx",
                     "apps/web/src/QueueAging.tsx", "scripts/registered-report-browser.mjs"):
            self.assertTrue(select("pull_request", {path})["reports"])


if __name__ == "__main__":
    unittest.main()
