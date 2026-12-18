# RHYTHM-PUNCH

**Fight the beat. Build your legend.**

RHYTHM-PUNCH is a browser-first rhythm boxing prototype. The first playable slice includes a first-person 3D arena, independent left/right punch and block inputs, a synthesized beat track, timing feedback, score/combo/health, a basic advancing opponent, and a cosmetic shop.

## Play locally

Because the game uses JavaScript ES modules and Three.js from a CDN, serve the repository over HTTP (opening `index.html` directly as a `file://` URL may be blocked by the browser).

For example, from the repository folder:

```bash
python -m http.server 8000
```

Then open http://localhost:8000.

## Controls

| Key | Action |
| --- | --- |
| A | Left punch |
| D | Right punch |
| Q | Left block |
| E | Right block |
| Space | Pause / resume |

The four actions are mapped independently. Audio starts after pressing **Start Fight**, as required by browser autoplay policies.

## Current prototype

- Three.js first-person arena and visible boxing gloves.
- Procedurally synthesized percussion, adjustable BPM and volume.
- Timing feedback, score, combo, health and enemy pressure.
- Cosmetic glove/effect collection with local browser save data.
- Responsive HUD and initial WebXR renderer setup.

## Roadmap

1. Improve beat-map generation and timing windows; support imported audio (MP3/WAV/OGG).
2. Add distinct enemy archetypes, attack telegraphs, hit reactions and boss encounters.
3. Expand the cosmetic preview, impact effects, challenges and unlock economy.
4. Add webcam motion recognition and map it to the same left/right combat actions.
5. Complete WebXR interaction and headset/controller testing.
6. Add accounts, cloud saves, leaderboards and community rankings.

## Deployment

This is a static site and can be hosted with GitHub Pages: repository **Settings → Pages → Deploy from a branch → main → / (root)**. Once Pages finishes publishing, the game will be available at:

`https://dontreiji.github.io/RHYTHM-PUNCH/`

## Notes

- Progress and cosmetic ownership currently use this browser's `localStorage`; they are not cloud-synced.
- Three.js is loaded from jsDelivr, so an internet connection is required.
- WebXR support depends on browser/headset support and secure-context hosting (HTTPS).
- This is an early gameplay prototype; balance, animation, mobile input, and accessibility need further testing.


## Experimental music engine

`music-engine.js` adds a dependency-free analysis core:
- extracts an onset-strength envelope from decoded audio buffers;
- estimates tempo and a beat grid (with half/double-time correction);
- generates punch/block charts at five difficulty levels;
- enforces minimum human reaction intervals and reports chart density/playability.

Run its automated synthetic-audio and fairness tests with:

```bash
npm run test:music
```

The current analyzer is an initial energy/transient-based detector, not a finished multiband kick/snare classifier. It should be calibrated against a varied real-music test corpus before being used as the final chart source. GitHub Actions runs the test suite on pushes and pull requests.
