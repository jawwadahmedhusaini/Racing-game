# 4.0 public vehicle release

At the project owner's explicit request, the public game now includes the community Ferrari 575 GTC and Lamborghini Veneno models. The same roster is used in local play. Their original artwork terms, provenance, modifications and source links are bundled under Settings and public/licenses. Manufacturer authorization has not been established. The owner's release instruction supersedes the earlier private-edition deployment choice.

The photographic road maps use the BabylonJS Assets repository terms, recorded in public/licenses/road-surfaces.json. Original file hashes and pinned download URLs accompany those maps.

# Assets and licenses

## Car Concept — adapted model and textures

- Author: **Eric Chadwick**, © 2024 **Darmstadt Graphics Group GmbH**.
- License: **Creative Commons Attribution 4.0 International (CC BY 4.0)**. Full license bundled in `public/licenses/CC-BY-4.0.txt`.
- Source and description: https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept
- Source model: https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/CarConcept.glb
- Original concept: Unity Fan, public-domain/CC0 source, linked in the upstream README.
- Metadata retained: `public/licenses/car-concept-metadata.json`.
- Source GLB SHA-256: `c272098089d78c5cd9fd9f24ff50ee8acf8d932c55f2d55fc10adb6c8998966b`.
- Adapted GLB: `public/assets/concept-car.glb`.
- Adapted GLB SHA-256: `bcf160d534b872d576b252b8406406095f9cc579b43af42ddd00da83ea21d22a`.

Changes: reduced dense mesh geometry and texture resolution in Blender; neutralized the source showcase steering; removed the third-party license plate and steering emblem; changed glass rendering for performance; added game-specific paint, license plate, aero, fitted rear vents and LED light strips, wheel animation, lighting and boost effects. The variants have fictional names, tuned stats and different aero/proportions. Version 2.2 adds original, coherent body/glass deformation for longer-nose and wider/lower silhouettes, with inverse-transpose normal correction and rigid wheel assemblies. These remain derivatives of the credited model, not separately sourced vehicle assets. The lighthouse and transit-platform geometry is original. No author or organization endorsement is implied.

The original sample contains Khronos and 3D Commerce marks. The plate and emblem objects were removed rather than using those marks as game branding. Upstream metadata remains unmodified for provenance. In-game attribution is available through Settings → Asset Credits & Licenses.

To reproduce the preparation, download the source GLB to `/tmp/CarConcept.glb`, verify its checksum, then run `blender --background --factory-startup --python scripts/prepare-car.py` from the repository. Blender 4.3.2 was used. Blender is not needed to install or play the game.

The detailed model is used for the garage and player car in races. A rival-car LOD is bundled as `public/assets/concept-car-lod.glb` (30,534 triangles, 2,578,168 bytes). It shares the same chassis, with hidden interior geometry removed and additional mesh/texture optimization for racing. SHA-256: `f66c5c0e1b58fbde1bf46285b060bbdc404a45bfd84475ad4c7a21286e23a064`. Reproduce with the same Blender command followed by `-- --race-lod`.

## Solstice GT — original vehicle

Original long-bonnet grand-tourer geometry created for the APEX RUSH project, with no imported vehicle mesh, textures or manufacturer branding. Dedicated to the public domain under **CC0 1.0**: https://creativecommons.org/publicdomain/zero/1.0/. The reproducible authoring source is `scripts/build-solstice.py`; the manifest is `public/licenses/solstice.json`. Run `blender --background --factory-startup --python scripts/build-solstice.py` from the repository (Blender 4.3.2 used).

Body panels, cabin glazing, seats, wheel rig, tire/rim/caliper assemblies, lights and aero are separately authored. The two exports share the design; race geometry removes small details and reduces tessellation. Runtime paint, wheel steering/spin, brake/reverse lamps, body pitch/compression and boost effects are animated by the game. The model is original project art, not a claim of professional scanned-car quality.

- `assets/solstice-gt.glb`: 65,844 triangles, 2,419,544 bytes; SHA-256 `af20f5d4d20a523b6adde5be04abe39ad556ecd6cb8475f4b1f252489c29e619`.
- `assets/solstice-gt-lod.glb`: 24,436 triangles, 859,752 bytes; SHA-256 `c696efd875c24e6718a07882faeccc51e5ce45e3d4c97c86c801dfb72a959e7a`.

