# 컴활 1급 필기 CBT (2인 학습)

컴퓨터활용능력 1급 필기를 둘이 같이 준비하는 웹앱. 실제 상시 CBT 화면 구조를 따르는 모의고사, 단원별 강의·기출 스테이지, 약점 위주 객관식 N제 드릴, AI 꼬리 질문을 한곳에서 쓴다.

- 접속: https://cbt.simplyimg.com (입장 번호가 있는 두 사람 전용)
- 설계 문서: [docs/DESIGN.md](docs/DESIGN.md) (아키텍처·데이터 모델·동기화·출제 알고리즘·보안). 화면 디자인 원칙은 [DESIGN.md](DESIGN.md), 제품 맥락은 [PRODUCT.md](PRODUCT.md).

## 기능

| 화면 | 하는 일 |
|---|---|
| 홈 `/` | 실전 모의고사 60문항, 공부하기 20문제(랜덤·주제·오답·북마크), 회차별 기출·필수 유형 세트, 방 피드와 통계 |
| 대기실 `/match/:id` | 둘이 같은 회차를 동시에 시작, 서로의 진행률이 실시간으로 보임 |
| 응시 `/attempt/:id` | CBT 레이아웃(답안 표기란·계산기·글자 크기), 시험 모드(제출 후 채점) / 연습 모드(바로 채점) |
| 결과 `/attempt/:id/result` | 과목별 점수·합격 판정, 문항별 내 답·짝의 답·해설·보기별 해설·코멘트·꼬리 질문 |
| 학습 모드 `/learn` | 18단원 강의(슬라이드·O/X 체크) → 단원 기출 5문제 스테이지(별 1~3개) → 오답 노트(두 번 연속 맞히면 졸업) |
| N제 드릴 `/drill` | 보기를 누르는 순간 채점·보기별 해설, "모르겠음", 문제마다 꼬리 질문. 주제별 숙련도로 약점·빈출 주제를 더 자주, 같은 주제는 연달아 내지 않음. 틀린 문제는 Anki(SM-2) 식으로 10분 → 1일 → 며칠 → 몇 주 뒤 다시. 모드: 추천 / 약점만 / 복습 / 과목·주제 선택, 10·20·50·무한 문제, 약점 리포트 |
| 실기 실습 `/practical` | Excel·Access 8개 단원의 과제, 항목별 채점과 풀이, 개인별 진도. 대한상공회의소 공개 예제를 참고한 창작 문항 |
| 질문 기록 `/qa` | 방의 꼬리 질문 기록, Codex 사용량(5시간·주간 한도) |

- 꼬리 질문: 문제(또는 강의 슬라이드)·보기별 정답/해설·학생이 고른 답을 맥락으로 Codex 에 묻는다. 앱 전체에서 한 번에 하나씩 차례로 묻고(큐), 기다리는 동안 다음 질문을 쌓거나 취소할 수 있다. 모델 선택, 경과 시간 표시.
- 진도(학습 모드·드릴 통계·복습 카드)는 사람마다 내 모든 기기에 자동 동기화되고, 짝의 진도도 읽기 전용으로 보인다.
- 키보드: 드릴·스테이지에서 `1`~`4` 고르기, `0` 모르겠음, `Enter` 다음, 맞힌 뒤 `1`/`2`/`3` 어려움·보통·쉬움.

## 구조

```
web/        Vite + React 19 + TypeScript → Cloudflare Pages "comhwal-cbt"
  src/pages/          화면 (learn/ 아래가 학습 모드·드릴)
  src/content.ts      강의·문제 목록 로더 (R2 → Worker /api/content, 입장 토큰 필요)
  src/learn/          강의 타입(lessons.ts), 스테이지 구성(flow.ts), 진도 저장·동기화(store.ts), 병합(merge.ts — Worker 와 공용)
  src/drill/          N제 드릴 출제 엔진(engine.ts), SM-2 스케줄러(srs.ts)
  src/askQueue.ts     꼬리 질문 큐
worker/     Hono → Cloudflare Worker "comhwal-cbt-api" (라우트 cbt.simplyimg.com/api/*, /img/*)
  schema.sql          D1 스키마
scripts/    문제 은행 파이프라인(Python), 콘텐츠 업로드(content.mjs)
content/    강의 원고·문제 목록 (gitignore — R2 에 올림)
data/       파이프라인 산출물: 문제 본문·그림·seed.sql (gitignore)
source/     원본 PDF (gitignore)
```

