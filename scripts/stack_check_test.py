import unittest
from stack_check import WORKFLOW, problems


class StackCheck(unittest.TestCase):
    def setUp(self):
        self.candidate = dict(head_sha="tip", event="pull_request", path=WORKFLOW, conclusion="success")
        self.main = dict(head_sha="main", head_branch="main", event="push", path=WORKFLOW, conclusion="success")
        self.proof = dict(name="Full validation tree abc", conclusion="success")

    def errors(self, merged="abc"):
        return problems("tip", "abc", merged, self.candidate, [self.proof], "main", self.main)

    def test_exact_tree(self):
        self.assertEqual(self.errors(), [])
        self.candidate.update(event="workflow_dispatch")
        self.assertEqual(self.errors(), [])

    def test_changed_merge_or_wrong_proof(self):
        self.assertTrue(self.errors("changed"))
        self.proof.update(name="Full validation tree other")
        self.assertTrue(self.errors())
        self.proof.update(name="Full validation tree abc", conclusion="skipped")
        self.assertTrue(self.errors())

    def test_failed_pending_stale_or_missing_run(self):
        for run in (self.candidate, self.main):
            original = run.copy()
            for change in (dict(conclusion="failure"), dict(conclusion=None),
                           dict(head_sha="old"), dict(path="other"), dict(event="schedule")):
                run.update(change)
                self.assertTrue(self.errors())
                run.update(original)
            run.clear()
            self.assertTrue(self.errors())
            run.update(original)


if __name__ == "__main__":
    unittest.main()
