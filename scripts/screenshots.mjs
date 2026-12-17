import { copyFile, mkdir } from 'node:fs/promises';

// Only copy screens made from the built-in demo and the simulated desktop bridge.
// Never include desktop session data, exported reports, or local file paths.
const screens = [
  'overview',
  'recent',
  'rewind',
  'alerts',
  'alert-replay',
  'apps',
  'application',
  'filter',
  'empty',
  'daily',
  'weekly',
  'settings',
  'device',
  'permission',
  'paused',
  'preferences',
  'fault',
  'window',
  'narrow',
  'narrow-apps',
  'narrow-reports',
  'narrow-settings',
];
await mkdir('docs/images', { recursive: true });
for (const name of screens) {
  await copyFile(`test-results/${name}.png`, `docs/images/${name}.png`);
}
console.log(`Copied ${screens.length} walkthrough images.`);
