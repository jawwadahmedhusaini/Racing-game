# Play from a web link

APEX RUSH is a static browser game. GitHub Pages can serve its HTML, JavaScript, models and other assets directly; visitors need a modern browser with hardware acceleration, and do not need Python or the ZIP.

## Published address

Share [APEX RUSH on GitHub Pages](https://jawwadahmedhusaini.github.io/Racing-game/). The `gh-pages` branch serves this URL. Online and local launcher saves each belong to their browser address.

## Update the preview route

The shared preview sits at `/Racing-game/preview/` on the existing Pages branch. Build that route with `npm run build:public-preview`. The public build has five immediately available S-class cars, including Ferrari 575 GTC and Lamborghini Veneno, and one career edition. It carries forward career progress and records from older saves.

Publish the contents of `dist-pages/` inside the existing `preview/` directory on `gh-pages`. Use this command when intentionally updating the preview route. Serve the build at `/Racing-game/preview/` locally and run `node scripts/verify-public-preview.mjs` to check the nested paths, save migration and keyboard racing.

## Rebuild

From the editable source:

```sh
npm ci
npm run build:pages
```

Publish the **contents** of `dist-pages/` at the root of `gh-pages`. It includes `.nojekyll`; GitHub can serve the prebuilt site without interpreting it as a Jekyll project. Models, HDR and license links use Vite's configured base path, and Vite rewrites the HTML/CSS asset paths. Include the current public ZIP as `APEX-RUSH.zip` at the site root.

To validate before publishing, serve `dist-pages` mounted at `/Racing-game/`, then run `GAME_URL=<local-test-origin>/Racing-game/ node scripts/verify-hosting.mjs`. This checks both public car assets, retirement of Orion models, save migration, garage selection, career, keyboard acceleration, pause and asset paths. It writes `artifacts/hosting-smoke.json`.

For another static host at a domain root, run `npx vite build --mode public-preview --base=/` and deploy `dist/`. The normal and public builds use the same playable roster. No backend, database, credentials or third-party runtime asset service is required. Hosting does not add multiplayer or cloud-synchronized saves.
