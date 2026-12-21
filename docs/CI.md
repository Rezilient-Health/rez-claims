# Claims validation · RP-1720

The required `check` job runs on every PR and every push to main. The job summary lists the selected checks. Manual dispatch always exercises the complete suite. Only superseded runs of the same PR are cancelled. Main commits retain independent results.

## Choosing checks

| Change | Checks |
| --- | --- |
| Listed progress documents, including README prose with the same workflow source | Scope selection tests, lane order, 77 ticket mappings and 24 acceptance packages. No dependency installation or containers. |
| Unit tests for workspaces covered by npm test, generated scenario inventory | Build, workflow coverage, tests, smoke and Compose configuration. |
| Workflow diagrams, catalog, approvals | Core checks plus local PostgreSQL, Chromium and role-restricted workflow rendering. |
| Listed standalone Demo, service alert, ledger and posting or managed Finance drills | Core checks plus the relevant browser tests. Only database-backed drills need PostgreSQL. |
| Application, shared logic, migration, model instructions, CI, unrecognized paths or unavailable comparison | Broad PR regression. Main runs the full suite. Employee session and report changes also run report drills on PRs. |

Changes combine. A runtime change takes precedence over a smaller category. Use the base SHA of the proposed merge and the previous tip of the full push. Compare both names of a rename. If a multi-commit push is deeper than the shallow checkout, keep broad checks. Do not skip a whole workflow using path exclusions because that would omit the required result.

## Cost review · December 21, 2026

- [PR #105](https://github.com/Rezilient-Health/rez-claims/actions/runs/50914393217) ran for 14m 39s. The phone test used 150s, image build and startup 112s, core checks 95s and exchange recovery 78s.
- [Main after #51](https://github.com/Rezilient-Health/rez-claims/actions/runs/50856076468) ran for 29m 01s. Phone tests used 149s, Operations browser checks 132s, container startup 109s and return-first exchange 103s. The latter tests a different event order. Both orders must stay covered.
- Three of 64 first-parent changes from `0de1bfb` through `3dd630e` qualified for editorial checks. Most changes touched runtime code. Group a coherent implementation, its tests, diagram and handoff into one reviewable PR where possible. Avoid one push per draft revision.
- All three phone sizes use independent preview directories, intercepted requests and browser contexts on the same runner. Every width must pass. On the same development machine the isolated browser drill took 111.12s serially and 39.88s concurrently, a 64% reduction for this drill. Wall time varies by runner.

- [PR #114](https://github.com/Rezilient-Health/rez-claims/actions/runs/50921490703) passed in 11m 44s. The phone step took 59s compared with 151s on [PR #113](https://github.com/Rezilient-Health/rez-claims/actions/runs/50920166600). These two runs show a 61% drop for that step. Runner variability and other work can change the overall result.

## Maintenance

Run `python3 -B scripts/ci_scope_test.py` after editing the selector. The posting drill runs once on relevant Finance changes, including the shared CSV control, and on full validation. Standalone edits to its scripts exercise the ledger, browser and restore without starting the application stack. Keep new inputs on broad validation until their consumers are known. Never put commands from a diff directly into a shell. Use `npm run check` before `node scripts/local-smoke.mjs` so workspace output is current. The standalone `npm run local:smoke` still builds its own prerequisites.

For failures, inspect the first failing command on the exact head. Fix it locally, retain the regression assertion and verify the replacement run. Check the resulting merge SHA separately. Record pending and superseded runs separately from failures on current code.
