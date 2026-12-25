"""Read-only check of a stack tip, its tested tree and the current main run."""
import json
import subprocess
import sys

REPO = "Rezilient-Health/rez-claims"
WORKFLOW = ".github/workflows/validate.yml"


def command(*args):
    return subprocess.check_output(args, text=True).strip()


def api(path):
    return json.loads(command("gh", "api", f"repos/{REPO}/{path}"))


def problems(head, tree, merged, candidate, steps, main, baseline):
    errors = []
    if merged != tree:
        errors.append("The proposed merge differs from the tested tree. Update the branch.")
    if (candidate.get("head_sha") != head or candidate.get("path") != WORKFLOW or
            candidate.get("event") not in ("pull_request", "workflow_dispatch") or
            candidate.get("conclusion") != "success"):
        errors.append("The branch needs a successful validation at its current head.")
    if not any(s["name"] == "Full validation tree " + tree and s["conclusion"] == "success"
               for s in steps):
        errors.append("Full validation missing for this tree. Run Validate framework on the stack tip.")
    if (baseline.get("head_sha") != main or baseline.get("head_branch") != "main" or
            baseline.get("event") != "push" or baseline.get("path") != WORKFLOW or
            baseline.get("conclusion") != "success"):
        errors.append("Main validation is missing, pending or failed. Stop routine merges.")
    return errors


def check():
    if command("git", "status", "--porcelain"):
        raise ValueError("Check the committed stack from a clean checkout.")
    head = command("git", "rev-parse", "HEAD")
    tree = command("git", "rev-parse", "HEAD^{tree}")
    branch = command("git", "symbolic-ref", "--short", "HEAD")
    main = api("commits/main")["sha"]
    merged = command("git", "merge-tree", "--write-tree", main, head)
    tip = json.loads(command("gh", "pr", "view", branch, "--repo", REPO,
                             "--json", "state,headRefOid,isCrossRepository,number"))
    if tip["state"] != "OPEN" or tip["headRefOid"] != head or tip["isCrossRepository"]:
        raise ValueError("Expected an open repository PR at the local commit.")
    def runs(sha):
        return api(f"actions/workflows/validate.yml/runs?head_sha={sha}&per_page=100")["workflow_runs"]
    candidates = [r for r in runs(head) if r["head_branch"] == branch and
                  (r["event"] == "workflow_dispatch" or
                   (r["event"] == "pull_request" and
                    any(p["number"] == tip["number"] for p in r["pull_requests"])))]
    candidate = max(candidates, key=lambda r: r["id"], default={})
    baseline = max((r for r in runs(main) if r["event"] == "push" and r["head_branch"] == "main"),
                   key=lambda r: r["id"], default={})
    steps = []
    if candidate:
        jobs = api(f"actions/runs/{candidate['id']}/jobs")["jobs"]
        steps = [s for j in jobs if j["name"] == "check" for s in j["steps"]]
    for name, run in (("Candidate", candidate), ("Main", baseline)):
        print(name, run.get("html_url", "missing"), run.get("conclusion") or "unverified")
    errors = problems(head, tree, merged, candidate, steps, main, baseline)
    if not any(r["event"] == "pull_request" for r in candidates):
        errors.append("Missing PR validation.")
    elif max((r for r in candidates if r["event"] == "pull_request"), key=lambda r:r["id"])["conclusion"] != "success":
        errors.append("PR validation is pending or failed.")
    if api("commits/main")["sha"] != main:
        errors.append("Main moved during verification. Fetch and check again.")
    for error in errors:
        print(error)
    return int(bool(errors))


if __name__ == "__main__":
    try:
        sys.exit(check())
    except (subprocess.CalledProcessError, ValueError, KeyError, OSError) as error:
        sys.exit(f"Cannot verify stack. Check Git history and GitHub access. {error}")
