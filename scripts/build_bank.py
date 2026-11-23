"""parsed + enriched + synthetic -> data/bank/{questions.json, seed.sql}

사용: .venv/bin/python -I scripts/build_bank.py
"""
import glob
import hashlib
import json
import os
import random
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = lambda *p: os.path.join(ROOT, "data", *p)

TOPIC_TITLES = {
    "topic-01": ("필수 함수 30선", "엑셀·액세스 함수"),
    "topic-02": ("필수 계산 20선", "고급 필터·조건부 서식·계산"),
    "topic-03": ("필수 코드 25선", "VBA·매크로·SQL"),
    "topic-04": ("잘못된 문장 찾기 200", "전 과목 ‘옳지 않은 것’"),
    "topic-05": ("키워드 찾기 50선", "용어·기능 찾기"),
    "topic-06": ("종류·순서 10선", "분류·순서 문제"),
}


def sql(v):
    if v is None:
        return "NULL"
    if isinstance(v, (int, float)):
        return str(int(v))
    return "'" + str(v).replace("'", "''") + "'"


COVER_JUNK = re.compile(r"\s*기출문제 & 정답(?: 및 해설)?\s*터활용능력 1급 상시 \d+적인 용도로만 사용할 수 있습니다\. 허락 없이 복제하거나 (?:없)?습니다\.")


def clean_text(t):
    return COVER_JUNK.sub("", t)


def clean_opt(o):
    return re.sub(r"\s+", " ", clean_text(o)).strip()


