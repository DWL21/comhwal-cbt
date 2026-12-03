"""학습 모드 스테이지·N제 드릴용 문제 목록: data/bank/bank.json → content/learn-pool.json, content/drill-pool.json
(content/ 는 git 에 없고 node scripts/content.mjs 로 R2 에 올린다)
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

out = ROOT / "content/learn-pool.json"
out.parent.mkdir(exist_ok=True)
out.write_text(json.dumps(pool, ensure_ascii=False, separators=(",", ":")))
print(out, {k: len(v) for k, v in pool.items()})

# 객관식 N제 드릴용: 주제별 전체 문제(기출 + 필수 유형 + 예상 문제). 해설 없는 문제는 뺀다.
# past = 그 주제의 기출 원본 수(빈출 가중치), ids = 기출 → 필수 유형 → 예상 문제 순.
drill: dict[str, dict] = {}
for q in sorted(bank["questions"], key=lambda q: (q["source"] == "syn", key(q) if q["source"] != "syn" else (2, q["id"]))):
    if not q.get("topic") or not q.get("explanation"):
        continue
    t = drill.setdefault(f'{q["subject"]}|{q["topic"]}', {"past": 0, "ids": []})
    t["ids"].append(q["id"])
    if re.match(r"^\d{4}-\d+$", q["source"]):
        t["past"] += 1
# 문제 수가 너무 적은 주제(다른 과목으로 잘못 분류된 1~2문제)는 드릴 주제에서 뺀다
drill = {k: v for k, v in drill.items() if len(v["ids"]) >= 5}
dout = ROOT / "content/drill-pool.json"
dout.write_text(json.dumps(drill, ensure_ascii=False, separators=(",", ":")))
print(dout, {k: (v["past"], len(v["ids"])) for k, v in drill.items()})
