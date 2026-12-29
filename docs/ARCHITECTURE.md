# Code map

| File | Responsibility |
|---|---|
| `local-scoring.mjs` | Criterion anchors, exact-excerpt checks, conservative evidence ceilings and execution-plan checklist |
| `rubric.json` | Competition brief and eight criterion weights |
| `ollama.mjs` | Loopback-only model calls, streaming timeouts, metrics and macOS extractor compilation |
| `local-media.swift` | PDF text/OCR and four sampled video frames |
| `browser.mjs`, `safe.mjs` | Restricted read-only browser evidence and public HTTPS downloads |
| `scripts/batch.mjs` | Source normalization, assigned row bounds, run lock, profile and resume |
| `scripts/worker.mjs` | Sequential material preparation, eight-criterion scoring, exact-request cache and checkpoints |
| `scripts/helpers/` | Original-file download and local document conversion; no participant project code execution |
| `scripts/finalize-run.mjs` | Weighted-total, evidence and ID checks, CSV/audit exports |
| `scripts/merge.mjs` | Compatible-run merge and duplicate/conflict detection |
| `local-dashboard.mjs`, `server.mjs`, `public/` | Local admin UI and SQLite queue |

The copied scorer modules retain the exact original SHA-256 checksums recorded in `scoring-profile.json`. Input adapters were made portable; they do not award points for identity or college metadata. Any identity visible in a submitted slide remains in that slide's extracted text, so calibration should still check for bias.

The batch process has no paid-provider fallback. A legacy Gemini adapter remains in `engine.mjs` for the original dashboard code and mocked tests; `npm start` locks its session to local scoring and rejects cloud-provider/key configuration. Run the documented entry points.

Evidence and model outputs stay in `.jury/`, including screenshots, frame text and exact supporting excerpts. Internal model thinking is discarded by the stream reader. The report contains criterion evidence and public model answers only.

No video audio is scored. Original images may be converted to a one-page PDF for OCR, existing Office documents may be converted to PDF, and an archive is used only when it identifies a unique existing supported document. No missing slides, features or protected material are reconstructed.
