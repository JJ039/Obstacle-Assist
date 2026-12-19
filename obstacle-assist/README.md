# Obstacle Assist
Experimental stationary demonstration only; not a certified navigation aid.

## Run locally
Open a terminal in this folder and run `python -m http.server 8000` (Windows: `py -m http.server 8000`). Open http://localhost:8000 in Chrome. Click Start detection and allow camera permission. A laptop may use its front camera. Phone access via an ordinary LAN HTTP address will generally fail; use HTTPS deployment instead.

## Deploy to Vercel
Create a GitHub repository and upload the contents of this folder at its root. In Vercel choose Add New > Project, import the repository, select Other as framework preset, leave build command empty and use the repository root as output (or leave output default). Deploy and open the HTTPS URL on your phone in Safari or Chrome. Alternatively, run `npx vercel` from this folder and follow the prompts, then `npx vercel --prod` for production. No environment variables or API keys needed.

## Logic
COCO-SSD lite_mobilenet_v2, confidence >= 0.55, clipped bounding box area divided by frame area >= 0.06 triggers a candidate. Area >= 0.18 is labelled large. Any overlap with centre third takes priority over side objects; largest candidate wins within priority group. Global five-second speech cooldown; sequential inference with 250 ms delay between runs. These are uncalibrated demo settings, not validated safety thresholds. Change CONFIG in app.js to experiment. Speech availability varies by browser and device. The camera is requested with a rear-facing preference, not a guarantee.

## Test checklist (stationary, with sighted helper)
- Start, grant camera access, wait for model, show a chair/person in each zone.
- Verify centre object wins over side objects, boxes align, and repeated speech is limited.
- Stop and confirm camera indicator turns off; restart.
- Deny permission and retry; test model load failure with network blocked on fresh load.
- Switch tabs and verify detection stops. Test actual speech on target phone.

## Limitations
COCO-SSD recognises only its trained categories. It can miss stairs, curbs, walls, glass, holes, small or unfamiliar objects. Apparent size depends on physical size and perspective. No distance, path clearance or safe movement is inferred. Never use this as a substitute for a cane, guide dog or trained assistance. No camera frames are intentionally uploaded by application code; libraries and model are downloaded from external hosts. No backend, database or training. Initial internet access required.
