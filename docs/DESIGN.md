# 설계 문서

컴활 1급 필기 CBT 의 시스템 설계. 화면 디자인 원칙은 루트의 [DESIGN.md](../DESIGN.md) 를 본다.

## 1. 아키텍처

```
브라우저 (React SPA, localStorage)
  │  https://cbt.simplyimg.com
  ├─ 정적 파일 ──────────────► Cloudflare Pages "comhwal-cbt"
  └─ /api/*, /img/* ─────────► Cloudflare Worker "comhwal-cbt-api" (Hono)
                                 ├─ D1 "comhwal-cbt"   문제 은행·방·응시·답안·코멘트·꼬리 질문·학습 진도
                                 ├─ R2 "comhwal-cbt"   강의·문제 목록(content/content.json), seed.sql, 문제 그림 PNG, 회차 JSON 캐시
                                 ├─ Cache API          문제·세트 응답 (키에 BANK_VERSION)
                                 └─ Codex 프록시 ─────► 꼬리 질문 답 생성 (Bearer 비밀, Cloudflare Tunnel 뒤)
```

- 같은 출처: Pages 커스텀 도메인에 Worker 라우트(`/api/*`, `/img/*`)를 겹쳐 CORS 없이 호출한다. `*.pages.dev` 미리보기에서만 `workers.dev` 주소로 교차 출처 호출.
- D1 은 다른 학습 사이트와 같은 데이터베이스를 쓰되 테이블 이름으로 나뉜다.
- **콘텐츠는 git 이 아니라 R2.** 강의 원고(`units`, `parts`)와 문제 목록(`learnPool`, `drillPool`)은 `content/` → `scripts/content.mjs` → R2 `content/content.json`. Worker `/api/content` 가 입장 토큰을 확인하고 ETag 와 함께 내려준다. 웹은 학습 모드·드릴 화면을 `React.lazy` 로 불러오기 직전에 `loadContent()` 로 받는다(오프라인이면 Cache Storage 의 마지막 사본). 그래서 `lessons.ts`·`flow.ts`·`drill/engine.ts` 가 모듈을 불러올 때 계산하는 값도 채워진 콘텐츠를 본다. 문제 본문은 D1 에 있고, D1 적재용 `seed.sql` 도 R2 에서 CI 가 받아 쓴다.
- Worker 와 웹은 `web/src/learn/merge.ts` 를 공유한다(Worker 가 상대 경로로 import). 진도 형식은 한 곳에서만 정의된다.

## 2. 데이터 모델

### 문제 은행 (읽기 전용, `seed.sql` 로 적재)
- `questions(id, source, source_no, subject 1~3, topic, stem, table_json, code, options_json[4], answer 1~4, explanation, figures_json, options_figure, difficulty, option_notes[4])`
  - `source`: `2025-1`(상시 기출 회차) · `topic-01..06`(필수 유형) · `syn`(Codex 예상 문제).
  - `topic`: 과목 안의 주제(예: `쿼리·SQL`). 학습 모드 단원, 드릴 주제, 공부하기 필터가 모두 이 값을 쓴다.
- `sets(id, kind past|mock|topic, title, subtitle, ord, question_ids)`.
- 문제 응답은 `BANK_VERSION` 이 들어간 키로 Cache API·R2 에 캐시. 은행을 바꾸면 버전을 올린다.

### 방과 사람
- `rooms(code, name)`, `users(id, room_code, name, token)`. 토큰은 입장 시 발급하는 32자 난수, 이후 모든 인증 요청의 Bearer.

### 응시
- `attempts(id, user_id, room_code, set_id, mode exam|practice, match_id, question_ids, started_at, submitted_at, current_no, score_json)`
- `answers(attempt_id, qid, choice, flagged, correct)` — 연습 모드는 답할 때, 시험 모드는 제출 때 채점.
- `matches(id, room_code, set_id, host_id, status waiting|live|done)` — 대기실. 참가자 진행률은 폴링으로 본다.
- `comments`, `bookmarks`, `reports`(신고된 문제는 랜덤 출제에서 빠짐).

### 꼬리 질문
- `qa(room_code, user_id, qid, title, question, answer, ms)` — 방 단위로 두 사람이 같이 본다. `qid` 는 문제 id 또는 `lesson:단원:장`.
- `ask_cancel(key)` — 생각하는 중 취소 표시(하루 뒤 삭제).

### 학습 진도
- `learn_progress(user_id, state JSON, updated_at)` — 사람마다 한 행. `state` 형식은 `merge.ts` 의 `State`:

| 맵 | 키 → 값 |
|---|---|
| `lessons` | 단원 → 마지막 슬라이드·완료·O/X 체크 |
| `stages` | `단원-번호` → 최고 점수·별 |
| `answers` | 문제 id → 마지막 답·정답 여부·시도 수·연속 정답 |
| `wrong` | 문제 id → 연속 정답 수 (2 면 오답 노트 졸업) |
| `days` | `YYYY-MM-DD` → 그날 XP (`xp` 는 합계로 다시 계산) |
| `drill` | `과목\|주제` → `{n, ok, m(숙련도), at}`, `_count` 는 전체 푼 수 |
| `drillq` | 문제 id → SM-2 카드 `{topic, ease, ivl, learn, due, reps, lapses, at}` |

