"""Codex CLI로 (1) 기출 해설/분류 보강, (2) 합성 문제 생성.

사용:
  .venv/bin/python -I scripts/codex_jobs.py enrich   # data/parsed -> data/enriched
  .venv/bin/python -I scripts/codex_jobs.py generate # -> data/synthetic
환경변수 JOBS(동시 실행 수, 기본 6)
"""
import concurrent.futures as cf
import json
import os
import random
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PARSED = os.path.join(ROOT, "data", "parsed")
ENRICHED = os.path.join(ROOT, "data", "enriched")
SYN = os.path.join(ROOT, "data", "synthetic")
LOG = os.path.join(ROOT, "data", "logs")
JOBS = int(os.environ.get("JOBS", "6"))
MODEL = os.environ.get("MODEL", "gpt-6.2-sol")

SUBJECTS = {1: "컴퓨터 일반", 2: "스프레드시트 일반", 3: "데이터베이스 일반"}
TOPICS = {
    1: ["Windows 기본·설정", "파일·폴더·탐색기", "네트워크·인터넷", "하드웨어(CPU·기억장치·입출력)",
        "운영체제·소프트웨어·프로그래밍 언어", "자료 표현·코드 체계", "멀티미디어·그래픽",
        "정보 보안·바이러스", "최신 IT 기술·용어", "PC 관리·문제 해결"],
    2: ["데이터 입력·편집", "표시 형식·조건부 서식", "수식·함수", "배열 수식", "차트",
        "정렬·필터·부분합·피벗 테이블", "목표값·시나리오·데이터 표·통합", "매크로·VBA",
        "인쇄·페이지 설정", "통합 문서·시트 관리·보호"],
    3: ["DB 개념·정규화·키", "테이블·필드 속성", "관계·참조 무결성", "쿼리·SQL", "폼·컨트롤",
        "보고서", "매크로·VBA·도메인 함수", "가져오기·내보내기·기타"],
}
ALL_TOPICS = [t for s in TOPICS.values() for t in s]

COMMON_RULES = """
- 시험: 컴퓨터활용능력 1급 필기(대한상공회의소 상시 CBT). 2024년 이후 출제 기준은 Windows 10, MS Office 2021(Excel/Access 2021)이다.
- 모든 문장은 한국어. 시험지 문체(‘다음 중 ~으로 옳지 않은 것은?’)를 그대로 따른다.
- 해설에 URL·링크·출처 표기를 넣지 않는다.
- 사실관계가 확실한 내용만 쓴다. 애매하거나 버전에 따라 달라지는 내용은 피한다.
"""


def nullable(t):
    return {"anyOf": [t, {"type": "null"}]}


ENRICH_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["items"],
    "properties": {"items": {"type": "array", "items": {
        "type": "object", "additionalProperties": False,
        "required": ["no", "answer", "subject", "topic", "explanation", "answerDisagree"],
        "properties": {
            "no": {"type": "integer"},
            "answer": {"type": "integer", "enum": [1, 2, 3, 4]},
            "subject": {"type": "integer", "enum": [1, 2, 3]},
            "topic": {"type": "string", "enum": ALL_TOPICS},
            "explanation": {"type": "string"},
            "answerDisagree": {"type": "boolean"},
        }}}},
}

TABLE = {"type": "object", "additionalProperties": False, "required": ["caption", "header", "rows", "excelGrid"],
         "properties": {
             "caption": nullable({"type": "string"}),
             "header": {"type": "array", "items": {"type": "string"}},
             "rows": {"type": "array", "items": {"type": "array", "items": {"type": "string"}}},
             "excelGrid": {"type": "boolean"},
         }}

GEN_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["questions"],
    "properties": {"questions": {"type": "array", "items": {
        "type": "object", "additionalProperties": False,
        "required": ["stem", "table", "code", "options", "answer", "explanation", "difficulty", "topic"],
        "properties": {
            "stem": {"type": "string"},
            "table": nullable(TABLE),
            "code": nullable({"type": "string"}),
            "options": {"type": "array", "minItems": 4, "maxItems": 4, "items": {"type": "string"}},
            "answer": {"type": "integer", "enum": [1, 2, 3, 4]},
            "explanation": {"type": "string"},
            "difficulty": {"type": "integer", "enum": [1, 2, 3]},
            "topic": {"type": "string"},
        }}}},
}


