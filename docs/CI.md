# Claims validation · RP-1720

The required `check` job runs on every PR and every push to main. The job summary lists the selected checks. Manual dispatch always exercises the complete suite. Only superseded runs of the same PR are cancelled. Main commits retain independent results.

## Before merging a stack

1. Fetch origin and check out the clean, published branch at the top of the proposed stack. Check that the constituent PRs have passed their required checks.
2. Run `python3 -B scripts/stack_check.py`. The command reads GitHub and computes the proposed merge tree locally. It never merges or starts Actions.
3. If full validation is missing, run `gh workflow run validate.yml --ref "$(git branch --show-current)"` once on that branch. Wait for completion and repeat the check. Workflow or selector changes already trigger full PR validation. Reuse that result when the tree matches.
4. Stop routine merges on a failed, pending or missing main check. For a broken baseline, identify the failing run, reproduce it and have the repository owner review a fully tested repair. Verify the resulting main push before resuming. The check is advisory and cannot enforce GitHub branch protection.
5. Recheck after changes to main or the candidate. A successful stack tip covers its exact tree only. A smaller prefix may contain an intermediate failure. Keep each main push result and inspect the first failing step before further merges.

Schema and migration changes exercise EDI templates, signed employee sessions, reporting and restore on PRs. Evidence and ledger changes run the restore suite. Its dispatch drill runs once. An unavailable comparison selects all checks. A failed assertion remains a failure.

## Choosing checks

| Change | Checks |
| --- | --- |
| Listed progress documents, including README prose with the same workflow source | Scope selection tests, lane order, 77 ticket mappings and 24 acceptance packages. No dependency installation or containers. |
| Unit tests for workspaces covered by npm test, generated scenario inventory, offline release packet scripts and tests | Build, workflow coverage, tests, smoke and Compose configuration. |
| Private workbook staging script or its regression test alone | Generate synthetic workbooks and test staging in an isolated Python environment. Mixed changes retain their other checks. |
| Workflow diagrams, catalog, approvals | Core checks plus local PostgreSQL, Chromium and role-restricted workflow rendering. |
| Listed standalone Demo, service alert, ledger and posting or managed Finance drills | Core checks plus the relevant browser tests. Only database-backed drills need PostgreSQL. |
| Prior comparison drill alone | Core checks and an isolated browser with PostgreSQL. The comparison check also runs on changes to comparison records, history validation, comparison screens or their launcher, plus full runtime checks. |
| Signed employee handoff, test issuer, employee access, web session, app entry, Operations screen or workspace contract | Include the signed mobile handoff on the PR and on full runs. Verify a fresh session response at the test gateway, the workspace actually used by the browser, prior workspace rejection, revocation and offline expiry. |
| Workspace action or evidence browser drill only | Core plus both mobile workspace checks on disposable PostgreSQL with their own web servers. The employee session and audit scripts need the app on port 4311 and retain broad validation. |
| API exchange drill, reply audit browser or reply restore only | Core plus both 835 event orders on disposable PostgreSQL and Chromium. |
| Application, shared logic, migration, model instructions, CI, unrecognized paths or unavailable comparison | Broad PR regression. Main runs the full suite. Employee session and report changes also run report drills on PRs. |

The bank restore drill runs on PRs that change the bank connector, dispatch evidence, claim command handler, review timeline, API server, employee test gateway, sample report contract or calculation, or CI selector. The drill verifies that a restored session can download only its permitted preview with matching scope and version references. A change to the drill alone requires PostgreSQL and core checks without Chromium. Full validation runs it once inside the restore suite.

The batch funding drill runs on changes to Operations, funding and reservation controls, its test fixture or CI selection, and in full validation. It checks an empty test account, rollback, stale confirmations, replenishment and separate reservation. Run it locally after building with `node scripts/batch-shortfall.mjs`.

Changes combine. A runtime change takes precedence over a smaller category. Use the base SHA of the proposed merge and the previous tip of the full push. Compare both names of a rename. If a multi-commit push is deeper than the shallow checkout, keep broad checks. Do not skip a whole workflow using path exclusions because that would omit the required result.

## Cost review · December 21, 2026