def main():
    questions, sets = [], []

    # 1) 기출/문제집
    for f in sorted(glob.glob(D("parsed", "*.json"))):
        d = json.load(open(f))
        sid = d["id"]
        enr = {}
        for pf in glob.glob(D("enriched", f"{sid}.part*.json")):
            for it in json.load(open(pf))["items"]:
                enr[it["no"]] = it
        ids = []
        for q in d["questions"]:
            e = enr.get(q["no"])
            if not e:
                print("! no enrichment", sid, q["no"])
                continue
            is_exam = not sid.startswith("topic")
            if is_exam:
                subject = 1 if q["no"] <= 20 else 2 if q["no"] <= 40 else 3
                answer = q["answer"]
            else:
                subject = e["subject"]
                answer = e["answer"]
            expl = e["explanation"]
            if is_exam and e["answerDisagree"]:
                expl += "\n\n※ 공식 정답 기준으로 채점합니다."
            qid = (f"p{sid}-{q['no']}" if is_exam else f"t{sid[6:]}-{q['no']}")
            questions.append({
                "id": qid, "source": sid, "source_no": q["no"], "subject": subject, "topic": e["topic"],
                "stem": clean_text(q["stem"]), "table": None, "code": None, "options": [clean_opt(o) for o in q["options"]],
                "answer": answer, "explanation": expl, "figures": q["figures"], "options_figure": q["optionsFigure"],
                "difficulty": None,
            })
            ids.append(qid)
        if not ids:
            continue
        if sid.startswith("topic"):
            t, sub = TOPIC_TITLES[sid]
            sets.append({"id": sid, "kind": "topic", "title": t, "subtitle": sub, "ord": int(sid[6:]), "ids": ids})
        else:
            y, n = sid.split("-")
            sets.append({"id": f"past-{sid}", "kind": "past", "title": f"{y}년 상시 {int(n):02d}회", "subtitle": "60문항 · 실제 기출",
                         "ord": -(int(y) * 10 + int(n)), "ids": ids})

    # 2) 합성 문제
    syn_by_subject = {1: [], 2: [], 3: []}
    seen = set()
    for f in sorted(glob.glob(D("synthetic", "*.json"))):
        subject = int(os.path.basename(f)[1])
        coarse = os.path.basename(f)
        try:
            data = json.load(open(f))
        except json.JSONDecodeError:
            continue
        for q in data["questions"]:
            key = re.sub(r"\W", "", q["stem"])[:60] + "|" + "|".join(re.sub(r"\W", "", o)[:20] for o in q["options"])
            if key in seen or len(q["options"]) != 4 or not all(o.strip() for o in q["options"]):
                continue
            seen.add(key)
            qid = "s-" + hashlib.sha1(key.encode()).hexdigest()[:10]
            # 굵은 주제(파일명 기반)를 topic으로, 세부 개념은 해설 앞에
            from_plan = {
                1: ["Windows 기본·설정", "파일·폴더·탐색기", "네트워크·인터넷", "하드웨어(CPU·기억장치·입출력)", "운영체제·소프트웨어·프로그래밍 언어", "자료 표현·코드 체계", "멀티미디어·그래픽", "정보 보안·바이러스", "최신 IT 기술·용어", "PC 관리·문제 해결"],
                2: ["데이터 입력·편집", "표시 형식·조건부 서식", "수식·함수", "배열 수식", "차트", "정렬·필터·부분합·피벗 테이블", "목표값·시나리오·데이터 표·통합", "매크로·VBA", "인쇄·페이지 설정", "통합 문서·시트 관리·보호"],
                3: ["DB 개념·정규화·키", "테이블·필드 속성", "관계·참조 무결성", "쿼리·SQL", "폼·컨트롤", "보고서", "매크로·VBA·도메인 함수", "가져오기·내보내기·기타"],
            }[subject]
            topic = next((t for t in from_plan if coarse.startswith(f"s{subject}_" + t.replace("/", "_").replace("·", "_").replace(" ", "") + "_")), None)
            item = {
                "id": qid, "source": "syn", "source_no": None, "subject": subject, "topic": topic,
                "stem": q["stem"].strip(), "table": q["table"], "code": q["code"], "options": [o.strip() for o in q["options"]],
                "answer": q["answer"], "explanation": q["explanation"], "figures": [], "options_figure": None,
                "difficulty": q["difficulty"],
            }
            questions.append(item)
            syn_by_subject[subject].append(qid)

    # 이미 배포된 모의고사 회차 구성은 그대로 유지(응시 기록과 어긋나지 않게)하고, 남은 문제로 새 회차만 추가
    valid = {q["id"] for q in questions}
    prev_mocks = []
    if os.path.exists(D("bank", "bank.json")):
        prev = json.load(open(D("bank", "bank.json")))
        prev_mocks = [s for s in prev["sets"] if s["kind"] == "mock" and all(i in valid for i in s["ids"])]
    used = {i for s in prev_mocks for i in s["ids"]}
    rnd = random.Random(20261123)
    for k in syn_by_subject:
        syn_by_subject[k] = [i for i in syn_by_subject[k] if i not in used]
        rnd.shuffle(syn_by_subject[k])
    sets.extend(prev_mocks)
    n_new = min(len(v) for v in syn_by_subject.values()) // 20
    for j in range(n_new):
        i = len(prev_mocks) + j
        ids = [q for s in (1, 2, 3) for q in syn_by_subject[s][j * 20:(j + 1) * 20]]
        sets.append({"id": f"mock-{i + 1}", "kind": "mock", "title": f"예상 모의고사 {i + 1}회", "subtitle": "60문항 · 출제 방식 분석 기반", "ord": i + 1, "ids": ids})
    n_mock = len(prev_mocks) + n_new

    # 보기별 해설(Codex) 병합
    notes = {}
    for nf in glob.glob(D("notes", "*.json")):
        for it in json.load(open(nf))["items"]:
            if len(it["notes"]) == 4:
                notes[it["id"]] = it["notes"]
    for q in questions:
        q["option_notes"] = notes.get(q["id"])
    print(f"option notes: {sum(1 for q in questions if q['option_notes'])}/{len(questions)}")

    os.makedirs(D("bank"), exist_ok=True)
    json.dump({"questions": questions, "sets": sets}, open(D("bank", "bank.json"), "w"), ensure_ascii=False)
    lines = ["DELETE FROM questions;", "DELETE FROM sets;"]
    for q in questions:
        lines.append(
            "INSERT INTO questions (id, source, source_no, subject, topic, stem, table_json, code, options_json, answer, explanation, figures_json, options_figure, difficulty, option_notes) VALUES ("
            + ",".join([sql(q["id"]), sql(q["source"]), sql(q["source_no"]), sql(q["subject"]), sql(q["topic"]), sql(q["stem"]),
                        sql(json.dumps(q["table"], ensure_ascii=False) if q["table"] else None), sql(q["code"]),
                        sql(json.dumps(q["options"], ensure_ascii=False)), sql(q["answer"]), sql(q["explanation"]),
                        sql(json.dumps(q["figures"], ensure_ascii=False)), sql(q["options_figure"]), sql(q["difficulty"]),
                        sql(json.dumps(q["option_notes"], ensure_ascii=False) if q["option_notes"] else None)]) + ");")
    for s in sets:
        lines.append("INSERT INTO sets (id, kind, title, subtitle, ord, question_ids) VALUES (" + ",".join(
            [sql(s["id"]), sql(s["kind"]), sql(s["title"]), sql(s["subtitle"]), sql(s["ord"]), sql(json.dumps(s["ids"]))]) + ");")
    open(D("bank", "seed.sql"), "w").write("\n".join(lines) + "\n")
    print(f"questions {len(questions)} (syn {sum(1 for q in questions if q['source'] == 'syn')}), sets {len(sets)} (mock {n_mock})")


if __name__ == "__main__":
    main()