## Phase 5 original vehicles

Rill, Sirocco, Ember RS, Argent C, Tempest R and Peregrine RR are original APEX RUSH designs released under CC0 1.0. Their manifests include the authorship, GLB checksums and model specifications. [Road cars](public/licenses/phase5-road-cars.json) · [Grand touring and track cars](public/licenses/phase5-gt-cars.json)

The Blender scripts build separate showroom and racing variants. The garage cards are captures of those models. The audio families reuse the credited, simulated engine samples described below.

The existing community BMW and Ferrari-derived Cavallo are carried in this local preview. Their asset licences and the clearance of manufacturer rights for a public release are documented separately. [BMW manifest](public/licenses/bmw-m3.json) · [Cavallo manifest](public/licenses/cavallo-575.json)

## Venice Sunset HDR

- Source: Poly Haven, https://polyhaven.com/a/venice_sunset
- License: **CC0 / public domain**, https://polyhaven.com/license
- Downloaded from the Three.js example mirror: https://raw.githubusercontent.com/mrdoob/three.js/dev/examples/textures/equirectangular/venice_sunset_1k.hdr
- Local file: `public/assets/venice_sunset_1k.hdr`.
- SHA-256: `0e72ed46b5316cb5fb67fc81ff85b024a09146fd89ef3811a8d2299647ada118`.

## Environment surfaces and broadleaf trees

- Credit: **Babylon.js contributors / BabylonJS Assets**.
- Source repository: https://github.com/BabylonJS/Assets
- Repository license: **CC BY 4.0**, as stated in https://github.com/BabylonJS/Assets/blob/master/README.md; license text is bundled in `public/licenses/CC-BY-4.0.txt`.
- Original source URLs, downloaded SHA-256 checksums and processing notes: `public/licenses/surface-assets.json`.
- Rocky-ground albedo, normal and roughness; grass albedo; water normal; broadleaf color/normal atlas and bark color/normal textures live in `public/assets/surfaces/`.
- Tree mesh source: https://raw.githubusercontent.com/BabylonJS/Assets/master/meshes/Trees/rawtrees.babylon
- Source tree SHA-256: `ca542e1e4815b8b3e6144a611892f46dbfb6fddb13bbdfc3198873683d0c0e23`.
- Changes: select LOD1 (4,420 triangles) and LOD2 (879 triangles), convert from left-handed to right-handed coordinates, reverse triangle winding, group bark/leaves, round float precision, add spatial instancing and game-specific material tints. Textures retain their original pixels.
- Reproduce: download the source tree to `/tmp/rawtrees.babylon`, then run `python3 scripts/prepare-vegetation.py`. Python's standard library suffices.
- No endorsement by the asset authors or Babylon.js is implied. In-game credits link to this source and license.

## Typefaces

Rajdhani and Inter are bundled locally through the pinned `@fontsource/rajdhani` and `@fontsource/inter` packages. Both use the **SIL Open Font License 1.1**. Their license files are copied into `public/licenses/`.

## Original project content

The game code, UI, fictional names, track layouts, road/scenery meshes, shader effects, procedural textures, aero additions, mini-car illustrations, icons and synthesized audio were created for this project. Track preview images are screenshots captured from the running game. No assets were extracted from Asphalt, Need for Speed or another proprietary racing game. The community BMW model is identified separately below; its model license does not imply manufacturer endorsement.

## Software

Three.js, Vite, TypeScript, Vitest and Playwright retain their respective upstream licenses. Dependency versions are fixed in `package-lock.json`. See installed package license files for details.

## BMW M3 community model — 2.5

Model by **Neubi**, marked **CC Zero** in the original asset credit record; import/interior adaptation by **CryHam**. Original listing: https://www.blendswap.com/blends/view/19869. Source credit: https://github.com/stuntrally/blendfiles/blob/251bc67d5ff52ce535525e144a4a1304e3b2b5ef/cars/XZ/about.txt. The car and wheel Blend sources and associated Stunt Rally textures are individually hashed in `public/licenses/bmw-m3.json`; original credit text is preserved there. CC0 terms: https://creativecommons.org/publicdomain/zero/1.0/.