def run_codex(prompt, schema, out_path, images=(), tag="job", effort="medium"):
    os.makedirs(LOG, exist_ok=True)
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as sf:
        json.dump(schema, sf)
        schema_path = sf.name
    cmd = ["codex", "exec", "--skip-git-repo-check", "--ephemeral", "-s", "read-only", "-m", MODEL,
           "-c", f'model_reasoning_effort="{effort}"', "-c", "notify=[]",
           "--output-schema", schema_path, "-o", out_path]
    for im in images:
        cmd += ["-i", im]
    cmd += ["-"]
    for attempt in range(3):
        with open(os.path.join(LOG, f"{tag}.log"), "w") as lf:
            p = subprocess.run(cmd, input=prompt, text=True, stdout=lf, stderr=subprocess.STDOUT,
                               cwd=tempfile.gettempdir(), timeout=1800)
        if p.returncode == 0 and os.path.exists(out_path):
            try:
                with open(out_path) as f:
                    return json.load(f)
            except json.JSONDecodeError:
                pass
        print(f"  retry {tag} ({attempt + 1})", flush=True)
    raise RuntimeError(f"codex failed: {tag}")


# ---------------- 1) 기출 보강 ----------------

def q_to_text(q, sid):
    lines = [f"[{q['no']}] {q['stem']}"]
    if q.get("figures"):
        lines.append(f"  (그림: {', '.join(q['figures'])})")
    for i, o in enumerate(q["options"]):
        lines.append(f"  {'①②③④'[i]} {o}")
    if q.get("optionsFigure"):
        lines.append(f"  (보기 그림: {q['optionsFigure']})")
    if q.get("answer"):
        lines.append(f"  공식 정답: {'①②③④'[q['answer'] - 1]}")
    if q.get("sourceExplanation"):
        lines.append("  원본 해설: " + q["sourceExplanation"].replace("\n", " ")[:1200])
    return "\n".join(lines)


def enrich_batch(sid, qs, part):
    out = os.path.join(ENRICHED, f"{sid}.part{part}.json")
    if os.path.exists(out):
        return
    images = []
    for q in qs:
        for f in (q.get("figures") or []) + ([q["optionsFigure"]] if q.get("optionsFigure") else []):
            images.append(os.path.join(PARSED, "img", f))
    is_exam = not sid.startswith("topic")
    prompt = f"""너는 컴퓨터활용능력 1급 필기 전문 강사다. 아래 문제들 각각에 대해 JSON으로 답하라.
{COMMON_RULES}
첨부 이미지는 문제의 그림이며, 파일명은 문제 본문의 '(그림: 파일명)' 순서대로 첨부되어 있다.

각 문제마다:
- answer: 정답 번호(1~4). {'공식 정답이 주어지면 그대로 쓴다.' if is_exam else '원본 해설을 근거로 정답을 판단한다. ‘옳지 않은 것’을 묻는 문제면 틀린 보기 번호다.'}
- answerDisagree: 공식 정답이 명백히 틀렸다고 확신할 때만 true.
- subject: 1=컴퓨터 일반, 2=스프레드시트 일반(Excel), 3=데이터베이스 일반(Access).
- topic: 주어진 목록 중 하나.
- explanation: 학습용 해설 3~6문장. 정답 근거를 먼저, 이어서 오답 보기가 왜 틀렸는지(또는 옳지 않은 보기를 바르게 고친 문장)를 핵심만. 함수/수식 문제는 계산 과정을 단계별로. 마크다운 굵게(**)만 허용.

topic 목록: {json.dumps(TOPICS, ensure_ascii=False)}

문제:
""" + "\n\n".join(q_to_text(q, sid) for q in qs)
    run_codex(prompt, ENRICH_SCHEMA, out, images, tag=f"enrich-{sid}-{part}")
    print(f"done enrich {sid} part{part}", flush=True)