## 3. 진도 동기화와 병합 규칙

목표: 오프라인·여러 기기에서 각자 바꿔도 잃지 않고 합친다. 서버는 판단하지 않고 같은 병합 함수를 돌린다.

- **기록 단위 최신 변경이 이긴다.** 위 맵의 항목 하나(`drillq.<문제 id>` 등)가 단위다. 브라우저가 진도를 바꿀 때 `stampChanges` 가 값이 달라진 경로에 현재 시각을 `stamps[경로]` 로 찍는다.
- `merge(a, b)`: 모든 경로에 대해 stamp 가 큰 쪽 값을 쓴다. 값 없이 stamp 만 있으면 "지워짐"(오답 노트 졸업, 복습 카드 졸업)이며, 지운 것도 더 최신이면 이긴다.
- **초기화**: `resetAt` 보다 오래된 stamp 의 기록은 버린다. 다른 기기가 옛 기록을 올려도 되살아나지 않는다.
- 옛 형식(드릴 이전 진도)은 `normalize` 가 빈 `drill`/`drillq` 를 채운다. 반대로 옛 Worker 는 모르는 맵을 버리므로, 맵을 추가하면 Worker 를 같이 배포한다(워크플로가 `merge.ts` 변경을 Worker 변경으로 본다).
- 전송: 바뀌면 3초 뒤 `PUT /api/learn`(응답이 서버에서 합친 결과라 받아오기도 끝), 탭을 숨기거나 닫을 때 `keepalive` 로 한 번 더. 앱을 열 때와 2분 넘게 떠났다 돌아올 때 `GET /api/learn?rev=&seen=` — 내 버전과 짝의 최신 시각이 같으면 304.
- 서버는 합친 결과가 저장된 것과 같으면 쓰지 않는다. 크기 상한 1.5 MB.
- 짝의 진도는 같은 방 다른 사람의 `learn_progress` 를 읽기 전용으로 내려준다.

## 4. N제 드릴 출제 알고리즘 (`web/src/drill/engine.ts`)

문제 풀: `scripts/build_learn.py` 가 해설 있는 모든 문제(기출·필수 유형·예상 문제, 약 2,770개)를 주제별로 묶어 `content/drill-pool.json` 에 쓰고, R2 콘텐츠의 `drillPool` 로 올라간다. 주제마다 기출 원본 수(`past`)를 함께 둔다. 문제가 5개 미만인 주제는 분류 오류로 보고 뺀다. 본문은 화면이 `/api/questions?ids=` 로 한 문제씩 받아 채점하고, 엔진은 id·주제만 다룬다.

### 숙련도
- 주제마다 `m ∈ [0,1]`, 처음 0.5. 답할 때마다 `m ← 0.65·m + 0.35·(정답 ? 1 : 0)` (지수 이동 평균 — 최근 답일수록 무겁다).
- 약점 = 2문제 이상 풀고 `m < 0.7`.

### 다음 문제 고르기
1. **복습 먼저.** due 가 지난 복습 카드가 있으면 오래 기다린 순으로 낸다. 단 직전 2문제와 같은 주제, 직전 3문제에 나온 카드는 건너뛴다(복습 모드에서는 다른 게 없으면 같은 주제라도).
2. **새 문제 주제 가중치**
   `w(주제) = freq × (1 + 1.5 × (1 − m)) × 0.3^(최근 6문제 중 그 주제 수)`
   - `freq = 1 + past/20` (기출 2~48문제 → 1.1~3.4): 빈출 주제를 더 자주.
   - `1 + 1.5(1 − m)`: 숙련도 0 이면 2.5배, 1 이면 1배.
   - `0.3^n`: 최근에 나온 주제는 급격히 덜 뽑는다.
   - 직전 2문제의 주제는 후보에서 아예 뺀다(허용 주제가 2개 이하일 때만 예외). 그래서 같은 주제가 연달아 나오지 않는다(interleaving).
3. **주제 안에서**: 이번 회차에 낸 문제와 복습 카드(제 시간에만 나오도록)를 빼고, 아직 못 맞힌 문제를 70% 확률로 우선.
4. 모드: 추천(전체), 약점만(약점 주제, 3개 미만이면 숙련도 낮은 5개), 복습(due 카드만), 과목·주제 선택.
5. 회차 끝의 "틀린 문제 바로 다시"는 위 규칙과 별개로 그 목록을 그대로 다시 낸다.

### 기록
- 답하면 `recordAnswer`(학습 모드 정답률·XP·오답 노트에도 반영) + 주제 통계·숙련도 갱신.
- 틀리거나 "모르겠음"이면 복습 카드에 `again` 을 적용(새 카드면 10분 뒤 due).
- 맞히면 다음 문제로 넘어갈 때 고른 난이도(어려움/보통/쉬움)를 카드에 적용. 버튼에는 그 결과의 다음 복습까지 남은 시간이 보인다.

