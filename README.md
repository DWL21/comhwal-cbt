# 컴활 1급 필기 CBT (2인 학습)

실제 상시 CBT 화면 구조를 따르는 컴퓨터활용능력 1급 필기 학습 웹앱. 둘이 같은 회차를 동시에(대기실·실시간 진행률) 또는 각자 풀고, 결과 화면에서 문항별 답·해설·코멘트로 복습한다.

- 접속: https://cbt.simplyimg.com
- 프론트: `web/` (Vite + React) → Cloudflare Pages `comhwal-cbt`
- 백엔드: `worker/` (Hono) → Worker `comhwal-cbt-api`, 라우트 `cbt.simplyimg.com/api/*`, `/img/*`
- 데이터: D1 `comhwal-cbt`(문제·응시·답안·코멘트), R2 `comhwal-cbt`(그림 PNG, 회차 JSON 캐시) + Cache API

## 데이터 파이프라인
```bash
python3 -m venv .venv && .venv/bin/pip install pymupdf
.venv/bin/python -I scripts/parse_pdfs.py source/pdf data/parsed        # PDF → 문항 JSON + 그림 크롭
.venv/bin/python -I scripts/codex_jobs.py enrich                         # Codex: 해설·주제 분류·문제집 정답
MODEL=gpt-6.2-sol .venv/bin/python -I scripts/codex_jobs.py generate     # Codex: 예상 문제 생성 (완료 배치는 건너뜀)
.venv/bin/python -I scripts/build_bank.py                                # → data/bank/seed.sql
sh scripts/sync_images.sh                                                # 운영 R2에 없는 그림만 업로드
python3 -I scripts/build_learn.py                                        # → web/src/learn/pool.json (학습 모드 스테이지 문제)
```

## 학습 모드 (`/learn`, oracle OCP 앱과 같은 흐름)
- 0 오리엔테이션 + 과목별 6단원(18단원). 단원마다 **강의**(슬라이드·비유·시험 함정·O/X 체크·꼬리 질문) → **실전 스테이지**(그 단원 기출 원본 5문제씩, 최대 6개, 60% 이상이면 다음 스테이지, 별 1~3개) → **오답 노트**(두 번 연속 맞히면 졸업).
- 원고: `web/src/learn/lessons.ts` (단원 ↔ 문제 은행 topic 매핑 포함). 스테이지 구성: `web/src/learn/flow.ts` + `pool.json`.
- 진도: 브라우저(사람마다 localStorage)에 바로 저장하고 `/api/learn` → D1 `learn_progress`(사람마다 JSON 한 행)와 자동 동기화. 합치기는 `web/src/learn/merge.ts`(Worker와 공용, 기록마다 최신 변경이 이김). 같은 방 짝의 진도도 함께 받아 홈·단원 화면에 보여 준다.
- 꼬리 질문은 oracle과 같은 큐: 앱 전체에서 하나씩 차례로 묻고, 기다리는 동안 다음 질문을 쌓을 수 있다. 대기 중 취소는 큐에서 빼고, 생각하는 중 취소는 요청을 끊는다(`enable_request_signal` → 프록시가 codex 중단) + `/api/ask/cancel` 취소 표시(D1 `ask_cancel`)로 답이 와도 기록하지 않는다.
- `/api/usage`: pahidc 프록시 `/usage`의 Codex 5시간·주간 한도(OCP 앱과 공유) + 방의 꼬리 질문 수. `/qa` 화면 위 사용량 카드.
- 강의 슬라이드의 꼬리 질문은 `qid = lesson:단원:장` 으로 기록되고, 화면이 보낸 슬라이드 원고를 맥락으로 쓴다.

## 배포

### 자동 배포 (GitHub Actions)
`main` 에 push 하면 `.github/workflows/deploy.yml` 이 바뀐 경로만 골라 병렬로 Cloudflare 에 배포한다.

| 바뀐 경로 | 하는 일 |
|---|---|
| `worker/**` | `npm ci` → `tsc --noEmit` → `wrangler deploy` (Worker `comhwal-cbt-api`) |
| `web/**` | `npm ci` → `npm run build` → `wrangler pages deploy dist --project-name comhwal-cbt --branch main` |
| `data/bank/seed.sql` | `wrangler d1 execute comhwal-cbt --remote --file=data/bank/seed.sql` 후 Worker 도 배포 (seed 가 끝나야 Worker 배포 시작) |

- 수동 전체 배포: Actions → Deploy → Run workflow (Worker + Pages, `seed` 체크 시 D1 적재도). CLI: `gh workflow run deploy.yml --repo DWL21/comhwal-cbt -f seed=false`
- 배포가 겹치지 않도록 `concurrency` 로 직렬화된다. `schema.sql` 변경과 `MEMBER_PINS` 같은 Worker 비밀값은 자동화하지 않으니 아래 수동 명령으로.
- 필요한 저장소 시크릿: `CLOUDFLARE_API_TOKEN`(Workers Scripts·Workers Routes·Cloudflare Pages·D1 Edit), `CLOUDFLARE_ACCOUNT_ID`.

### 수동 배포
```bash
cd worker && npx wrangler d1 execute comhwal-cbt --remote --file=schema.sql
npx wrangler d1 execute comhwal-cbt --remote --file=../data/bank/seed.sql
# 문제 은행을 바꿨으면 wrangler.toml 의 BANK_VERSION 을 올려 캐시를 무효화
npx wrangler deploy
cd ../web && npm run build && npx wrangler pages deploy dist --project-name comhwal-cbt --branch main
```
