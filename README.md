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
- Detection feedback and spoken cautions, with at least five seconds between object alerts.
- Automatic camera shutdown when the page is hidden or left.
- Visible safety guidance and keyboard focus indicators.

## Project structure

```text
README.md                 Overview, setup, configuration, and manual checks
index.html                Interface and externally hosted library scripts
style.css                 Responsive layout and visual states
app.js                    Camera, inference, overlays, and speech
vercel.json               Camera/microphone permissions policy
```

## Deploy

For Vercel, import this repository and use the repository root as **Root Directory**. Choose **Other** as the framework preset, leave the build command empty, and serve the repository root. No environment variables are required. The included `vercel.json` permits same-origin camera access and disables microphone access.

Other static hosts can serve the repository root over HTTPS. No server-side application is required.

## Detection and privacy

The app uses COCO-SSD with `lite_mobilenet_v2`. Detections must meet a confidence threshold of 0.55; clipped bounding boxes occupying at least 6% of the image qualify for a caution. Centre-overlapping candidates take precedence, then larger image areas. These are uncalibrated demonstration settings, not validated safety thresholds. The sections below describe the configuration and verification checklist.

Camera frames are processed locally and are not intentionally uploaded by application code. Libraries load from jsDelivr, and model assets are downloaded from external hosts. Speech availability and processing depend on the browser and operating system; offline speech is not guaranteed.

The model recognises a limited set of trained object categories. It may miss stairs, curbs, walls, glass, holes, and unfamiliar objects. **No qualifying detection does not mean a clear path.** Apparent object size depends on physical size and perspective, not just distance.

## Detection configuration

Edit `CONFIG` in `app.js` to experiment:

| Setting | Default | Meaning |
| --- | --- | --- |
| `confidence` | `0.55` | Minimum model confidence |
| `minArea` | `0.06` | Minimum clipped box area / frame area for a caution |
| `largeArea` | `0.18` | Area threshold for the large image footprint label |
| `cooldown` | `5000` | Minimum milliseconds between object speech alerts |
| `interval` | `250` | Delay in milliseconds after inference before the next run |

Inference is sequential. Any qualifying object overlapping the centre third takes priority over side objects; the largest area wins within each priority group. Bounding boxes display model confidence, not a distance estimate. These settings are uncalibrated and have not been validated for safety.

The app downloads COCO-SSD `lite_mobilenet_v2` on first start and reuses it for subsequent starts on the same page. A failed model load can be retried. The camera has a rear-facing preference rather than a guarantee. Spoken warnings depend on browser/device support, and the feedback text remains available when speech is unsupported.

## Manual verification

Test while stationary with a sighted helper:

- Open the page at desktop and phone widths. Confirm all controls, safety guidance, and camera feedback remain readable; use Tab to check visible keyboard focus.
- Start and grant camera access. Check the button and camera state while permission and model loading complete; confirm the placeholder disappears when the camera is available.
- Show a chair/person in each zone. Check that boxes align with the image, including on a portrait camera feed, and that a qualifying centre object takes priority.
- Verify repeated object alerts are separated by at least five seconds. Test speech on the actual target device.
- Stop and confirm the camera indicator turns off, the placeholder returns, and the control resets. Restart detection.
- Deny camera permission and check the error. Allow permission in browser settings and retry.
- Block model requests on a fresh page load, start, and check the failure message. Restore network access and retry.
- Switch tabs and confirm detection stops. Return and restart manually.

There is no automated browser test suite. Camera permission, real model inference, and speech output require device/browser verification.
