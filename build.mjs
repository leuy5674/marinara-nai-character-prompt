import { readFile, writeFile, mkdir } from 'node:fs/promises';
const root = new URL('./', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('package.json', root), 'utf8'));
const modules = [];
for (const name of ['promptRules', 'normalizer', 'marinaraAdapter', 'generator', 'ui']) {
  modules.push((await readFile(new URL(`src/${name}.js`, root), 'utf8')).replace(/^import .*;\n/gm, '').replace(/^export /gm, ''));
}
const css = await readFile(new URL('src/style.css', root), 'utf8');
const license = await readFile(new URL('LICENSE', root), 'utf8');
const notices = await readFile(new URL('THIRD_PARTY_NOTICES.md', root), 'utf8');
const js = `/* ${(license + '\n' + notices).replaceAll('*/', '* /')} */\n(() => { 'use strict';\n${modules.join('\n')}\nmount(marinara, ${JSON.stringify(css)});\n})();\n`;
const config = { name: 'NAI Character Prompt', version, description: 'Write NovelAI character prompts from a character or persona using a saved Marinara LLM connection.', runtime: 'client', capabilities: ['full_page_access'] };
const out = new URL('dist/', root); await mkdir(out, { recursive: true });
await writeFile(new URL('extension.js', out), js);
await writeFile(new URL('manifest.json', out), JSON.stringify({ kind: 'marinara.personal-extension', version: 1, config: { ...config, jsPath: 'extension.js' } }, null, 2)+'\n');
await writeFile(new URL('nai-character-prompt.marinara-extension.json', out), JSON.stringify({ kind: 'marinara.personal-extension', version: 1, config: { ...config, js } }, null, 2)+'\n');
console.log(`Built NAI Character Prompt ${version} (${Buffer.byteLength(js)} bytes).`);
