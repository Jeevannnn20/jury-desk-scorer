# Divide work across the team

1. Keep one unchanged source CSV export. Give each teammate authorized access to their assigned files through the competition's approved process. The repository does not include the export or existing scores.
2. Freeze `rubric.json`, the four scorer files in `scoring-profile.json`, the local model and its context for the round. Use the same Ollama version where possible. Run a small common calibration set before splitting the work.
3. Assign non-overlapping inclusive CSV row ranges. Example: Alice rows 2–201, Bob rows 202–401. Preserve the header and the full original export on each machine so row numbers remain comparable. Do not cut each assignment into a renumbered CSV unless everyone explicitly switches to ID-based assignments.
4. Give every run a unique name, such as `alice-001` and `bob-001`. `--target 50` fills completed scorecards only within the assigned row boundary. It never extends into the next teammate's rows.
5. Each teammate runs a single worker and reviews `skip-log.csv` separately. Missing material is not a score of zero. A failed load is not proof the participant's prototype is broken. A scope flag is not an automatic rejection.

## Combine completed scores

Copy the relevant private run folders into the lead judge's `.jury/runs/` using your approved data-sharing method. Preserve folder names and all relative paths. This transfer includes submission URLs and local evidence; it is separate from sharing the code on GitHub.

```sh
npm run merge -- --runs alice-001,bob-001
```

The ranked CSV is saved at `.jury/merged/ranked-scores.csv`. It includes all numeric scorecards, their eight ratings, run names and source CSV rows. Identical duplicate IDs are counted once. Conflicting ratings/evidence fingerprints, source exports or model profiles stop the merge instead of silently choosing the higher score.

The command-line merge does not import dashboard SQLite queues. Export dashboard scores separately and reconcile their stable submission IDs before combining workflows.

## Jury review

Check research claims, unsupported financial targets, simulation/API boundaries and deck/demo mismatches. The scorer samples text rather than evaluating a complete audiovisual walkthrough. Keep unscored holds in a separate work queue until their access or evidence problem is resolved. Record final jury decisions separately from these provisional ratings.

The college column in a source export, when present, remains metadata. If the original form has no institute field, use a separate authorized registration source or explicit deck affiliation. Do not infer an institute from a generic team name, a cited research campus or a proposed pilot site.

## Share code without participant data

`.jury/`, `.env`, databases, CSV exports and media are ignored by Git. Enable the local commit check:

```sh
git config core.hooksPath .githooks
npm run check:privacy
```

The bundled ZIP under `benchmark/` is a synthetic test fixture and is the only intentional media archive in the repository. Retain `public/*-LICENSE` when redistributing its vendored assets.