데이터: D1 `comhwal-cbt`(문제·세트·방·응시·답안·코멘트·꼬리 질문·학습 진도), R2 `comhwal-cbt`(강의·문제 목록 `content/content.json`, D1 적재용 `content/seed.sql`, 문제 그림 PNG, 회차 JSON 캐시) + Cache API.

**저장소에는 소스 코드만 있다.** 강의 원고와 문제(기출·필수 유형·예상 문제, 그림)는 git 에 넣지 않고 Cloudflare R2 에 둔다. 앱은 입장한 뒤 Worker 를 거쳐 받는다(`/api/content`, `/api/sets`, `/api/questions` 모두 입장 토큰 필요).

## 데이터 파이프라인

```bash
python3 -m venv .venv && .venv/bin/pip install pymupdf
.venv/bin/python -I scripts/parse_pdfs.py source/pdf data/parsed        # PDF → 문항 JSON + 그림 크롭
.venv/bin/python -I scripts/codex_jobs.py enrich                         # Codex: 해설·주제 분류·보기별 해설
MODEL=gpt-6.2-sol .venv/bin/python -I scripts/codex_jobs.py generate     # Codex: 예상 문제 생성 (완료 배치는 건너뜀)
.venv/bin/python -I scripts/build_bank.py                                # → data/bank/bank.json, seed.sql
sh scripts/sync_images.sh                                                # 운영 R2에 없는 그림만 업로드
python3 -I scripts/build_learn.py                                        # → content/learn-pool.json(스테이지), content/drill-pool.json(드릴)
node --experimental-strip-types scripts/content.mjs --seed              # content/ → R2 content/content.json, seed.sql → R2 content/seed.sql
```

강의 원고는 `content/lessons.ts`(타입은 `web/src/learn/lessons.ts`)에서 고치고 `scripts/content.mjs` 로 올린다. 배포 없이 바로 반영된다(브라우저는 매번 ETag 로 확인).

