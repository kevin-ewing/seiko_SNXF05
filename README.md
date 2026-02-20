# Fullscreen Watch Viewer

Minimal static 3D watch viewer using Three.js.

## Run locally

Serve the folder with any static server (needed for ES modules and `.glb` loading):

```bash
npx serve .
```

Or:

```bash
python3 -m http.server 8080
```

Then open:

```text
http://localhost:8080
```

## Controls

- Drag: orbit
- Scroll/pinch: zoom
- Double-click: focus point
- A hint appears at the bottom only after 15 seconds of no interaction.

## Optional HDR environment

For maximum metal/glass realism, place an `.hdr` file in `assets/`, then add its path to `OPTIONAL_HDR_CANDIDATES` in `main.js`.

Example:

```js
const OPTIONAL_HDR_CANDIDATES = ["./assets/studio_small_08_1k.hdr"];
```

If this list is empty, the viewer uses the built-in studio-light fallback and does not request missing HDR files.