APEX RUSH adaptations: normalized coordinates, game-ready PBR materials, existing interior/wheel textures, separately pivoted wheels and fixed calipers, lamps seated against the body, emissive existing rear-light faces, paint and two detail levels. `python3 scripts/fetch-bmw-source.py` downloads and verifies the pinned inputs; `scripts/prepare-bmw.py` reproduces the conversion in Blender 4.3.2 with automatic source scripts disabled. The manifest records exact source revisions and final mesh hashes/counts. This is an unofficial community vehicle, not a scan or manufacturer-approved recreation. BMW names/designs remain their owners' property; no endorsement, manufacturer licence, exact performance or authentic recording is implied.

## Engine and metal sound samples — 2.5

- **CryHam / Stunt Rally**: engine banks `v8f`, `v12d`, `b-v8`, `b-i6r`, **CC BY 4.0**. Rendered using **Engine Simulator 0.1.14** at steady RPM, then edited/equalized by CryHam. They are simulated-engine renders, not real-car field recordings.
- **Halleck**, edited by **CryHam**: medium/heavy metal impacts and scraping, **CC BY 4.0**. Original Freesound author/source links are retained verbatim in `public/licenses/stunt-rally_crash.txt`.
- Upstream sound attribution is retained in `public/licenses/stunt-rally_sounds.txt`. Immutable source revision: `fe3ecd73fff671c3d75ecaeadccea5c5e6afe0d8` of https://github.com/stuntrally/stuntrally3. `public/licenses/audio.json` gives individual original/adapted SHA-256 hashes and URLs. The CC BY 4.0 legal text is bundled and linked in-game.
- Adaptations: mono 44.1 kHz PCM16, DC removal, normalized gain, shorter seamless loop beds; runtime equal-power RPM blending, pitch interpolation, load filtering and stereo mixing. Reproduce with `python3 scripts/prepare-audio.py` (ffmpeg and network access required only for preparation).
- The original software repository's GPL is not used as a blanket licence for these assets. The separate asset-specific CC BY/CC0 credit records above are the basis for inclusion. No author endorsement is implied. Other unclear legacy VDrift sounds and restricted samples were not imported.

## LF GT and imported harbor architecture (2.7)

**LF** model and textures by **MasterLife**, described as “Created from scratch” and **CC-BY** in the pinned Stunt Rally credit file. The source does not specify a CC BY version; no version or manufacturer permission is inferred. The in-game name is LF GT. APEX RUSH adapted the coordinate system, four wheel pivots, existing lamp faces, PBR materials and race LOD. Its V12 audio reuses the existing licensed simulated-engine bank; it is not an authentic vehicle recording.

Four models from **12 Buildings** by **raytrace**, **CC-BY** as stated by the source, originally https://www.blendswap.com/blends/view/69593. Original facade textures by **Calinou**, **CC BY-SA 3.0**, https://opengameart.org/content/calinous-high-resolution-texture-pack-with-normal-maps. The atlas and normal map were resized to 1024px; these adapted textures remain under https://creativecommons.org/licenses/by-sa/3.0/. Geometry was centered and grounded; glazing was separated and given APEX-authored room-light masks and materials.

Original credit text, pinned sources, texture hashes and exported-file hashes are preserved in [public/licenses/imported-art.json](public/licenses/imported-art.json). Use `python scripts/fetch-imported-art.py` then `blender -b --disable-autoexec --python scripts/prepare-imported-art.py` to rebuild. No unrelated reference images or HDR files are included. Attribution does not imply endorsement by the artists or any manufacturer.

The title photograph depicts the adapted MasterLife LF model with studio lighting. Garage cards are renders of the credited game vehicles. Barlow Condensed is distributed under the SIL Open Font License in public/licenses/Barlow-Condensed-OFL.txt. Slipstream Signal is an original 32-bar stereo composition for APEX RUSH, rendered from scripts/compose-score.py and dedicated to the public domain under CC0 1.0.

### Aurel Orion R

The Aurel Orion R is original APEX RUSH geometry and materials under CC0. The showroom GLB contains 63,950 triangles and the race GLB contains 26,822. Both models are credited in [public/licenses/orion-r.json](public/licenses/orion-r.json). Orion uses the existing credited Stunt Rally V12 sample layers with a distinct filter and shift mix.

### Cavallo 575 GTC

