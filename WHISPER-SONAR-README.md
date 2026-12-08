# Whisper Sonar / Echo Sketch

This update turns `/whisper/` into a one-button sonar toy.

## Main ideas

- One main button only: `SCAN` / `STOP`
- Keep the UI product-like, not lab-like
- Prefer the 18–20 kHz region because earlier findings showed it was the most reliable
- Stay honest: if calibration fails, stop instead of painting fake data
- Paint a dotted reflectivity sketch rather than pretending to show an exact picture

## Files added / replaced

- `public/whisper/index.html`
- `public/whisper/sonar-app.mjs`
- `public/whisper/sonar-core.mjs`
- `public/whisper/sonar-capture-processor.js`
- `tests/whisper-sonar.test.mjs`

## Notes

This is a practical prototype, not a validated instrument.
If the pulses are audible or uncomfortable, stop immediately.
