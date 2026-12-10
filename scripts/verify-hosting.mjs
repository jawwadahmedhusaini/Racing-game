// Exercise the same production workflow at the primary GitHub Pages path.
import {copyFile} from 'node:fs/promises';

process.env.GAME_URL ??= 'http://127.0.0.1:5453/Racing-game/';
await import('./verify-public-preview.mjs');
await copyFile('artifacts/public-preview-smoke.json', 'artifacts/hosting-smoke.json');
