# Set up Jury Desk on a teammate's Mac

## 1. Get the code

Clone the private repository after its owner grants you access, or extract the source ZIP into a new folder. Open Terminal and change into that folder. Run every command below from the repository root.

## 2. Install prerequisites

1. Install **Node.js 24**, including npm, from the [official Node.js 24 download page](https://nodejs.org/en/download/archive/v24). If you use nvm, run `nvm install` and `nvm use` in this folder.
2. Install **Python 3.11 or newer** from [Python.org](https://www.python.org/downloads/macos/). Check `python3 --version`.
3. Install **Ollama for macOS** from [Ollama](https://ollama.com/download/mac). Make sure `ollama --version` works in Terminal.
4. Install Apple's command-line tools:

   ```sh
   xcode-select --install
   ```

   Complete the installer before continuing. If macOS says the tools are already installed, continue.

5. For PPTX, DOCX and similar uploads, install [LibreOffice](https://www.libreoffice.org/download/download-libreoffice/). The default application location is detected automatically. PDF-only batches do not need it.

The media helper uses Apple's PDFKit, Vision and AVFoundation. Windows and Linux cannot currently run that extractor; they can open the exported CSVs. A Mac with more available memory is preferable for sustained batches. The original workflow ran on an 8 GB M2 Mac but experienced memory pressure; do not treat its timing as a promise for another computer.

## 3. Install project dependencies

```sh
node --version
npm ci
npx playwright install chromium
python3 -m venv .venv
.venv/bin/python3 -m pip install -r requirements.txt
cp .env.example .env
```

`node --version` should report `v24...`. Install Chromium again after changing the pinned Playwright version. The official [Playwright browser guide](https://playwright.dev/docs/browsers) explains the version-specific browser downloads.

Keep `.env` private. You do not need an AI API key. `JURY_PYTHON` and `SOFFICE_BINARY` can override the Python interpreter and LibreOffice executable if your installations are in different locations.

## 4. Start the local model

In Terminal 1:

```sh
npm run ollama
```

Leave this running. It starts a separate Ollama service on `127.0.0.1:11435` and does not replace a service already running on the usual port 11434. If 11435 is already occupied, use the existing intended local service or stop that service yourself before relaunching; do not start two competing runtimes.

In Terminal 2:

```sh
OLLAMA_HOST=127.0.0.1:11435 ollama pull qwen3:1.7b
npm run doctor
```

Downloading the model needs internet access and disk space. Inference stays on the Mac. The [Ollama CLI reference](https://docs.ollama.com/cli) documents model downloads and the server. The profile requests an 8192-token context, one loaded model, one worker, no context snapshots and a bounded optional prompt cache. Backend support for cache settings can vary with Ollama versions; watch available memory and disk space.

The first media extraction compiles `local-media.swift`; this can take longer than later extractions. `doctor` reports missing dependencies without starting a judging job or uploading submissions.

## 5. Choose dashboard or batch mode

### Dashboard

```sh
npm start
```

Open <http://127.0.0.1:8787>. The queue starts paused and the provider is fixed to local Ollama. Import the Tally CSV, check its column mapping, then resume only the intended entries. A ZIP of authorized local PDFs and H.264 MP4s can be matched by Submission ID. The dashboard importer accepts PDFs and video files; use batch mode for automatic PPTX/DOCX conversion.

The dashboard has its own SQLite queue. It does not automatically import command-line results or share another teammate's database. Keep its `data` directory private and run only one server per dashboard directory.

### Resumable CSV batch

First preview a small range:

```sh
npm run batch -- --csv "/path/submissions.csv" --batch pilot-001 --from-row 2 --to-row 11 --target 3 --dry-run
```

Previewing reads the CSV and saves a private normalized copy; it does not download files or call a model. The first submission is **CSV row 2**, because row 1 is the header. Row boundaries are inclusive.

Run that saved preview:

```sh
npm run batch -- --resume pilot-001
```

Or create a fresh run directly:

```sh
npm run batch -- --csv "/path/submissions.csv" --batch alice-001 --from-row 2 --to-row 201 --target 50
```

The target means **completed numeric scorecards**, not the number of CSV rows inspected. Missing deck/prototype fields are skipped. Access, unreadable evidence and citation failures stay unscored and are logged; later entries fill the target without crossing `--to-row`. If the assigned range is exhausted first, the run ends with its actual completed count and a `source_exhausted` status.

Both Tally's `Upload file here` / `Prototype Submission Link` fields and normalized `Business Case PDF` / `Walkthrough Video` / `Live Prototype URL` fields are recognized. Keep a unique `Submission ID` for every row. The parser strips contact columns from its normalized copy. A supplied College/Institute/Institution field is preserved as metadata; it is not added to the scoring prompt.

Results are in `.jury/runs/alice-001/results/`:

- `report.html`: scorecards, citations and review reasons.
- `scorecard.csv`: the eight ratings and 70/30 totals.
- `skip-log.csv`: missing fields and unscored material/access failures.
- `evidence/` and `scorecards/`: captured evidence and structured results.
- `audit-manifest.json`: source/profile identifiers and checked totals.

Stop with Control-C if needed, then resume with the same batch name. Completed model calls are cached. The last incomplete call may run again. Resume refuses a different source configuration, model or context; do not replace the saved normalized CSV or edit the scoring rules mid-run.

## 6. Check the installation

```sh
npm test
npm run test:smoke
npm run test:integration
```

The tests use fictional evidence and a mock model service, not a paid API or actual model inference. Integration tests open synthetic local browser fixtures and compile the macOS helper. These tests establish the application's mechanics, not jury calibration or access to your private links. Run a small authorized real pilot before a full assignment.

Read [the validation notes](VALIDATION.md). The packaging run found empty video OCR text on the original Mac even though frames decoded. Do not assign automated video judging on a machine until its full OCR integration test and real-pilot frame text pass. The smoke tests cover separate application paths and do not establish video OCR availability.

## Troubleshooting

| Message | Action |
|---|---|
| Cannot reach Ollama | Keep `npm run ollama` running; check port 11435 in `.env` |
| Model missing | Run the explicit `OLLAMA_HOST=... ollama pull qwen3:1.7b` command above |
| Cannot build media helper | Finish `xcode-select --install`, then retry |
| Python/pypdf/Pillow missing | Recreate `.venv` with Python 3.11+ and install `requirements.txt` |
| Office conversion fails | Install LibreOffice or set `SOFFICE_BINARY`; retain the submitted original |
| Figma/Drive requires access | Obtain authorized access or an authorized downloadable walkthrough; do not change submission sharing to force a review |
| Unreadable video | Use an authorized H.264 MP4; keep the original failure unscored |
| Less than 900 MB free | Stop the job and owned model, recover free space without deleting evidence, then resume |
| Existing worker lock after a crash | Confirm that batch's worker has stopped, remove only `.jury/runs/<batch>/worker.lock`, then resume |
| All ratings happen to match | Equal grades are permitted; do not add random variation. Inspect the evidence and anchors |

Do not run multiple model workers on an 8 GB machine. Use the same model/profile and calibrate with the same few cases on every teammate's machine. Runtime metrics depend on memory pressure, file formats, source access and the number of retries.
