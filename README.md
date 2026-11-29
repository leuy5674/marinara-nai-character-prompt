# NAI Character Prompt

Marinara Engine의 캐릭터 또는 페르소나에서 외형 정보를 읽어 NovelAI Diffusion V5용 영어 Character Prompt를 작성하는 독립 확장입니다. 이미지 생성 기능은 없습니다.

## 기능

- 캐릭터·페르소나 통합 목록에서 대상 하나 선택
- `이름 (제목/설명)` 표시
- Marinara에 저장된 LLM API 연결 선택
- Danbooru 스타일의 영어 태그 우선, 세밀한 표현이 필요하면 영어 자연어 사용
- 결과 직접 수정·복사, 명시적 제외 요소는 별도 Undesired Content로 표시

## 설치

1. Marinara 서버 `.env`에 `ENABLE_EXTERNAL_EXTENSIONS=true`를 설정하고 재시작합니다.
2. Settings → Advanced → Danger Zone → Allow third-party extension imports를 켭니다.
3. GitHub Releases에서 **nai-character-prompt-v1.3.1.zip**을 받아 Settings → Addons → External Extensions에서 가져옵니다. GitHub가 자동으로 제공하는 Source code ZIP은 설치 파일이 아닙니다.
4. Full page access 권한과 코드를 확인하고 새 버전의 hash를 승인·활성화합니다. 원격 접속에서는 Marinara의 Admin Access 설정이 필요할 수 있습니다.
5. 오른쪽 아래 **NAI Prompt**를 열어 대상과 LLM 연결을 선택하고 **프롬프트 생성**을 누릅니다.

대안으로 `dist/nai-character-prompt.marinara-extension.json` 한 파일을 가져올 수도 있습니다. 같은 확장을 중복 설치하지 마세요. 업데이트 후 기존 항목이 별도로 남으면 하나만 활성화하세요.

## 사용 방식

기본 연결이 있으면 자동 선택하며, 다른 저장된 텍스트 생성용 연결로 바꿀 수 있습니다. 생성에는 선택한 LLM을 두 번 호출하므로 해당 연결의 사용량이 발생합니다.

Description과 Appearance에서 시각 정보를 추출한 뒤 원문과 대조하여 정리합니다. 출력 순서는 Subject → 전체 체형 → 머리/눈/피부/세부 체형 → 의상 → 구도 → 행동 → 표정 → 텍스트입니다. 명시적 제외 요소는 별도 결과로 분리합니다.

일반 결과는 NAI의 개별 Character Prompt에, 마이너스 태그는 해당 캐릭터의 Undesired Content에 붙여 넣으세요. 의상은 위에서 아래로, 구도·행동·표정은 전체에서 세부로 정리하도록 지시합니다. 텍스트 내용은 원문을 보존합니다.

텍스트 표기는 `text:(내용)`입니다. [NovelAI 공식 문서](https://docs.novelai.net/en/image/textrendering/)는 마지막 `Text: 내용`을 권장하므로 필요하면 결과 영역에서 수정할 수 있습니다. [개별 캐릭터 프롬프트 안내](https://docs.novelai.net/en/image/multiplecharacters/)도 참고하세요.

## 정보 처리와 제한

- 선택한 대상의 Description과 Appearance만 생성 입력으로 전달합니다. 제목/설명란은 목록 구분에만 사용합니다.
- 기존 Marinara 서버를 통해 사용자가 선택한 LLM 제공자에게 입력이 전달됩니다. 서버에 설정된 fallback 정책도 적용될 수 있습니다.
- API 키를 입력받거나 저장하지 않습니다. 캐릭터·페르소나와 채팅 메시지의 저장 API를 호출하지 않습니다.
- 결과는 메모리에만 보관합니다. 페이지를 새로고침하기 전에 필요한 결과를 복사하세요.
- 대상이나 연결을 바꾸면 기존 결과를 초기화하고 진행 중인 작업을 취소합니다. 창을 닫으면 작업은 계속되며 확장을 비활성화하면 취소하고 UI를 제거합니다.
- 작업 제한 시간은 180초입니다. 실패 시 오류를 표시하며 자동 재시도하지 않습니다.
- 태그 선택과 의미 판단은 LLM에 의존합니다. 표준 태그의 실재 여부나 NAI 인식 효과를 검증하지 않으므로 결과를 확인하세요. 원문 근거 문자열·출력 구조·일부 모순을 코드로 검사하지만 외형 추측과 인젝션을 완전히 차단한다고 보장하지 않습니다.

## 개발

Node.js 22 이상, ZIP 패키징에는 `zip` 명령이 필요합니다. 런타임 외부 라이브러리는 사용하지 않습니다.

```sh
npm ci
npm run build
npm test
npx playwright install chromium
npm run test:browser
npm run package
```

`CHROME_PATH` 환경 변수로 별도 Chrome 실행 파일을 지정할 수도 있습니다. 테스트는 합성 입력과 재현 응답만 사용하며 실제 계정이나 LLM 연결이 필요하지 않습니다.

- `src/marinaraAdapter.js`: Marinara 조회 및 독립 LLM 요청
- `src/promptRules.js`, `generator.js`, `normalizer.js`: 플랫폼 독립 변환
- `src/ui.js`, `style.css`: 선택·생성·편집·복사 화면
- `dist/`: 설치 파일
- `release/`: 생성된 설치 ZIP 및 소스 ZIP

Marinara v2.5.1 공식 소스의 API 형식을 기준으로 확인했습니다. 브라우저 테스트는 재현한 호스트에서 실행하며 모든 Marinara 버전이나 실제 LLM의 품질을 보장하지 않습니다.

## GitHub 배포

이 프로젝트 폴더를 저장소의 루트로 사용하세요. `npm run package` 후 `release/nai-character-prompt-v1.3.1.zip`을 GitHub Release의 설치용 첨부 파일로 올리면 됩니다. `release/nai-character-prompt-v1.3.1-source.zip`은 소스 공유용입니다. 패키징은 명시한 파일만 포함합니다. GitHub Actions는 빌드·테스트를 수행하며 Release를 자동으로 게시하지 않습니다.

## 라이선스

MIT. [LICENSE](LICENSE)와 재사용 코드의 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)를 함께 유지해주세요.

## Marinara 2.5.3 호환 업데이트

캐릭터 목록의 페이지 응답(items, limit, offset, hasMore)을 끝까지 읽습니다. 이전 배열 응답도 지원합니다. 캐릭터 내용은 선택 후 개별 조회하며 원본과 채팅을 수정하지 않습니다.

2.5.3 공식 소스와 모의 API 기반 테스트를 통과했으며, 사용자 환경에서도 작동 확인을 받았습니다.
