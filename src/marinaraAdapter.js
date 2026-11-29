// Same-origin request and card projection patterns adapted from Persona Adapter (MIT).
export function characterFields(record) {
  let d = record?.data;
  try { if (typeof d === 'string') d = JSON.parse(d); } catch { throw new Error('캐릭터 카드 JSON을 읽을 수 없습니다.'); }
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new Error('캐릭터 카드 형식이 올바르지 않습니다.');
  const string = x => typeof x === 'string' ? x : '';
  return { name: string(d.name), description: string(d.description), appearance: string(d.extensions?.appearance) };
}
export function sourceLabel(name, comment, fallback) {
  const title = typeof comment === 'string' ? comment.trim().replace(/\s+/g, ' ') : '';
  const displayName = typeof name === 'string' && name.trim() ? name.trim() : fallback;
  return title ? `${displayName} (${title})` : displayName;
}
export function personaFields(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('페르소나 형식이 올바르지 않습니다.');
  const string = x => typeof x === 'string' ? x : '';
  return { name: string(record.name), description: string(record.description), appearance: string(record.appearance) };
}
export function languageConnections(rows) {
  if (!Array.isArray(rows)) throw new Error('LLM 연결 목록 형식이 올바르지 않습니다.');
  // Same eligibility rule as Marinara's connection-filters.ts; do not guess from model names.
  return rows.filter(c => !['image_generation', 'video_generation', 'audio', 'decision'].includes(c.provider))
    .map(c => ({ id: c.id, name: c.name || '이름 없는 연결', model: typeof c.model === 'string' ? c.model : '',
      isDefault: c.isDefault === true || c.isDefault === 'true' }));
}
export function chooseConnection(rows) {
  if (!Array.isArray(rows)) throw new Error('LLM 연결 목록 형식이 올바르지 않습니다.');
  const connection = rows.find(c => c.isDefault === true || c.isDefault === 'true');
  if (!connection) throw new Error('Marinara 설정에서 사용할 LLM 연결을 기본 연결로 지정해주세요.');
  // Leave model eligibility to the host: some local providers support a default model without a model string.
  return { id: connection.id, name: connection.name || '기본 연결' };
}
export function createMarinaraAdapter(marinara) {
  async function request(path, body, signal) {
    let response;
    try {
      response = await marinara.fetch(`/api${path}`, { method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'x-marinara-csrf': '1' },
        credentials: 'same-origin', cache: 'no-store', signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    } catch (e) {
      if (signal?.aborted) throw e;
      throw new Error('Marinara에 연결할 수 없습니다. 연결 상태를 확인해주세요.');
    }
    if (!response.ok) {
      if ([401, 403].includes(response.status)) throw new Error('로그인 상태와 확장 권한 승인을 확인해주세요.');
      if (response.status === 429) throw new Error('요청 한도에 도달했습니다. 잠시 후 다시 시도해주세요.');
      throw new Error(`Marinara 요청 실패 (${response.status}). 선택한 LLM 연결과 모델 설정을 확인해주세요.`);
    }
    try { return await response.json(); } catch { throw new Error('Marinara 응답을 읽을 수 없습니다.'); }
  }
  return {
    async listCharacters(signal) {
      const characters = new Map();
      let offset = 0;
      while (true) {
        signal?.throwIfAborted();
        const page = await request(`/characters?includeBuiltIn=true&limit=100&offset=${offset}`, undefined, signal);
        signal?.throwIfAborted();
        // Marinara 2.5.3 always returns a bounded page; older hosts may return an array.
        const legacy = Array.isArray(page);
        const rows = legacy ? page : page?.items;
        if (!Array.isArray(rows) || (!legacy && (typeof page.hasMore !== 'boolean' ||
          page.offset !== offset || !Number.isSafeInteger(page.limit) || page.limit <= 0 || rows.length > page.limit))) {
          throw new Error('캐릭터 목록 형식이 올바르지 않습니다.');
        }
        const before = characters.size;
        for (const row of rows) {
          if (!row || typeof row.id !== 'string' || !row.id) throw new Error('캐릭터 목록 형식이 올바르지 않습니다.');
          let name; try { name = characterFields(row).name; } catch { name = ''; }
          characters.set(row.id, { id: row.id, name: name || row.name || '이름 없는 캐릭터', label: sourceLabel(name || row.name, row.comment, '이름 없는 캐릭터') });
        }
        if (legacy || !page.hasMore) return [...characters.values()];
        if (!rows.length || characters.size === before || !Number.isSafeInteger(offset + page.limit)) {
          throw new Error('캐릭터 목록의 다음 페이지를 불러올 수 없습니다. 다시 열어주세요.');
        }
        offset += page.limit;
      }
    },
    async listPersonas(signal) {
      const rows = await request('/characters/personas/list', undefined, signal);
      if (!Array.isArray(rows)) throw new Error('페르소나 목록 형식이 올바르지 않습니다.');
      return rows.map(row => ({ id: row.id, name: row.name || '이름 없는 페르소나', label: sourceLabel(row.name, row.comment, '이름 없는 페르소나') }));
    },
    async readPersona(id, signal) { return personaFields(await request(`/characters/personas/${encodeURIComponent(id)}`, undefined, signal)); },
    async listConnections(signal) { return languageConnections(await request('/connections', undefined, signal)); },
    async readCharacter(id, signal) { return characterFields(await request(`/characters/${encodeURIComponent(id)}`, undefined, signal)); },
    async connection(signal) { return chooseConnection(await request('/connections', undefined, signal)); },
    async generate(connectionId, messages, signal) {
      signal?.throwIfAborted();
      if (messages.some(m => m.content.length > 500000)) throw new Error('입력 내용이 Marinara 요청 길이 제한을 초과합니다.');
      const runId = crypto.randomUUID();
      const abort = () => {
        // Only this extension's raw run; never the active chat's abort endpoint.
        request('/generate/raw/abort', { runId, connectionId }, AbortSignal.timeout(5000)).catch(() => {});
      };
      signal?.addEventListener('abort', abort, { once: true });
      try {
        const result = await request('/generate/raw', { connectionId, runId, messages, streaming: false, parameters: { maxTokens: 8192 } }, signal);
        if (typeof result?.content !== 'string' || !result.content.trim()) throw new Error('LLM 응답이 비어 있거나 취소되었습니다. 다시 생성해주세요.');
        return result.content;
      } finally { signal?.removeEventListener('abort', abort); }
    }
  };
}
