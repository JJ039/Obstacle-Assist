# Obstacle Assist

An experimental browser demo that recognises everyday objects in a camera feed and provides visual highlights and spoken cautions. It runs on your device with TensorFlow.js and COCO-SSD; there is no application backend, database, or API key.

**This is a stationary demonstration, not a certified navigation aid.** It can miss objects and hazards. It does not estimate distance, establish path clearance, or tell you when it is safe to move. Keep your usual mobility aid and test while stationary or with a sighted helper.

## Live demo

Open [Obstacle Assist](https://obstacle-assist.vercel.app/), choose **Start detection**, and allow camera access. Wait for the model to load before showing an object to the camera. Choose **Stop detection** to end the session and release the camera.

Use the HTTPS demo link for phone testing. Internet access is needed to load the libraries and model; spoken alerts depend on browser and device support.

## Run locally

From the repository root:

```sh
python -m http.server 8000
```

On Windows, use `py -m http.server 8000` if `python` is unavailable. Open [localhost:8000](http://localhost:8000), choose **Start detection**, and allow camera access. Wait for the model to load, then show a chair or person to the camera. Choose **Stop detection** to release the camera.

A Python 3 installation is needed only for this local server. There is no dependency installation or build step. Internet access is required to download the JavaScript libraries and model. The browser needs camera support; spoken alerts also require Web Speech API support.

Camera access requires localhost or HTTPS. An ordinary HTTP LAN address on a phone generally cannot access the camera. Use an HTTPS deployment for phone testing. The app prefers the rear camera, but the browser may choose another camera.

## Interface

- Responsive camera preview with left, centre, and right zones and object labels.
- A prominent start/stop control, camera state, and model loading or error messages.
- Detection feedback and spoken cautions, with a five-second repeat cooldown and a shorter gap for changed warning categories.
- Automatic camera shutdown when the page is hidden or left.
- Visible safety guidance and keyboard focus indicators.
- Controls appear before the camera on small screens, with a skip link for keyboard users.
- Cancellable startup, actionable retry messages, and a switch to mute spoken alerts.
- Subtle pointer press feedback, with movement removed for reduced-motion preferences and keyboard use.
- Low, Balanced, and High sensitivity presets that apply without restarting detection.
- Optional vibration alerts, disabled when the browser does not expose vibration support.
- Expandable model diagnostics showing library availability, loading stage, compute backend, elapsed load time, and failure details.

## Project structure

```text
README.md                 Overview, setup, configuration, and manual checks
index.html                Interface and externally hosted library scripts
style.css                 Responsive layout and visual states
app.js                    Camera, inference, overlays, and speech
vercel.json               Camera/microphone permissions policy
tests/app.test.cjs         Session lifecycle and feedback regression tests
```

## Deploy

For Vercel, import this repository and leave **Root Directory** empty to use the repository root. The included `vercel.json` explicitly selects **Other** as the framework preset, skips install and build commands, and serves `.` as the output directory. It also permits same-origin camera access and disables microphone access. No environment variables are required.

After changing these settings, deploy the latest commit to Production. In the deployment's **Resources** tab, confirm that `index.html`, `style.css`, and `app.js` exist before sharing the live link. A **Ready** status alone does not guarantee files were published. If Resources is empty, inspect the build logs for root-directory or empty-output warnings; confirm the root setting is blank and the deployed commit contains the app files and `vercel.json` at its root.

Other static hosts can serve the repository root over HTTPS. No server-side application is required.

## Detection and privacy

The app uses COCO-SSD with `lite_mobilenet_v2`. At the default Balanced sensitivity, detections must meet a confidence threshold of 0.55; clipped bounding boxes occupying at least 6% of the image qualify for a caution. Centre-overlapping candidates take precedence, then larger image areas. These are uncalibrated demonstration settings, not validated safety thresholds. The sections below describe the configuration and verification checklist.

Camera frames are processed locally and are not intentionally uploaded by application code. Libraries load from jsDelivr, and model assets are downloaded from external hosts. Speech availability and processing depend on the browser and operating system; offline speech is not guaranteed.

The model recognises a limited set of trained object categories. It may miss stairs, curbs, walls, glass, holes, and unfamiliar objects. **No qualifying detection does not mean a clear path.** Apparent object size depends on physical size and perspective, not just distance.

## Detection configuration

Use the sensitivity selector during a session, or edit `SENSITIVITY` in `app.js` to experiment. Preferences last for the current page only.

| Preset | Minimum confidence | Minimum image area for a caution |
| --- | --- | --- |
| Low | 0.70 | 10% |
| Balanced (default) | 0.55 | 6% |
| High | 0.45 | 3.5% |

Low reduces warnings but may miss more objects. High includes smaller and lower-confidence detections, increasing possible false detections. None of these presets estimates distance or establishes safety.

Other settings live in `CONFIG`:

| Setting | Default | Meaning |
| --- | --- | --- |
| `confidence` | `0.55` | Minimum model confidence |
| `minArea` | `0.06` | Minimum clipped box area / frame area for a caution |
| `largeArea` | `0.18` | Area threshold for the large image footprint label |
| `cooldown` | `5000` | Repeat cooldown in milliseconds for the same object class and zone |
| `newTargetCooldown` | `1500` | Minimum milliseconds between all object alerts, including new warning categories |
| `interval` | `250` | Delay in milliseconds after inference before the next run |

Inference is sequential. Any qualifying object overlapping the centre third takes priority over side objects; the largest area wins within each priority group. Bounding boxes display model confidence, not a distance estimate. These settings are uncalibrated and have not been validated for safety.

The app downloads COCO-SSD `lite_mobilenet_v2` on first start and reuses it for subsequent starts on the same page. A failed model load can be retried. The camera has a rear-facing preference rather than a guarantee. Spoken warnings depend on browser/device support, and the feedback text remains available when speech is unsupported.

## Warning timing and vibration

Warnings are grouped by object class and zone, not by tracked physical object identity. A new class or zone can alert after 1.5 seconds, while returning to a recently alerted category still respects its five-second repeat cooldown. A category newly reaching the large-image threshold can alert sooner, subject to the same 1.5-second minimum gap. Briefly disappearing detections do not reset the cooldown. Starting a new session clears warning history.

Spoken and vibration alerts share this schedule; visual feedback updates on every inference. Turn on **Vibration alerts** to receive a short 100 ms pulse, or two 160 ms pulses for a large image footprint. Vibration is off by default, stops when disabled or when detection stops, and depends on browser/device support. An exposed API does not guarantee hardware feedback; test on a physical device. If a device rejects vibration, the switch turns off and explains why. Muting speech does not disable vibration.

## Troubleshoot model loading

Expand **Model loading diagnostics** below the camera preview:

- **Missing libraries:** check connectivity or content blockers, then reload so the external scripts can load again.
- **Runtime initialisation failure:** inspect the reported error; try a browser/device with a working TensorFlow.js backend.
- **Model download/preparation failure:** check connectivity and whether external model requests are blocked, then retry.

Diagnostics show the stage reached, error text, selected backend when available, and completed or failed load duration. They do not automatically determine the root cause of a failed network request. Cancelling startup stops the camera; a model download already in progress may finish in the background and be reused on the next start.

## Manual verification

Test while stationary with a sighted helper:

- Open the page at desktop and phone widths. Confirm all controls, safety guidance, and camera feedback remain readable; use Tab to check visible keyboard focus.
- Start and grant camera access. Check the button and camera state while permission and model loading complete; confirm the placeholder disappears when the camera is available.
- Show a chair/person in each zone. Check that boxes align with the image, including on a portrait camera feed, and that a qualifying centre object takes priority.
- Verify repeated alerts for the same class and zone are separated by at least five seconds. Change class or zone and check the 1.5-second minimum gap. Test speech on the actual target device.
- Stop and confirm the camera indicator turns off, the placeholder returns, and the control resets. Restart detection.
- Deny camera permission and check the error. Allow permission in browser settings and retry.
- Block model requests on a fresh page load, start, and check the failure message. Restore network access and retry.
- Switch tabs and confirm detection stops. Return and restart manually.
- Cancel while permission or model loading is pending. Confirm detection stays stopped even if the pending operation finishes.
- Turn spoken alerts off and confirm speech stops while visual feedback continues. Check the switch with touch, keyboard, and a browser without speech support.
- Enable reduced motion and check that pressing controls does not move them.
- Change sensitivity while detection is running; compare smaller/lower-confidence objects across presets.
- Enable vibration on a supported physical phone, check both pulse patterns, and verify muting speech leaves vibration enabled. Turn vibration off and confirm pulses stop.
- Check diagnostics for missing scripts, runtime failures, and blocked model requests; verify a successful retry clears old error details.

## Automated checks

With Node.js installed, run from the repository root:

```sh
node --check app.js
node --test tests/app.test.cjs
```

The tests use a simulated browser environment to check startup phases, cancellation, retry, camera cleanup, speech muting, dynamic cooldowns, centre priority, sensitivity, model diagnostics, vibration fallbacks, preview resizing, and stale inference results. Camera permission, real model inference, layout, speech, and physical vibration still require device/browser verification.
