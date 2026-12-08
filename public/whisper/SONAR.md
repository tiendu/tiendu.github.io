# Whisper Echo Sketch — 0.1.0

The homepage (`/whisper/`) is now a browser-only experimental acoustic imager.
No dependencies, backend, network transfer, camera, chat protocol or always-on
microphone. The previous distributed chat remains at `link.html`; the research
hub and its experiments are unchanged. The service worker cache is versioned
for the new homepage. Reload after deployment if an older cached chat appears.

## Quick start

Use a recent browser on HTTPS (or localhost), built-in speakers and microphone,
and an appropriate environment where a short scan will not disturb others.
Do not use headphones, Bluetooth or a remote/virtual audio route. Keep normal
system volume; digital gain defaults to 0.5%. Click Scan to grant permission and
run a finite probe. Stop or hide the page to release audio immediately. If you
hear clicks, tones, distortion or feel discomfort, stop and do not continue.
Ultrasonic carrier choice is not proof of inaudibility or safety, particularly
for young listeners or animals. The audible-band guard is a conservative
microphone-relative heuristic and can also react to ordinary ambient sounds.
It cannot certify SPL or rule out leakage.

### At rest (Mac/laptop)

* Put the device on a stable surface. Scan with nothing moving nearby.
* Put a large, flat object (e.g. cardboard box) around 0.5–1 m away and scan
  again. Observe whether a repeatable ring or stronger echo appears.
* Move the object to another known distance and rescan. The amber layer shows
  increases relative to the preceding compatible scan, not tracking or motion
  direction. All rings represent excess range; angle is unknown.
* Save the actual measured canvas or export JSON. No audio clips are exported.

### 2D sketch (phone or movable laptop)

Use the five-station guide. Mark the positions on a flat surface with a ruler;
A=(0,0), B=(d,0), C=(2d,0), D=(2d,d), E=(d,d), where d defaults to 25 cm.
Keep the same orientation, height, sound route, gain and scene throughout.
Move only between measurements. The first measurement selects a compatible
band; later ones lock that band and gain. A failed scan does not advance the
station. After four non-collinear measurements, a provisional map appears;
after five, save the image and JSON. Dark space means insufficient evidence,
not necessarily empty space. A large flat reflector may return different
specular echoes at different stations, so the result may be incomplete.

## DSP and limits

* AudioWorklet batches contiguous PCM with absolute sample-frame indices;
  silent monitoring output; separate worker performs radix-2 FFT correlation.
* Candidate 30 ms linear chirps start at 20.2 kHz, with 3 ms cosine tapers and
  at least 600 Hz Nyquist guard. Wide band first, narrower alternatives only
  when reference lock fails. No audible marker, no gain escalation. Period is
  a power of two at least 320 ms; transmit duty cycle is <=9.375% per probe.
* Two or more silent blocks measure the noise floor; noisy bins are attenuated,
  never inverse-boosted. Eight full active blocks are checked for clipping,
  audible-band change and stable correlation. The strongest stable peak is a
  direct-path proxy, not a separately verified direct-path arrival. Alignment
  rejects unstable references and avoids assuming fixed browser latency.
* Return magnitude is normalized to the reference and integrated by median
  over stable frames. Minimum excess range is max(20 cm, 1.6 * ideal range
  resolution); max excess range is 2 m. Ideal resolution is c/(2*bandwidth),
  not spatial accuracy; the 2 cm sampling grid is not 2 cm resolution.
* 2D is non-coherent, range-only backprojection with a manually specified
  noncollinear aperture, overlap tolerance and repeat support. The actual
  paths are bistatic ellipses; the circular approximation neglects speaker/mic
  separation and the direct-path offset. MacBook geometry, multipath, weak
  reflectors, uncertain pose, and directionality can produce ghosts. It is
  not an occupancy map, a through-wall scanner, or a security device.
* Raw PCM is transient in memory only. JSON contains band, relative contrast,
  reference stability, clipping, audible-band delta, reported track settings
  without device identifiers, range profiles, poses and map evidence.

Implementation is original. Design references (no copied code):
[Browser Sonar](https://github.com/ninjawerk/browser-sonar) (chirp correlation,
direct-path reference); [FingerIO](https://fingerio.cs.washington.edu/)
(active sonar, multi-mic tracking). Whisper's earlier directional frequency
sweeps motivated adaptive band selection, but were not evidence of
single-device echo detectability, inaudibility or absolute range accuracy.

## Test

From repository root:

```sh
node --test tests/whisper-sonar.test.mjs
```

Synthetic tests verify known delay, wraparound, weak echoes, noise rejection,
reference stability, scan guard, geometry, worker/worklet continuity,
resource cleanup and UI/cache wiring. They do not establish acoustic hardware
performance. Browser and physical-device validation must be done separately.
