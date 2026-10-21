import { readFile, mkdir, rm, copyFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import '../build.mjs';
const root = new URL('../', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const release = new URL('release/', root); await mkdir(release, { recursive: true });
// Explicit file lists keep local caches and unrelated files out of release archives.
const sourceFiles = ['.gitignore', '.github/workflows/test.yml', 'package.json', 'package-lock.json',
  'build.mjs', 'scripts/package.mjs', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md',
  'src/promptRules.js', 'src/normalizer.js', 'src/marinaraAdapter.js', 'src/generator.js', 'src/ui.js', 'src/style.css',
  'tests/core.test.mjs', 'tests/package.test.mjs', 'tests/browser.mjs',
  'dist/extension.js', 'dist/manifest.json', 'dist/nai-character-prompt.marinara-extension.json'];
const installName = `nai-character-prompt-v${version}.zip`;
const sourceName = `nai-character-prompt-v${version}-source.zip`;
for (const name of [installName, sourceName]) await rm(new URL(name, release), { force: true });
execFileSync('zip', ['-X', '-q', '-j', fileURLToPath(new URL(installName, release)), 'dist/manifest.json', 'dist/extension.js', 'README.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md'], { cwd: root });
execFileSync('zip', ['-X', '-q', fileURLToPath(new URL(sourceName, release)), ...sourceFiles], { cwd: root });
await copyFile(new URL('dist/nai-character-prompt.marinara-extension.json', root), new URL('nai-character-prompt.marinara-extension.json', release));
console.log(`Packaged ${installName} and ${sourceName}`);