- [PR #105](https://github.com/Rezilient-Health/rez-claims/actions/runs/50914393217) ran for 14m 39s. The phone test used 150s, image build and startup 112s, core checks 95s and exchange recovery 78s.
- [Main after #51](https://github.com/Rezilient-Health/rez-claims/actions/runs/50856076468) ran for 29m 01s. Phone tests used 149s, Operations browser checks 132s, container startup 109s and return-first exchange 103s. The latter tests a different event order. Both orders must stay covered.
- Three of 64 first-parent changes from `0de1bfb` through `3dd630e` qualified for editorial checks. Most changes touched runtime code. Group a coherent implementation, its tests, diagram and handoff into one reviewable PR where possible. Avoid one push per draft revision.
- All three phone sizes use independent preview directories, intercepted requests and browser contexts on the same runner. Every width must pass. On the same development machine the isolated browser drill took 111.12s serially and 39.88s concurrently, a 64% reduction for this drill. Wall time varies by runner.

- [PR #114](https://github.com/Rezilient-Health/rez-claims/actions/runs/50921490703) passed in 11m 44s. The phone step took 59s compared with 151s on [PR #113](https://github.com/Rezilient-Health/rez-claims/actions/runs/50920166600). These two runs show a 61% drop for that step. Runner variability and other work can change the overall result.

In a December 21 sample of the latest 25 successful branch runs and 25 successful main runs through 23:18 UTC starts, median elapsed times were 12m 49s and 30m 09s respectively. These start-to-update intervals can include queue time. Use billing records for invoiced minutes. The sample predates most of the selector changes. Keep full results for every runtime merge and combine closely related changes before opening a PR.

## Independent 835 checks

The reply-first and return-first checks each create their own databases, archives, employee sessions, loopback endpoints and browser contexts. Run both on a single runner when the full suite, exchange drills or validation configuration change. Collect both exit codes before teardown. A failure of either blocks the job. Regular application PRs continue to run reply-first checks. Every runtime merge still verifies both orders.

On the local PostgreSQL browser drill the two orders ran in 107.23 seconds sequentially and 77.89 seconds together (27% faster). This is a single local comparison. Verify the grouped step in Actions separately. For a baseline, [main after #107](https://github.com/Rezilient-Health/rez-claims/actions/runs/50925735661) spent 73 and 91 seconds on the two steps.

## Maintenance

Run `python3 -B scripts/ci_scope_test.py` after editing the selector. The posting drill runs once on relevant Finance changes, including the shared CSV control, and on full validation. Standalone edits to its scripts exercise the ledger, browser and restore without starting the application stack. Keep new inputs on broad validation until their consumers are known. Never put commands from a diff directly into a shell. Use `npm run check` before `node scripts/local-smoke.mjs` so workspace output is current. The standalone `npm run local:smoke` still builds its own prerequisites.

For failures, inspect the first failing command on the exact head. Fix it locally, retain the regression assertion and verify the replacement run. Check the resulting merge SHA separately. Record pending and superseded runs separately from failures on current code.

### Browser installation and isolated test changes

The Playwright scripts launch headless Chromium. Install the pinned headless shell once per browser job. Launch it, measure a button and capture it before running the drills. If this probe fails, install the OS dependencies and require the same probe to pass. This avoids package mirror delays on runners that already support Chromium. If a test needs a headed session, a Chrome channel or another browser engine, update installation before introducing that test.

Edits limited to the route, schedule, plan and benefits, EDI template or bank review drills select their own group plus the core checks and disposable PostgreSQL. Each group serves its own web app. The selector tests verify that each group has a matching workflow step. Editing a shared harness still triggers broad coverage. A PR changing both a drill and application code runs both the selected group and the regular runtime checks.

[PR #122](https://github.com/Rezilient-Health/rez-claims/actions/runs/50933089952) spent 114 seconds building and starting the application stack and 30 seconds installing browser dependencies. Only isolated changes can skip the stack. Keep runtime image builds, container health and permission checks for application changes. Hosted time saved varies with the change mix.

## Database setup and remaining cost

The [#118 hosted job](https://github.com/Rezilient-Health/rez-claims/actions/runs/50928323768) passed both exchange orders in 123 seconds together, compared with 164 seconds across the two earlier steps. The [main job after #115](https://github.com/Rezilient-Health/rez-claims/actions/runs/50926339925) still spent 132 seconds on Operations, 109 on image build and startup, and 105 on recovery handoff. These cover different risks. The Operations test also changes shared application state across steps. Keep its ordering and the independent container build and restore checks.

Repeated database setup is shared only inside a broad job. After the integration tests exercise migrations, create a separate empty PostgreSQL database, deploy the checkout's migrations and disable direct connections. Before enabling copies, verify two concurrent clones have matching migration histories, neither sees a sibling's writes and a restore target starts empty. The job fails if the template is missing or accessible. Each drill retains its own database, archive directory, transactions and cleanup. Compose teardown removes the source with the job volume. No data or schema is cached across jobs.

The job sets `CLAIMS_CI_SCHEMA_PORT` for subsequent steps on its disposable port only. Ordinary development, isolated drills and other ports keep direct migration. Unmigrated restore targets and explicit upgrade checks bypass the optimization. On local PostgreSQL 16, six fresh databases and a read took 6.36 seconds with repeated deployment. A second run took 1.04 seconds for one deployment, 0.83 for isolation checks and 1.15 for six copies and reads. These figures exclude server startup and do not estimate billed minutes.

### Provider evidence and report navigation

PRs that touch provider evidence or the Operations browser drill replay the provider request, rejection and confirmation. Run `CI=true node scripts/isolated-operations.mjs --provider-audit` after building to check the saved evidence against the original comparison. Main runs this once as part of the complete Operations drill. Preserve the exact text comparison for both decisions. Version one evidence predates clinician support.

The registered report browser uses a disposable API behind the preview proxy. Browser navigation can cancel obsolete reads without leaving a detached Playwright request. Keep the explicit fault injections and all download, recovery and revocation checks. Changes to certification and EDI settings run the template drill on the PR as well.
