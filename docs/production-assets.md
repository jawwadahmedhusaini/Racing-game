# Building and checking production assets

Run `npm ci` and `npm run build` with Node 24 and FFmpeg on the path. FFmpeg needs the libopus, libmp3lame and libwebp encoders. The pinned Basis Universal package supplies the x64 Linux and Windows compressor. On other architectures, set `BASISU_BIN` to a native Basis Universal 1.16.4 executable. The optimizer uses the source inputs already in `public/assets`. Each build mode processes the assets retained in its release roster.

Run `node scripts/audit-asset-delivery.mjs dist` to verify source and output hashes, model rig and material assignments, KTX2 dimensions, mip counts and color transfer, and decoded loudness and duration for both audio formats. A second argument writes the measurements as JSON. The build cache lives in `node_modules/.cache/apex-asset-delivery`. Its keys include the source hash, optimizer source, dependency lockfile and codec versions.

## Runtime formats

| Asset | Preferred production format | Compatibility path |
|---|---|---|
| Vehicle and architecture geometry | Meshopt GLB with WASM decoding | JavaScript meshopt reference decoder |
| Nine terrain, water and vegetation maps | Mipmapped KTX2, transcoded for the active WebGL renderer | WebP at the same dimensions |
| Engine layers, effects and scores | Opus in Ogg | MP3 when Web Audio lacks Opus support or decoding fails |

The largest surface dimension is 1,024 pixels. The water normal retains 256 × 256 pixels, the roughness map uses 512 × 512 pixels, and both bark maps preserve their 1:4 aspect ratio at 256 × 1,024. The terrain and foliage maps use 1,024 × 1,024. All nine KTX2 maps have a complete mip chain down to 1 × 1. The compressor preserves foliage opacity for alpha testing. Normal maps retain all three tangent-space channels.

The model encoder keeps the hierarchy and wheel transforms intact and preserves the floating-point attribute representation used by the runtime. Positions are rounded on an 18-bit magnitude grid, normals on a 13-bit grid and primary UVs on a 16-bit grid. Meshopt then compresses the attributes and indices. The full texture, mesh and audio measurements are available in the validation report. [Asset delivery measurements](../artifacts/phase7-asset-delivery.json)
