# Validation of this source package

The source package was checked with Node.js 24 on the original Mac. Core scoring tests and CLI normalization, preview, resume bounds, duplicate detection and privacy checks passed. The four frozen scorer files match the recorded snapshot exactly. No real submissions were used in the tests.

The browser and dashboard checks use fictional local pages and a mock model. The batch smoke test uses a synthetic searchable PDF and HTML prototype to verify source preparation, eight criterion calls, export, missing-field logging and row boundaries.

## Known native OCR issue on the original Mac

The full video integration test did not pass during this packaging run. AVFoundation decoded all four frames from the bundled silent H.264 fixture, but Vision returned empty text after a long delay. The normal per-file timeout was reached in the full test. A CPU-only diagnostic also returned empty text, so that diagnostic change was not shipped and the original scorer was retained.

This is an unresolved local text-recognition issue. It does not justify a zero score and must not be represented as proof that a participant's video is broken. Previously saved scorecards are not modified by these checks.

Before assigning video batches to a teammate, run `npm run test:integration` on that Mac and inspect the real pilot's saved frame text. If the OCR test fails or the frame text is empty, stop automated video scoring on that machine and investigate its macOS/Vision environment. Browser DOM evidence and searchable PDFs use separate extraction paths, but still need the normal pilot and evidence review.

`npm run test:smoke` exercises the verified application paths without claiming that native video OCR is working. No test invokes a paid AI API or model inference.
