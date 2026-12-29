# Jury Desk Scorer

Run the deck and prototype screening pipeline locally with Ollama and Qwen 3 1.7B. Import Tally submissions through the dashboard, or run resumable CSV batches and merge teammates' scores.

**Start with [the setup guide](docs/SETUP.md).** The current PDF/video extractor requires **macOS**. Node.js 24, Python 3.11+, Xcode Command Line Tools, Ollama and Chromium are required. LibreOffice adds PPTX/DOCX support. This repository contains source and synthetic test fixtures; competition submissions, results, signed links and credentials are excluded.

## Quick start

After installing the prerequisites:

```sh
npm ci
npx playwright install chromium
python3 -m venv .venv
.venv/bin/python3 -m pip install -r requirements.txt
cp .env.example .env
```

Terminal 1:

```sh
npm run ollama
```

Terminal 2, once per machine:

```sh
OLLAMA_HOST=127.0.0.1:11435 ollama pull qwen3:1.7b
npm run doctor
```

Choose one workflow:

```sh
# Local dashboard, starting with its queue paused:
npm start

# Or a CSV batch, stopping at the assigned inclusive row boundary:
npm run batch -- --csv "/path/submissions.csv" --batch alice-001 --from-row 2 --to-row 201 --target 50
```

The dashboard opens at <http://127.0.0.1:8787>. It uses a separate queue and data store from command-line batches. Both supported launchers use local scoring without a paid API key. Keep the Ollama terminal open until judging is stopped.

## Commands

| Command | Purpose |
|---|---|
| `npm run doctor` | Check dependencies, frozen scorer files and the local model |
| `npm start` | Local-only dashboard, initially paused |
| `npm run batch -- --help` | CSV options, resume and preview |
| `npm run batch -- --resume alice-001` | Resume saved work using its original source/profile |
| `npm run merge -- --runs alice-001,bob-001` | Combine compatible batches into a ranked CSV |
| `npm test` | Scoring and command-line unit tests; no model inference |
| `npm run test:smoke` | Synthetic dashboard/browser and searchable-PDF/HTML batch checks |
| `npm run test:integration` | Synthetic browser, dashboard and macOS media tests with a mock model |
| `npm run check:privacy` | Check Git's staged/tracked files for private data patterns |
| `npm run demo` | Fictional dashboard demonstration, no AI API calls |

## Scoring method

The eight 0–5 ratings use the existing **70-point business / 30-point prototype** split:

| Business criterion | Weight | Prototype criterion | Weight |
|---|---:|---|---:|
| Campus insight | 18 | Demo alignment | 10 |
| Solution and ecosystem fit | 15 | Demonstrated journey | 12 |
| Proposed journey | 10 | Feasibility and relevant MCP usage | 8 |
| Business impact | 12 | | |
| Pilot and scale | 15 | | |

`local-scoring.mjs`, `ollama.mjs`, `browser.mjs` and `rubric.json` are preserved byte-for-byte from the scoring snapshot. Their checksums are in [the frozen profile](docs/scoring-profile.json). The batch adapter adds portable paths, input conversion, bounded row ranges and checkpointed work.

The local scorer evaluates the first five slides and four sampled video-frame texts, or bounded read-only browser evidence. It keeps exact excerpts and criterion audits. Equal ratings are allowed: there is no artificial score spreading. Missing material, inaccessible prototypes and repeated citation failures remain unscored.

Scores are **provisional screening results**. Audio, visual details outside extracted text, research authenticity, off-frame transitions and actual external API execution are not established by this pipeline. Keep the model, model digest, context, source CSV and rubric consistent across a judging round. Identical settings do not replace calibration against jury-reviewed examples.

See [team workflow](docs/TEAM_WORKFLOW.md) for row assignments, merging and review holds, and [architecture](docs/ARCHITECTURE.md) for the code layout.

**Native video OCR needs a machine check.** During packaging, frame decoding worked but macOS Vision returned empty text on the original Mac. Run the full integration test and a real pilot before delegating video scoring. The issue and verified scope are recorded in [validation notes](docs/VALIDATION.md); the original grading code was retained.

## Data location

- Dashboard: `.jury/dashboard/`
- Batch sources, material, caches and results: `.jury/runs/<batch>/`
- Merged ranked scores: `.jury/merged/ranked-scores.csv`

These folders are ignored by Git. Share the code repository with teammates; distribute participant data separately through your approved channel. Each teammate needs authorized access to their submitted links. Adding a teammate to GitHub does not grant Drive/Figma access or import the existing competition results.

The legacy provider adapter is retained in `engine.mjs`; the supported `npm start` and batch commands are local-only. No Gemini key, cloud-scoring fallback or hosted database is needed for these commands.