실기 실습 원본은 `content/practical.json`(git 제외)에 둔다. `node scripts/content.mjs --practical`로 창작 실기 문제만 R2에 올린다. 실습 모드에서 입력한 수식·SQL·VBA는 답안 형식과 비교한다. 공식 자료는 [공개 예제](https://license.korcham.net/co/examguide02Sub.do?cd=0103&mm=21&num=2941771)와 [2024–2026 출제기준](https://license.korcham.net/co/examguide04Sub.do?cd=0103&mm=21db&no=319940&pg=1)을 참고한다.

문제 은행을 바꾸면 `worker/wrangler.toml` 의 `BANK_VERSION` 을 올려 캐시를 무효화한다.

## 로컬 실행

```bash
cd worker && npm install
npx wrangler d1 execute comhwal-cbt --local --file=schema.sql
npx wrangler d1 execute comhwal-cbt --local --file=../data/bank/seed.sql
cd .. && node --experimental-strip-types scripts/content.mjs --local   # 강의·문제 목록을 로컬 R2 에
cd worker && npx wrangler dev            # http://127.0.0.1:8787
```

`content/`·`data/` 는 저장소에 없으므로, 처음 받은 사람은 파이프라인을 직접 돌리거나 콘텐츠를 따로 받아야 한다. 콘텐츠가 없어도 빌드는 되고, 학습 모드·드릴 화면만 "강의·문제를 받지 못했어요"를 보인다.

```bash
cd web && npm install && npm run dev    # http://localhost:5180, /api·/img 는 8787 로 프록시
```

- 8787 이 아닌 포트로 Worker 를 띄웠다면 `VITE_API_BASE=http://localhost:<포트> npm run dev`.
- 입장하려면 `worker/.dev.vars` 에 `MEMBER_PINS`(아래 비밀값)를 둔다. 꼬리 질문까지 쓰려면 `CODEX_PROXY_SECRET` 도.
- 검사: `cd web && npm run build` (tsc + vite), `cd worker && npx tsc --noEmit`.

## 비밀값

값은 저장소에 두지 않는다. 로컬은 gitignore 된 `worker/.dev.vars`, 운영은 `wrangler secret put`.

| 이름 | 어디 | 내용 |
|---|---|---|
| `MEMBER_PINS` | Worker secret | 입장 이름 → 4자리 번호 JSON (`{"이름":"번호", …}`) |
| `CODEX_PROXY_SECRET` | Worker secret | Codex 프록시(`CODEX_PROXY_URL`)와 공유하는 Bearer 비밀 |
| `CLOUDFLARE_API_TOKEN` | GitHub Actions secret | Workers Scripts·Workers Routes·Cloudflare Pages·D1 Edit·Workers R2 Storage(읽기, seed 적재용) 권한 |
| `CLOUDFLARE_ACCOUNT_ID` | GitHub Actions secret | Cloudflare 계정 ID |

```bash
cd worker && npx wrangler secret put MEMBER_PINS
npx wrangler secret put CODEX_PROXY_SECRET
```

비밀이 아닌 설정(`BANK_VERSION`, `MAIN_ROOM`, `CODEX_PROXY_URL`, `ALLOWED_ORIGINS`, D1·R2 바인딩)은 `worker/wrangler.toml` 에 있다.

## 배포

### 자동 배포 (GitHub Actions)
`main` 에 push 하면 `.github/workflows/deploy.yml` 이 바뀐 경로만 골라 Cloudflare 에 배포한다.

| 바뀐 경로 | 하는 일 |
|---|---|
| `worker/**`, `web/src/learn/merge.ts` | `npm ci` → `tsc --noEmit` → 필요한 테이블 생성(멱등) → `wrangler deploy` (Worker `comhwal-cbt-api`) |
| `web/**` | `npm ci` → `npm run build` → `wrangler pages deploy dist --project-name comhwal-cbt --branch main` |

- `merge.ts` 는 Worker 와 브라우저가 같이 쓰므로, 진도 형식이 바뀌면 Worker 도 함께 배포된다(옛 Worker 는 모르는 기록을 버리므로).
- 문제 은행 적재는 자동이 아니다: `node --experimental-strip-types scripts/content.mjs --seed` 로 seed.sql 을 R2 에 올린 뒤 Actions → Deploy → Run workflow 에서 `seed` 를 체크하면 R2 에서 받아 D1 에 적재하고 Worker 도 배포한다.
- 수동 전체 배포: Actions → Deploy → Run workflow. CLI: `gh workflow run deploy.yml --repo DWL21/comhwal-cbt -f seed=false`
- 배포는 `concurrency` 로 직렬화된다. `schema.sql` 의 새 테이블과 Worker 비밀값은 자동화하지 않으니 아래 수동 명령으로.

### 수동 배포
```bash
cd worker && npx wrangler d1 execute comhwal-cbt --remote --file=schema.sql
npx wrangler d1 execute comhwal-cbt --remote --file=../data/bank/seed.sql   # 로컬에 data/ 가 있을 때
npx wrangler deploy
cd ../web && npm run build && npx wrangler pages deploy dist --project-name comhwal-cbt --branch main
```

## 콘텐츠와 저작권

- 원본 PDF(`source/`), 파싱한 기출·필수 유형 문제와 그림(`data/`), 예상 문제, 강의 원고(`content/`)는 저장소에 없다. 시험 문제와 문제집의 저작권은 각 권리자에게 있다.
- 콘텐츠는 R2 에만 있고, 입장한 두 사람만 Worker 를 통해 받는다. 문제 그림(`/img/*`)은 `<img>` 로 불러야 해서 인증 없이 열려 있다(이름을 알아야 받을 수 있다).
