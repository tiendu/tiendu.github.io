# Whisper Audio Lab 0.1.3

The default `/whisper/` page is now a passive, local-first audio instrument. No modem, sonar pulses, playback, server, calibration, or simulated readings are needed. The earlier Echo Sketch is unchanged at `sonar.html`; all other experiment sources are retained at their original URLs, but hidden from the homepage and excluded from the default offline cache. Legacy pages require an online connection; some emit sound.

## Use

Open the page over HTTPS (or localhost). Tap SCAN and grant microphone permission. The application requests mono input without echo cancellation, noise suppression or AGC; the browser may not honor every request. Audio goes through a native Web Audio analyser and an explicitly zero-gain output. STOP cancels the analysis loop without taking another frame or repainting the charts, closes the context, and stops all microphone tracks, even if permission is still pending. The page also stops on tab hide, interruption, navigation or device change. A new scan clears the old readings. No automatic start.

- Spectrum: 8192-point native Web Audio FFT (Blackman window), no analyser smoothing, 48-column, 24-row LED matrix and blue session peak markers. Frequency is logarithmic; display buckets retain the highest FFT-bin value, using the nearest available bin in narrower-than-bin buckets. Fixed display scale −110 to −30 dBFS, with green, lime, orange, red and pink rows; higher values saturate visually but remain unchanged in JSON and measurements. No automatic gain or normalization. Not a calibrated FFT amplitude or SPL instrument.
- Waveform (in diagnostics): most recent 20 ms of the analyser time-domain buffer, normalized digital amplitude. RMS uses the full current analyser buffer. Not a recording.
- Spectrogram: newest row at top, 256 logarithmic buckets and up to 120 snapshots, nominally one every 100 ms. Elapsed timestamps are retained because browser scheduling is not exact. Muted phosphor colors use the same fixed display scale; old rows fade by up to 18% toward the background (display only). STOP freezes the last history with no time-driven fade.
- Sound Atlas: six original 16×16 pixel sprites and compact reference ranges, react to the strongest captured FFT bin within each reference hearing band; no frequency slider. Three illustrative moods use fixed digital thresholds (-85 and -55 dBFS) with 4 dB hysteresis, not biological sensitivity. Each sprite has a frame-driven pixel motion; a jellyfish mascot reacts to overall digital RMS. STOP freezes all sprite frames; reduced-motion users get static sprites. The note reports the AudioContext Nyquist limit. The initial example spectrum axis is 10 Hz–24 kHz, with no data. No claim about actual microphone sensitivity, usable analog bandwidth, or detection beyond Nyquist.
- Save PNG exports the three charts and measurement context. Export JSON contains last and peak-hold FFT bins, bounded timestamped spectrogram rows, and capture settings. No raw PCM, device IDs, audio upload, or permanent storage. Nonfinite FFT values are `null`.

Hearing range data: [LSU comparative hearing ranges](https://www.cfr.lsu.edu/vetmed/deafness/hearingrange.php) and [human hearing reference](https://www.ncbi.nlm.nih.gov/books/NBK20366/). These are approximate comparison ranges, not audiograms, hearing tests, or evidence of animal perception of the current signal. The bat row is a broad example; beluga measurements are underwater.

## Check

```sh
node --test tests/whisper-audio-lab.test.mjs
node --test tests/whisper-sonar.test.mjs tests/whisper-hardware-lab.test.mjs
```

On a phone or laptop: check that the page starts without microphone permission, start a scan, speak or observe an existing environmental sound, observe the strongest bin and zoo reactions, stop, and confirm the OS microphone indicator disappears. Start again, switch tabs, and confirm capture stops. Check JSON and PNG export. Test offline after the new service worker has installed all its assets. Existing clients may initially receive a cached version: reopen/reload after the service worker updates. The new cache version is `audio-lab-013` and the new asset build is `audio013`.
