import { createMarinaraAdapter } from './marinaraAdapter.js';
import { generatePrompt } from './generator.js';
export function mount(marinara, css) {
  if (!marinara?.fetch || !marinara?.onCleanup) throw new Error('NAI Character Prompt requires Full page access.');
  const adapter = createMarinaraAdapter(marinara);
  const host = document.createElement('div'); host.id = 'marinara-nai-character-prompt';
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style'); style.textContent = css; root.append(style);
  const el = (tag, text, parent) => { const n = document.createElement(tag); if (text) n.textContent = text; parent?.append(n); return n; };
  const launcher = el('button', 'NAI Prompt', root); launcher.className = 'launcher';
  const panel = el('section', '', root); panel.hidden = true; panel.setAttribute('aria-label', 'NAI Character Prompt');
  const header = el('header', '', panel); el('strong', 'NAI Character Prompt', header);
  const close = el('button', '×', header); close.setAttribute('aria-label', '닫기');
  const label = el('label', '캐릭터 / 페르소나', panel); label.htmlFor = 'character';
  const select = el('select', '', panel); select.id = 'character'; select.disabled = true;
  const connectionLabel = el('label', 'LLM API 연결', panel); connectionLabel.htmlFor = 'connection';
  const connectionSelect = el('select', '', panel); connectionSelect.id = 'connection'; connectionSelect.disabled = true;
  const hint = el('p', '선택한 대상 하나의 외형만 변환합니다.', panel); hint.className = 'hint';
  const generate = el('button', '프롬프트 생성', panel); generate.className = 'primary'; generate.disabled = true;
  const resultLabel = el('label', 'Character Prompt', panel); resultLabel.htmlFor = 'result';
  const result = el('textarea', '', panel); result.id = 'result'; result.rows = 6; result.spellcheck = false;
  const copy = el('button', '복사', panel); copy.disabled = true;
  const negativeBox = el('div', '', panel); negativeBox.hidden = true;
  const negativeLabel = el('label', 'Character Undesired Content', negativeBox); negativeLabel.htmlFor = 'negative';
  const negative = el('textarea', '', negativeBox); negative.id = 'negative'; negative.rows = 2; negative.spellcheck = false;
  const copyNegative = el('button', '마이너스 태그 복사', negativeBox);
  const status = el('p', '', panel); status.className = 'status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
  document.body.append(host);
  let alive = true, initialized = false, busy = false, sequence = 0, controller, activeTimer;
  const sources = new Map();
  function message(text, error = false) { status.textContent = text; status.classList.toggle('error', error); }
  function cancel() { sequence++; clearTimeout(activeTimer); activeTimer = null; controller?.abort(); controller = null; busy = false; }
  function controls() { generate.disabled = !select.value || !connectionSelect.value || busy; copy.disabled = !result.value.trim(); copyNegative.disabled = !negative.value.trim(); }
  function reset() { result.value = ''; negative.value = ''; negativeBox.hidden = true; controls(); }
  async function run(work, apply, timeout = 180000) {
    cancel(); const ticket = sequence; controller = new AbortController(); const own = controller;
    let timedOut = false; busy = true; controls();
    const timer = activeTimer = setTimeout(() => { timedOut = true; own.abort(); }, timeout);
    try {
      const value = await work(own.signal);
      if (alive && ticket === sequence && !own.signal.aborted) apply(value);
    } catch (e) {
      if (alive && ticket === sequence) message(timedOut ? '요청 시간이 초과되었습니다. 다시 시도해주세요.' : e.message || '요청에 실패했습니다.', true);
    } finally {
      clearTimeout(timer); if (activeTimer === timer) activeTimer = null;
      if (alive && ticket === sequence) { busy = false; controller = null; controls(); }
    }
  }
  function load() {
    message('캐릭터·페르소나와 연결 목록을 불러오는 중…'); select.disabled = connectionSelect.disabled = true;
    run(signal => Promise.all([adapter.listCharacters(signal), adapter.listPersonas(signal), adapter.listConnections(signal)]), ([characters, personas, connections]) => {
      select.replaceChildren(); sources.clear();
      const placeholder = el('option', '캐릭터 또는 페르소나 선택', select); placeholder.value = '';
      for (const [kind, label, rows] of [['character', '캐릭터', characters], ['persona', '페르소나', personas]]) {
        if (!rows.length) continue;
        const group = el('optgroup', '', select); group.label = label;
        for (const row of rows) {
          const key = `${kind}:${row.id}`; sources.set(key, { kind, id: row.id });
          const option = el('option', row.label, group); option.value = key;
        }
      }
      connectionSelect.replaceChildren();
      const connectionPlaceholder = el('option', connections.length ? 'LLM 연결 선택' : '저장된 LLM 연결이 없습니다', connectionSelect); connectionPlaceholder.value = '';
      for (const row of connections) {
        const option = el('option', `${row.name}${row.model ? ` · ${row.model}` : ''}${row.isDefault ? ' (기본)' : ''}`, connectionSelect); option.value = row.id;
      }
      connectionSelect.value = connections.find(c => c.isDefault)?.id || '';
      initialized = true; select.disabled = connectionSelect.disabled = false;
      message(!sources.size ? 'Marinara에서 캐릭터 또는 페르소나를 등록해주세요.' : !connections.length ? 'Marinara에서 LLM 연결을 등록해주세요.' : '');
    }, 30000);
  }
  launcher.onclick = () => { panel.hidden = !panel.hidden; if (!panel.hidden) { if (!initialized) load(); else select.focus(); } };
  close.onclick = () => { panel.hidden = true; launcher.focus(); };
  root.addEventListener('keydown', event => { if (event.key === 'Escape') close.click(); });
  select.onchange = () => { cancel(); reset(); message(''); };
  connectionSelect.onchange = () => { cancel(); reset(); message(''); };
  result.oninput = negative.oninput = controls;
  generate.onclick = () => {
    if (!select.value || !connectionSelect.value || busy) return;
    const selected = sources.get(select.value), connectionId = connectionSelect.value;
    if (!selected) return;
    reset(); message('외형 정보를 분석하고 프롬프트를 생성하는 중…');
    // Textareas stay editable, but a later response must not overwrite edits.
    const beforeResult = result.value, beforeNegative = negative.value;
    run(async signal => {
      const source = await (selected.kind === 'persona' ? adapter.readPersona(selected.id, signal) : adapter.readCharacter(selected.id, signal));
      return generatePrompt(adapter, connectionId, source, signal);
    }, value => {
      if (result.value !== beforeResult || negative.value !== beforeNegative) { message('직접 수정한 내용을 보존했습니다. 새 결과를 받으려면 다시 생성해주세요.'); return; }
      result.value = value.prompt; negative.value = value.negative; negativeBox.hidden = !value.negative;
      message('생성 완료');
    });
  };
  async function copyText(area) {
    const ticket = sequence;
    try { await navigator.clipboard.writeText(area.value); if (alive && ticket === sequence) message('복사했습니다.'); }
    catch { if (alive && ticket === sequence) { area.focus(); area.select(); message('자동 복사에 실패했습니다. 선택된 텍스트를 직접 복사해주세요.', true); } }
  }
  copy.onclick = () => copyText(result); copyNegative.onclick = () => copyText(negative);
  marinara.onCleanup(() => { alive = false; cancel(); host.remove(); });
}
