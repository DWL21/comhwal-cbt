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
```

## 배포
```bash
cd worker && npx wrangler d1 execute comhwal-cbt --remote --file=schema.sql
npx wrangler d1 execute comhwal-cbt --remote --file=../data/bank/seed.sql
# 문제 은행을 바꿨으면 wrangler.toml 의 BANK_VERSION 을 올려 캐시를 무효화
npx wrangler deploy
cd ../web && npm run build && npx wrangler pages deploy dist --project-name comhwal-cbt --branch main
```
