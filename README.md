# Space Slides

A space water-slide racer built with Three.js and WebXR. Plays in any browser, on phones, with a gamepad, and in VR.

**Play:** https://voyageseattle-hash.github.io/space-slides/ (on a Quest, open this in the Quest browser and press **Ride in VR**).

## Build

```
npm install
node build.mjs        # writes dist/
node serve.mjs dist   # http://localhost:8080 (PC VR works from localhost)
```

Pushing to `main` rebuilds and redeploys the site (`.github/workflows/pages.yml`). Design notes are in `DESIGN.md`, music credits in `CREDITS.md`.