## 5. SM-2 스케줄러 (`web/src/drill/srs.ts`)

시스템프로그래밍 학습 사이트와 같은 코드. 시간 기준(ms)이라 "몇 문제 뒤"가 아니라 망각 곡선에 맞춰 다시 나온다.

- 카드 `{ease 2.5, ivl(일), learn, due(ms), reps, lapses}`.
- **학습 단계**(`learn ≥ 0`): 틀린 직후 10분 뒤. 다시 틀리면 또 10분. 맞히면 졸업 — 어려움·보통 1일 뒤, 쉬움 4일 뒤. 어려움은 ease −0.15.
- **복습 단계**(`learn = −1`): 다음 간격 = 어려움 `max(ivl+1, ivl×1.2)`(ease −0.15), 보통 `max(ivl+1, ivl×ease)`, 쉬움 `max(ivl+1, ivl×ease×1.3)`(ease +0.15). 3일 이상은 ±5% 흔들어 같은 날 몰리지 않게.
- **lapse**(복습 중 틀림): ease −0.2(최소 1.3), 간격 절반, 10분 뒤 다시 학습 단계.
- 목록에 없던 문제를 맞히면: 어려움이면 내일 한 번 더 보는 카드를 만들고, 보통·쉬움이면 카드를 만들지 않는다.
- 간격이 60일을 넘으면 졸업(카드 삭제). 동기화 기록이 끝없이 늘지 않는다.

## 6. 꼬리 질문 큐

- 브라우저 모듈 `askQueue.ts` 가 앱 전체에서 질문을 한 번에 하나씩 보낸다. 같은 문제의 앞 답이 D1 에 기록돼야 다음 질문의 맥락(최근 4개 문답)에 들어가기 때문. 다른 화면으로 가도 큐는 유지된다.
- 대기 중 취소는 큐에서 빼기만 한다. 생각하는 중 취소는 `fetch` 를 끊고(Worker 의 `request.signal` → 프록시 요청 중단 → Codex 중단, `enable_request_signal` 플래그) `/api/ask/cancel` 로 취소 표시를 남겨, 답이 늦게 와도 기록하지 않는다.
- 맥락: 문제는 Worker 가 D1 에서 직접 읽어 만든다(지문·표·코드·보기별 해설·정답·학생 답·해설). 화면이 보낸 텍스트는 강의 슬라이드(`lesson:`)에만 쓴다(8,000자 상한). 드릴의 꼬리 질문도 문제 id 로 묻기 때문에 같은 경로다.
- 모델은 화면에서 고르고(`codexModel`) 프록시에 그대로 넘긴다. 답과 경과 시간은 `qa` 에 방 단위로 남는다.

## 7. 보안 모델

- **입장**: 방은 두 사람 전용(`MAIN_ROOM`). 이름을 고르고 4자리 번호를 넣으면 Worker 가 `MEMBER_PINS`(secret)와 비교해 토큰을 준다. 같은 이름으로 5번 틀리면 1분 잠금(isolate 메모리 기준이라 강한 방어는 아니다 — 번호는 짧은 편의용 장벽이다). 주 방에는 이름만으로 들어오는 `/api/rooms/:code/join` 이 막혀 있고, 새 방을 만드는 API 는 없다.
- **인증**: 그 밖의 모든 개인 데이터 API 는 Bearer 토큰 → `users` 조회. 방 데이터는 `room_code` 로, 진도는 `user_id` 로 범위를 제한한다. 401 이면 브라우저가 세션을 지운다.
- **콘텐츠 접근**: 강의·문제 목록(`/api/content`)과 문제 은행(`/api/sets`, `/api/questions`)은 입장 토큰이 있어야 받는다. 인증 없이 열린 것은 `/api/health` 와 문제 그림 `/img/*`(`<img>` 태그로 불러야 해서) 뿐이다. 저장소에는 콘텐츠가 없다.
- **비밀값**: `MEMBER_PINS`, `CODEX_PROXY_SECRET` 은 Worker secret, Cloudflare 토큰은 GitHub Actions secret. 로컬은 gitignore 된 `worker/.dev.vars`. 저장소·기록에는 값이 없다.
- **Codex 비용 보호**: `/api/ask` 는 인증 필요, 질문 2,000자·맥락 8,000자 상한. 프록시가 429 를 주면 "질문이 몰려 있어요"로 돌려준다.
- **CORS**: `ALLOWED_ORIGINS`(운영 도메인·Pages 주소), `*.comhwal-cbt-52a.pages.dev` 미리보기, `http://localhost*` 만 반사하고 그 밖은 첫 허용 출처를 돌려준다(브라우저가 거부). 인증은 쿠키가 아니라 Bearer 헤더라 CSRF 표면이 없다.
- **입력 검증**: 문제 id 는 `^[\w-]+$`, 그림 이름은 `^[\w.-]+\.png$`, D1 쿼리는 모두 바인딩 파라미터. 진도 PUT 은 크기 상한과 `normalize` 로 형식을 강제한다.
