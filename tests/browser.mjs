import { chromium, expect } from '@playwright/test';
import { readFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { SHAPE } from '../src/promptRules.js';
const server = createServer((req, res) => { res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><html><body style="background:#17201b;color:white"><button id="host">Host</button></body></html>'); });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
try {
  const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await context.newPage(); const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.evaluate(shape => {
    window.fx = { requests: [], delay: 0, failure: '', negative: false, noConnection: false, emptyList: false, cleanups: [], shape, cards: {
      a: { comment: '구분용 제목', data: JSON.stringify({ name: '테스트 캐릭터 A', description: 'girl, blue eyes, long hair, no glasses', extensions: { appearance: 'white blouse, black skirt' } }) },
      b: { data: JSON.stringify({ name: '채팅에 없는 캐릭터 B', description: 'boy, green eyes', extensions: {} }) },
      empty: { data: JSON.stringify({ name: '빈 캐릭터' }) }
    } };
    window.marinara = { onCleanup: fn => fx.cleanups.push(fn), async fetch(path, options) {
      fx.requests.push({ path, method: options.method, body: options.body });
      const respond = data => new Response(JSON.stringify(data));
      if (path.startsWith('/api/characters?includeBuiltIn=true&limit=100&offset=')) {
        const offset = Number(new URL(path, 'http://test').searchParams.get('offset'));
        const rows = fx.emptyList ? [] : Object.entries(fx.cards).map(([id, row]) => ({ id, ...row }));
        return respond({ items: rows.slice(offset, offset + 2), limit: 2, offset, hasMore: offset + 2 < rows.length });
      }
      if (path === '/api/characters/personas/list') return respond([{ id: 'a', name: '같은 ID의 페르소나', comment: '여행자' }]);
      if (path === '/api/characters/personas/a') return respond({ name: '같은 ID의 페르소나', description: 'boy, green eyes', appearance: '', personality: 'UNRELATED_SECRET' });
      if (path === '/api/connections') return respond(fx.noConnection ? [] : [{ id: 'main', name: 'Main', isDefault: true }, { id: 'alt', name: 'Other LLM', model: 'test-model', provider: 'custom' }, { id: 'image', name: 'Image', provider: 'image_generation' }]);
      if (path.startsWith('/api/characters/')) {
        if (fx.failure === 'detail') return new Response('', { status: 500 });
        return respond(fx.cards[path.split('/').pop()]);
      }
      if (path === '/api/generate/raw/abort') return respond({ aborted: true });
      if (path === '/api/generate/raw') {
        const failure = fx.failure, delay = fx.delay;
        if (delay) await new Promise((resolve, reject) => {
          const timer = setTimeout(resolve, delay);
          options.signal.addEventListener('abort', () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
        });
        if (failure === 'http') return new Response('', { status: 500 });
        if (failure === 'json') return respond({ content: '{bad' });
        const data = JSON.parse(JSON.parse(options.body).messages[1].content), result = structuredClone(fx.shape);
        const item = value => ({ value, evidence: value });
        if (data.source.description.includes('boy')) { result.subject = [item('boy')]; result.appearance.eyes = [item('green eyes')]; }
        else { result.subject = [item('girl')]; result.appearance.hair = [item('long hair')]; result.appearance.eyes = [item('blue eyes')]; result.attire = [item('white blouse'), item('black skirt')]; }
        if (fx.negative) result.negative = [{ value: 'glasses', evidence: 'no glasses' }];
        return respond({ content: JSON.stringify(result) });
      }
      throw Error('Unexpected API: ' + path);
    } };
  }, SHAPE);
  const original = await page.evaluate(() => JSON.stringify(fx.cards));
  await page.addScriptTag({ content: await readFile(new URL('../dist/extension.js', import.meta.url), 'utf8') });
  await page.getByRole('button', { name: 'NAI Prompt', exact: true }).click();
  const select = page.locator('#character'), generate = page.getByRole('button', { name: '프롬프트 생성', exact: true });
  const result = page.locator('#result'), status = page.locator('.status');
  await expect(select.locator('option')).toHaveCount(5); await expect(generate).toBeDisabled();
  await expect(select.locator('option[value="character:a"]')).toHaveText('테스트 캐릭터 A (구분용 제목)');
  await expect(select.locator('option[value="persona:a"]')).toHaveText('같은 ID의 페르소나 (여행자)');
  await expect(page.locator('#connection option')).toHaveCount(3);
  await expect(page.locator('#connection')).toHaveValue('main');
  await select.selectOption('persona:a'); await page.locator('#connection').selectOption('alt'); await generate.click();
  await expect(status).toHaveText('생성 완료'); await expect(result).toHaveValue('boy, green eyes');
  const personaCalls = await page.evaluate(() => fx.requests.filter(r => r.path === '/api/generate/raw').map(r => JSON.parse(r.body)));
  assert.equal(personaCalls.length, 2); assert.ok(personaCalls.every(r => r.connectionId === 'alt'));
  assert.ok(personaCalls.every(r => !JSON.stringify(r).includes('UNRELATED_SECRET')));
  await page.locator('#connection').selectOption('main'); await expect(result).toHaveValue('');
  await select.selectOption('character:a'); await generate.click(); await expect(status).toHaveText('생성 완료');
  await expect(result).toHaveValue('girl, long hair, blue eyes, white blouse, black skirt');
  await expect(page.locator('#negative')).toBeHidden();
  await result.fill('girl, edited hair'); await page.getByRole('button', { name: '복사', exact: true }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'girl, edited hair');
  await select.selectOption('character:b'); await expect(result).toHaveValue(''); await generate.click();
  await expect(result).toHaveValue('boy, green eyes');
  await select.selectOption('character:empty'); await generate.click(); await expect(status).toContainText('모두 비어');
  await select.selectOption('character:a'); await page.evaluate(() => { fx.negative = true; }); await generate.click();
  await expect(status).toHaveText('생성 완료'); await expect(page.locator('#negative')).toHaveValue('glasses');
  await page.getByRole('button', { name: '마이너스 태그 복사' }).click(); assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'glasses');
  for (const failure of ['http', 'json', 'detail']) {
    await page.evaluate(v => { fx.failure = v; }, failure); await generate.click(); await expect(status).toHaveClass(/error/); await expect(generate).toBeEnabled(); await expect(result).toHaveValue('');
  }
  await page.evaluate(() => { fx.failure = ''; });
  await page.locator('#connection').selectOption(''); await expect(generate).toBeDisabled();
  await page.locator('#connection').selectOption('main');
  await page.evaluate(() => { fx.noConnection = false; fx.negative = false; fx.delay = 300; });
  const beforeCancel = await page.evaluate(() => fx.requests.filter(r => r.path === '/api/generate/raw').length);
  await generate.click(); await expect.poll(() => page.evaluate(() => fx.requests.filter(r => r.path === '/api/generate/raw').length)).toBeGreaterThan(beforeCancel);
  await select.selectOption('character:b'); await page.waitForTimeout(450); await expect(result).toHaveValue(''); await expect(generate).toBeEnabled();
  assert.ok(await page.evaluate(() => fx.requests.some(r => r.path === '/api/generate/raw/abort')));
  const beforeConnectionChange = await page.evaluate(() => fx.requests.filter(r => r.path === '/api/generate/raw').length);
  await generate.click(); await expect.poll(() => page.evaluate(() => fx.requests.filter(r => r.path === '/api/generate/raw').length)).toBeGreaterThan(beforeConnectionChange);
  await page.locator('#connection').selectOption('alt'); await page.waitForTimeout(450); await expect(result).toHaveValue('');
  await generate.click(); await result.fill('manual edit'); await expect(status).toContainText('직접 수정'); await expect(result).toHaveValue('manual edit');
  // Clipboard denial selects text and explains manual copy.
  await page.evaluate(() => { Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async () => { throw Error('denied'); } }); });
  await page.getByRole('button', { name: '복사', exact: true }).click(); await expect(status).toContainText('직접 복사');
  // Deterministic virtual time for the 180-second overall timeout.
  await page.clock.install(); await page.evaluate(() => { fx.delay = 999999; }); await generate.click();
  await expect(status).toContainText('분석'); await page.clock.runFor(180100); await expect(status).toContainText('시간이 초과'); await expect(generate).toBeEnabled();
  await page.clock.resume(); await page.evaluate(() => { fx.delay = 0; });
  await generate.click(); await expect(status).toHaveText('생성 완료');
  await mkdir(new URL('artifacts/', import.meta.url), { recursive: true });
  await page.screenshot({ path: fileURLToPath(new URL('artifacts/desktop.png', import.meta.url)) });
  await page.setViewportSize({ width: 375, height: 740 });
  const bounds = await page.locator('section').boundingBox(); assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 375);
  await page.screenshot({ path: fileURLToPath(new URL('artifacts/mobile.png', import.meta.url)) });
  assert.equal(await page.evaluate(() => JSON.stringify(fx.cards)), original);
  const requests = await page.evaluate(() => fx.requests);
  assert.ok(requests.every(r => ['/api/characters?includeBuiltIn=true&limit=100&offset=0', '/api/characters?includeBuiltIn=true&limit=100&offset=2', '/api/connections', '/api/characters/personas/list', '/api/characters/personas/a', '/api/generate/raw', '/api/generate/raw/abort'].includes(r.path) || /^\/api\/characters\/(a|b|empty)$/.test(r.path)));
  assert.ok(requests.filter(r => r.method !== 'GET').every(r => r.path.startsWith('/api/generate/raw')));
  await page.evaluate(() => { fx.delay = 10000; }); await generate.click();
  await page.evaluate(() => { fx.cleanups.forEach(fn => fn()); });
  await expect(page.locator('#marinara-nai-character-prompt')).toHaveCount(0); await expect(page.locator('#host')).toBeVisible();
  assert.deepEqual(errors, []);
  console.log('Browser checks passed: selection, generation, editing, copy/fallback, conditional negative, errors, source-change cancellation, timeout, readonly request allowlist, responsive layout, cleanup.');
} finally { await browser.close(); await new Promise(resolve => server.close(resolve)); }