The Cavallo 575 GTC adapts Speed Dreams' Ferrari 575 GTC interpretation. The downloadable assets are distributed under the Free Art License 1.3. The adapted mesh uses the original shape and a neutralized surface atlas with new wheels, lamps, glass, and paint. Author credits, the original files, the license text, and changes are linked in [public/licenses/cavallo-575.json](public/licenses/cavallo-575.json). The car uses the game's credited V12 sample bank.

The Phase 4 circuits, landmarks and course preview images are original game content. They reuse the previously credited surface images listed in public/licenses/surface-assets.json. The four additional 24-bar stereo race cues were composed for APEX RUSH, generated by scripts/compose-circuit-scores.py and dedicated to the public domain under CC0 1.0. See public/licenses/circuit-scores.json.

## Production delivery formats

The production build stores the distributed model geometry with EXT_meshopt_compression and rounds float positions, texture coordinates and normals. The model names, wheel pivots, texture images, material assignments and source attribution travel with their original asset licenses. The MIT license for the meshoptimizer decoder by Arseny Kapoulkine accompanies the distribution, including its JavaScript reference decoder by Jasper St. Pierre. [Meshoptimizer license](public/licenses/Meshoptimizer-MIT.txt)

The nine BabylonJS surface maps are resized, vertically oriented for compressed GPU upload, and mipmapped into KTX2 containers. Albedo and roughness use ETC1S. Normal maps use UASTC and renormalized mipmaps. WebP alternatives retain the image-loader orientation. The map source and CC BY 4.0 terms are recorded in the surface manifest. The Basis Universal transcoder is distributed under Apache 2.0. [Surface credits](public/licenses/surface-assets.json) · [Basis Universal license](public/licenses/Basis-Apache-2.0.txt)

The release encodes the authored audio gain and channel layout as Opus and MP3. The original recordings, licensing and adaptations appear in the audio manifests. Each production build writes its source-to-delivery filenames, byte counts and SHA-256 hashes to `licenses/asset-delivery.json`. [Sample credits](public/licenses/audio.json) · [Circuit music credits](public/licenses/circuit-scores.json)

## v6 / v7 community supercars and environment imports

At the project owner's explicit request, the playable garage includes six user-supplied Sketchfab supercar models and three environment props processed via `scripts/prepare-v6-stage1.mjs` and `scripts/prepare-v6-stage2.mjs`:

- **Porsche 992 GT3 R** (`porsche-992-gt3.glb` / `porsche-992-gt3-lod.glb`): https://sketchfab.com/3d-models/2024-porsche-992-gt3-r-b76c9b2ae2d548c3869426eac4ab8a19
- **Ferrari 296 GT3** (`ferrari-296-gt3.glb` / `ferrari-296-gt3-lod.glb`): https://sketchfab.com/3d-models/ferrari-296-gt3-verstappencom-racing-185d2643d08d4a49b07591febefc80fc
- **Lamborghini Terzo Millennio** (`terzo-millennio.glb` / `terzo-millennio-lod.glb`): Sketchfab community download (`free__lamborghini_terzo_millennio.glb`)
- **Ford Mustang GT3** (`ford-mustang-gt3.glb` / `ford-mustang-gt3-lod.glb`): https://sketchfab.com/3d-models/ford-mustang-gt3-2024-9fc338218e1945a198ce46b603c26596
- **Ferrari LaFerrari** (`ferrari-laferrari.glb` / `ferrari-laferrari-lod.glb`): https://sketchfab.com/3d-models/ferrari-laferrari-wwwvecarzcom-979f7085012e4d6399f38de3f9c39012
- **Lamborghini Revuelto** (`lamborghini-revuelto.glb` / `lamborghini-revuelto-lod.glb`): Sketchfab community download (`lamborghini_revuelto.zip`)
- **Environment imports:** `harbor-gantry-crane.glb`, `harbor-madison-tower.glb`, `red-mesa-cliff.glb`, and `coastal-cliff.glb` (user-supplied Sketchfab downloads processed into game-ready GLBs).
- **Biome PBR surfaces & skies:** Poly Haven CC0 textures and 1K HDRI/sky maps (`public/assets/biomes/`, `public/assets/hdri/`, `public/assets/sky/`), CC0 1.0 (https://polyhaven.com/license).

**Status note:** Manufacturer trademark/design authorization and commercial redistribution clearance for the six real-world Sketchfab vehicle models have **not** been established. They are included for personal/non-commercial preview at the repository owner's direction and must be replaced or formally licensed prior to any commercial distribution.

