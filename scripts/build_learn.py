"""학습 모드 스테이지용 문제 목록: data/bank/bank.json → web/src/learn/pool.json
주제(topic)별로 기출 원본(최근 회차부터) → 필수 유형(topic-*) 순서. 예상 문제(syn)는 넣지 않는다.
단원 묶음과 5문제 스테이지 나누기는 web/src/learn/lessons.ts · flow.ts 가 한다."""
import json, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
bank = json.loads((ROOT / "data/bank/bank.json").read_text())

def key(q):
    m = re.match(r"^(\d{4})-(\d+)$", q["source"])
    if m:  # 기출: 최근 회차 먼저, 문항 번호 순
        return (0, -int(m[1]), -int(m[2]), q.get("source_no") or 0)
    return (1, q["source"], q.get("source_no") or 0, q["id"])

pool: dict[str, list[str]] = {}
for q in sorted(bank["questions"], key=key):
    if q["source"] == "syn" or not q.get("topic") or not q.get("explanation"):
        continue
    pool.setdefault(f'{q["subject"]}|{q["topic"]}', []).append(q["id"])

out = ROOT / "web/src/learn/pool.json"
out.write_text(json.dumps(pool, ensure_ascii=False, separators=(",", ":")))
print(out, {k: len(v) for k, v in pool.items()})