def enrich():
    os.makedirs(ENRICHED, exist_ok=True)
    tasks = []
    for f in sorted(os.listdir(PARSED)):
        if not f.endswith(".json"):
            continue
        d = json.load(open(os.path.join(PARSED, f)))
        qs = d["questions"]
        for i in range(0, len(qs), 20):
            tasks.append((d["id"], qs[i:i + 20], i // 20))
    print(f"{len(tasks)} enrich batches", flush=True)
    with cf.ThreadPoolExecutor(JOBS) as ex:
        futs = [ex.submit(enrich_batch, *t) for t in tasks]
        for fu in cf.as_completed(futs):
            if fu.exception():
                print("ERR", fu.exception(), flush=True)


# ---------------- 2) 합성 문제 생성 ----------------

def real_examples(subject, k=18, seed=0):
    pool = []
    for f in sorted(os.listdir(PARSED)):
        if not f.endswith(".json") or f.startswith("topic"):
            continue
        d = json.load(open(os.path.join(PARSED, f)))
        for q in d["questions"]:
            s = 1 if q["no"] <= 20 else 2 if q["no"] <= 40 else 3
            if s == subject and not q.get("optionsFigure"):
                pool.append(q)
    rnd = random.Random(seed)
    rnd.shuffle(pool)
    return pool[:k]


# 과목별 토픽 가중치(기출 분포 기반 대략치) -> 배치 수
PLAN = {
    1: {"Windows 기본·설정": 3, "파일·폴더·탐색기": 2, "네트워크·인터넷": 3, "하드웨어(CPU·기억장치·입출력)": 3,
        "운영체제·소프트웨어·프로그래밍 언어": 2, "자료 표현·코드 체계": 1, "멀티미디어·그래픽": 2,
        "정보 보안·바이러스": 2, "최신 IT 기술·용어": 2, "PC 관리·문제 해결": 2},
    2: {"데이터 입력·편집": 2, "표시 형식·조건부 서식": 3, "수식·함수": 5, "배열 수식": 2, "차트": 2,
        "정렬·필터·부분합·피벗 테이블": 3, "목표값·시나리오·데이터 표·통합": 2, "매크로·VBA": 3,
        "인쇄·페이지 설정": 2, "통합 문서·시트 관리·보호": 2},
    3: {"DB 개념·정규화·키": 3, "테이블·필드 속성": 3, "관계·참조 무결성": 2, "쿼리·SQL": 5, "폼·컨트롤": 3,
        "보고서": 3, "매크로·VBA·도메인 함수": 3, "가져오기·내보내기·기타": 1},
}
PER_BATCH = 25


def gen_batch(subject, topic, idx):
    safe = topic.replace("/", "_").replace("·", "_").replace(" ", "")
    out = os.path.join(SYN, f"s{subject}_{safe}_{idx}.json")
    if os.path.exists(out):
        return
    ex = real_examples(subject, seed=hash((topic, idx)) & 0xffff)
    ex_txt = "\n\n".join(q_to_text({**q, "figures": [], "optionsFigure": None}, "") for q in ex)
    prompt = f"""너는 컴퓨터활용능력 1급 필기 출제위원이다. 실제 상시 CBT와 구별되지 않는 4지선다 문제를 {PER_BATCH}개 만들어라.
{COMMON_RULES}
과목: {subject}과목 {SUBJECTS[subject]}
주제: {topic}
배치 번호: {idx} (같은 주제의 다른 배치와 겹치지 않도록, 배치 번호에 따라 세부 개념을 다르게 골라라. 짝수는 기본 빈출 개념, 홀수는 덜 다뤄진 세부 개념·함정 위주)

출제 방식 규칙(실제 기출 분석 결과):
- 유형 비율: ‘옳지 않은 것은?’ 45%, ‘옳은 것은?’ 20%, 용어/기능 찾기(‘~에 해당하는 것은?’) 15%, 결과·계산(수식 결과, SQL 결과, VBA 실행 결과) 20%.
- 스프레드시트/DB 과목의 결과·계산 문제는 워크시트나 테이블이 필요하면 table 필드에 데이터를 넣는다(excelGrid=true면 엑셀 시트처럼 열 머리글 A,B,C와 행 번호를 붙여 보여준다; header는 1행 데이터가 아니라 열 제목 행이다). 엑셀 그리드에서는 첫 행(header)이 1행, rows가 2행부터다. 셀 참조와 정확히 일치시켜라.
- VBA 코드, SQL문, 조건부 서식 규칙처럼 여러 줄 코드는 code 필드에 넣는다. 본문(stem)에는 ‘다음 VBA 코드를 실행했을 때…’처럼 참조만 쓴다.
- 보기는 길이·형태가 비슷하게, 오답도 그럴듯하게(실제 시험에서 자주 쓰이는 함정: 용어 바꿔치기, 숫자 바꾸기, 반대 개념).
- 정답 번호는 1~4에 고르게 분포.
- 계산 문제는 반드시 직접 계산해 검증한 뒤 정답을 정한다. 엑셀 함수 결과 표기는 실제 엑셀 표시값으로.
- explanation: 3~6문장. 정답 근거, 오답 포인트, 함수 문제는 계산 과정. 마크다운 굵게(**)만 허용.
- topic 필드에는 세부 개념명(예: ‘IPv6 주소 체계’, ‘VLOOKUP 근사 일치’)을 쓴다.
- 아래 실제 기출과 문장을 똑같이 베끼지 말고, 같은 개념을 다른 각도로 묻는 새 문제를 만든다.

실제 기출 예시(문체·난이도 참고용):
{ex_txt}
"""
    data = run_codex(prompt, GEN_SCHEMA, out, tag=f"gen-s{subject}-{safe}-{idx}")
    print(f"done gen s{subject} {topic} #{idx}: {len(data['questions'])}", flush=True)


def generate():
    os.makedirs(SYN, exist_ok=True)
    tasks = []
    for s, topics in PLAN.items():
        for t, n in topics.items():
            for i in range(n):
                tasks.append((s, t, i))
    random.Random(1).shuffle(tasks)
    print(f"{len(tasks)} gen batches x {PER_BATCH}", flush=True)
    with cf.ThreadPoolExecutor(JOBS) as ex:
        futs = [ex.submit(gen_batch, *t) for t in tasks]
        for fu in cf.as_completed(futs):
            if fu.exception():
                print("ERR", fu.exception(), flush=True)


# ---------------- 3) 보기별 해설 ----------------
NOTES = os.path.join(ROOT, "data", "notes")
NOTES_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["items"],
    "properties": {"items": {"type": "array", "items": {
        "type": "object", "additionalProperties": False, "required": ["id", "notes"],
        "properties": {
            "id": {"type": "string"},
            "notes": {"type": "array", "minItems": 4, "maxItems": 4, "items": {"type": "string"}},
        }}}},
}


def bank_q_text(q):
    lines = [f"[id={q['id']}] {q['stem']}"]
    if q.get("table"):
        t = q["table"]
        lines.append("  표: " + " | ".join(t["header"]) + " / " + " / ".join(" | ".join(r) for r in t["rows"]))
    if q.get("code"):
        lines.append("  코드:\n" + q["code"])
    if q.get("figures"):
        lines.append(f"  (그림: {', '.join(q['figures'])})")
    if q.get("options_figure"):
        lines.append(f"  (보기 그림: {q['options_figure']})")
    for i, o in enumerate(q["options"]):
        lines.append(f"  {'①②③④'[i]} {o}")
    lines.append(f"  정답: {'①②③④'[q['answer'] - 1]}")
    if q.get("explanation"):
        lines.append("  기존 해설: " + q["explanation"].replace("\n", " ")[:800])
    return "\n".join(lines)


def notes_batch(qs, part):
    out = os.path.join(NOTES, f"part{part:03d}.json")
    if os.path.exists(out):
        return
    images = []
    for q in qs:
        for f in (q.get("figures") or []) + ([q["options_figure"]] if q.get("options_figure") else []):
            images.append(os.path.join(PARSED, "img", f))
    prompt = f"""너는 컴퓨터활용능력 1급 필기 전문 강사다. 아래 각 문제의 보기 ①②③④ 하나하나에 대한 짧은 해설을 JSON으로 써라.
{COMMON_RULES}
첨부 이미지는 문제 그림이며 본문의 '(그림: 파일명)' 순서대로 첨부되어 있다.

규칙:
- notes는 보기 순서대로 정확히 4개. 각 1~2문장, 60자 안팎.
- 정답 보기: 왜 정답인지(‘옳지 않은 것’ 문제면 어디가 틀렸고 바른 내용은 무엇인지).
- 오답 보기: ‘옳지 않은 것’ 문제면 왜 옳은 설명인지, ‘옳은 것’ 문제면 틀린 부분을 바르게 고친 내용. 용어 문제면 그 보기 용어의 뜻.
- 계산/결과 문제는 그 보기 값이 나오려면 무엇을 잘못했는지 또는 어떻게 계산되는지.
- 보기 번호(①)나 ‘정답’, ‘오답’ 같은 말로 시작하지 말고 내용만. 마크다운 굵게(**)만 허용.
- 주어진 정답은 그대로 따른다.

문제:
""" + "\n\n".join(bank_q_text(q) for q in qs)
    run_codex(prompt, NOTES_SCHEMA, out, images, tag=f"notes-{part:03d}")
    print(f"done notes {part}", flush=True)


def notes():
    os.makedirs(NOTES, exist_ok=True)
    bank = json.load(open(os.path.join(ROOT, "data", "bank", "bank.json")))
    qs = bank["questions"]
    tasks = [(qs[i:i + 30], i // 30) for i in range(0, len(qs), 30)]
    print(f"{len(tasks)} notes batches", flush=True)
    with cf.ThreadPoolExecutor(JOBS) as ex:
        futs = [ex.submit(notes_batch, *t) for t in tasks]
        for fu in cf.as_completed(futs):
            if fu.exception():
                print("ERR", fu.exception(), flush=True)


# ---------------- 4) 합성 문제 교차 검증 ----------------
VERIFY = os.path.join(ROOT, "data", "verify")
VERIFY_SCHEMA = {
    "type": "object", "additionalProperties": False, "required": ["items"],
    "properties": {"items": {"type": "array", "items": {
        "type": "object", "additionalProperties": False,
        "required": ["id", "solved", "singleAnswer", "factual", "issue"],
        "properties": {
            "id": {"type": "string"},
            "solved": {"type": "integer", "enum": [1, 2, 3, 4]},
            "singleAnswer": {"type": "boolean"},
            "factual": {"type": "boolean"},
            "issue": {"type": "string"},
        }}}},
}


def verify_batch(qs, part):
    out = os.path.join(VERIFY, f"part{part:03d}.json")
    if os.path.exists(out):
        return
    def txt(q):
        q2 = dict(q)
        lines = bank_q_text(q2).split("\n")
        return "\n".join(l for l in lines if not l.strip().startswith(("정답:", "기존 해설:")))
    prompt = f"""너는 컴퓨터활용능력 1급 필기 검수위원이다. 아래 문제들은 다른 출제자가 만든 예상 문제다. 정답은 주지 않는다.
{COMMON_RULES}
각 문제를 직접 풀고 검수하라. 엑셀 함수·SQL·VBA 결과는 표를 보고 실제로 계산하라.
- solved: 네가 판단한 정답 번호.
- singleAnswer: 정답이 정확히 하나로 정해지면 true. 정답이 없거나 둘 이상이거나, 표·코드가 부족해 풀 수 없으면 false.
- factual: 지문과 보기의 내용이 Windows 10 / MS Office 2021 기준 사실과 맞고, 실제 컴활 1급 출제 범위에 해당하면 true.
- issue: 문제가 있으면 한 문장으로 무엇이 틀렸는지. 없으면 빈 문자열.

문제:
""" + "\n\n".join(txt(q) for q in qs)
    run_codex(prompt, VERIFY_SCHEMA, out, tag=f"verify-{part:03d}")
    print(f"done verify {part}", flush=True)


def verify():
    os.makedirs(VERIFY, exist_ok=True)
    bank = json.load(open(os.path.join(ROOT, "data", "bank", "bank.json")))
    qs = sorted([q for q in bank["questions"] if q["source"] == "syn"], key=lambda q: q["id"])
    tasks = [(qs[i:i + 30], i // 30) for i in range(0, len(qs), 30)]
    print(f"{len(tasks)} verify batches", flush=True)
    with cf.ThreadPoolExecutor(JOBS) as ex:
        futs = [ex.submit(verify_batch, *t) for t in tasks]
        for fu in cf.as_completed(futs):
            if fu.exception():
                print("ERR", fu.exception(), flush=True)


def notes_missing():
    """보기별 해설이 없는 문항만 모아 추가 생성 (은행 재빌드 후 새로 생긴 문항용)."""
    os.makedirs(NOTES, exist_ok=True)
    have = set()
    for nf in os.listdir(NOTES):
        for it in json.load(open(os.path.join(NOTES, nf)))["items"]:
            have.add(it["id"])
    bank = json.load(open(os.path.join(ROOT, "data", "bank", "bank.json")))
    qs = [q for q in bank["questions"] if q["id"] not in have]
    tasks = [(qs[i:i + 30], 900 + i // 30) for i in range(0, len(qs), 30)]
    print(f"{len(qs)} missing -> {len(tasks)} batches", flush=True)
    with cf.ThreadPoolExecutor(JOBS) as ex:
        futs = [ex.submit(notes_batch, *t) for t in tasks]
        for fu in cf.as_completed(futs):
            if fu.exception():
                print("ERR", fu.exception(), flush=True)


if __name__ == "__main__":
    {"enrich": enrich, "generate": generate, "notes": notes, "verify": verify, "notes_missing": notes_missing}[sys.argv[1]]()
