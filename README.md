# Hill Trails — Bangladesh Off-road Simulator

A standalone, browser-based off-road driving game set in a procedural mountain landscape inspired by the Chittagong Hill Tracts. The environment and vehicles are generated in code; no paid or third-party game assets are required. Three.js renders the scene and Rapier handles rigid-body collision and wheel suspension forces.

## Run locally

1. Install Node.js 20 or newer.
2. Open a terminal in this project folder.
3. Run `npm install`.
4. Run `npm run dev`.
5. Open the project base URL printed by Vite (normally `http://localhost:5173/MountainJeepSimulator/`).

For a production check, run `npm run build`, then `npm run preview` and open `http://localhost:4173/MountainJeepSimulator/`. The development server can be reached from a phone on the same Wi-Fi using the computer's LAN IP and Vite's printed port, followed by `/MountainJeepSimulator/`.

## Controls

- **W / Up:** accelerate; **S / Down:** brake or reverse
- **A / D** or **Left / Right:** steer
- **Space:** handbrake; **C:** change camera; **R:** reset vehicle; **Esc:** pause
- On touch screens, use the on-screen steer, brake, reverse and go controls. Tap the mobile start button to begin and request fullscreen where the browser allows it.
- The garage vehicle cards, route selection, settings, sound toggle and checkpoint gates are interactive. Local progress and settings are stored in browser storage.

The current playable build includes two distinct challenge routes (Rainforest Descent unlocks after Cloudline Pass) and free drive, three selectable vehicle designs, checkpoint gates, a finish/reward screen, chase and cockpit cameras, procedural mountain scenery, local engine/ambience audio, and low/medium/high quality controls. Vehicle geometry and terrain are generated locally; the dirt road uses a procedural texture.

## Before publishing

Run the production build and test in current desktop Chrome/Firefox and Android Chrome on a real device. Check landscape touch controls, browser audio permissions, frame rate on target devices, and the production host's HTTPS/static asset handling. Three.js and Rapier are npm dependencies bundled by Vite; the optional Google Fonts import falls back to system fonts if unavailable.

## Deploy to GitHub Pages

This is a Vite source project. Do not publish the repository root as the Pages site: `index.html` points to the Vite entry module, and the stylesheet is imported by that module. Publishing the unbuilt source leaves the CSS unloaded and sends root-relative source URLs to the wrong location on a project site.

The Vite `base` is set to `/MountainJeepSimulator/`, and `.github/workflows/deploy.yml` builds and deploys only `dist/`. To deploy:

1. Push these changes to the repository's `main` branch.
2. In GitHub, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**.
3. If an automatically generated `pages-build-deployment` workflow runs **Build with Jekyll**, Pages is still configured to deploy from a branch; that deployment can overwrite the Vite artifact. Switching the Pages source to **GitHub Actions** stops the branch deployment.
4. Wait for the **Deploy Hill Trails to GitHub Pages** workflow's **Verify published Vite assets** step to pass.
5. Open `https://rakib6263-rhr.github.io/MountainJeepSimulator/` and hard-refresh. In browser developer tools, confirm the CSS and JavaScript load from `/MountainJeepSimulator/assets/` without 404s.
