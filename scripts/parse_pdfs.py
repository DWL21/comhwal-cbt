"""기출 PDF -> 구조화 JSON + 그림 크롭 PNG.

사용: .venv/bin/python -I scripts/parse_pdfs.py source/pdf data/parsed
- 기출(2단, 정답표 있음) / 유형별 문제집(1단, [해설] 포함) 두 형식을 모두 처리한다.
"""
import json
import os
import re
import sys
import unicodedata

import pymupdf

CIRCLED = "①②③④"
Q_RE = re.compile(r"^\s*(\d{1,3})\.\s*")
ZOOM = 2.2


def nfc(s):
    return unicodedata.normalize("NFC", s)


def page_rows(page, two_col):
    """span을 행 단위로 묶어 (col, y0, y1, x0, x1, text) 목록을 만든다."""
    W = page.rect.width
    mid = W / 2
    spans = []
    for b in page.get_text("rawdict")["blocks"]:
        if b["type"] != 0:
            continue
        for l in b["lines"]:
            for sp in l["spans"]:
              for ch in sp["chars"]:
                t = ch["c"]
                x0, y0, x1, y1 = ch["bbox"]
                if not t.strip():
                    t = " "
                if y1 < 58 or y0 > 795:  # 머리글/바닥글
                    continue
                col = (0 if x0 < mid - 4 else 1) if two_col else 0
                spans.append([col, (y0 + y1) / 2, y0, y1, x0, x1, t])
    spans.sort(key=lambda s: (s[0], s[1], s[4]))
    rows = []
    for s in spans:
        if rows and rows[-1]["col"] == s[0] and abs(rows[-1]["yc"] - s[1]) < 3.2:
            r = rows[-1]
            r["spans"].append(s)
            r["y0"] = min(r["y0"], s[2]); r["y1"] = max(r["y1"], s[3])
            r["x0"] = min(r["x0"], s[4]); r["x1"] = max(r["x1"], s[5])
        else:
            rows.append({"col": s[0], "yc": s[1], "y0": s[2], "y1": s[3],
                         "x0": s[4], "x1": s[5], "spans": [s]})
    for r in rows:
        r["spans"].sort(key=lambda s: s[4])
        txt, last_x1 = "", None
        for s in r["spans"]:
            if s[6] == " ":
                if not txt.endswith(" "):
                    txt += " "
            else:
                if last_x1 is not None and s[4] - last_x1 > 2.2 and not txt.endswith(" "):
                    txt += " "
                txt += s[6]
            last_x1 = s[5]
        r["text"] = nfc(txt)
    return rows


def figure_rects(page, doc_img_counts, two_col):
    """워터마크·머리글 이미지를 제외한 이미지/도형 사각형."""
    rects = []
    maxw = page.rect.width * (0.55 if two_col else 0.95)
    for info in page.get_image_info(xrefs=True):
        x0, y0, x1, y1 = info["bbox"]
        if y1 < 60:
            continue
        if doc_img_counts.get(info.get("xref"), 0) > 2:  # 모든 페이지 반복 = 워터마크
            continue
        if (x1 - x0) < 8 or (y1 - y0) < 8 or (x1 - x0) > maxw or x1 > page.rect.width:
            continue
        rects.append(pymupdf.Rect(x0, y0, x1, y1))
    for d in page.get_drawings():
        r = d["rect"]
        if r.y1 < 60 or r.y0 > 795:
            continue
        if r.width < 4 and r.height < 4:
            continue
        if r.width > maxw:
            continue
        if d.get("fill") and not d.get("color") and min(d["fill"]) > 0.97:
            continue
        rects.append(pymupdf.Rect(r))
    return rects


def col_bounds(page, col, two_col):
    W = page.rect.width
    if not two_col:
        return 30, W - 30
    return (34, W / 2 - 2) if col == 0 else (W / 2 + 2, W - 34)


def join_rows(rows):
    out = ""
    for r in rows:
        t = r["text"]
        if out and not out.endswith((" ", "\n")):
            # 줄바꿈으로 끊긴 단어는 붙이고, 영문/숫자 경계는 띄운다
            if re.match(r"[A-Za-z0-9(]", t[:1]) and re.search(r"[A-Za-z0-9,)]$", out):
                out += " "
        out += t
    return re.sub(r"[ \t]+", " ", out).strip()


def split_options(text):
    parts = re.split(r"([①②③④])", text)
    opts = {}
    cur = None
    for p in parts:
        if p in CIRCLED:
            cur = CIRCLED.index(p)
            opts[cur] = ""
        elif cur is not None:
            opts[cur] += p
    return [opts.get(i, "").strip() for i in range(4)]


def crop(doc, segs, out_path, two_col):
    """segs: [(page_no, col, y0, y1)] -> 세로로 이어 붙인 PNG."""
    pixes = []
    for pno, col, y0, y1 in segs:
        page = doc[pno]
        x0, x1 = col_bounds(page, col, two_col)
        clip = pymupdf.Rect(x0, max(58, y0 - 0.5), x1, min(800, y1 + 0.5))
        if clip.height < 6:
            continue
        pixes.append(page.get_pixmap(matrix=pymupdf.Matrix(ZOOM, ZOOM), clip=clip))
    if not pixes:
        return False
    if len(pixes) == 1:
        pixes[0].save(out_path)
        return True
    w = max(p.width for p in pixes)
    h = sum(p.height for p in pixes)
    canvas = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, w, h), False)
    canvas.clear_with(255)
    y = 0
    for p in pixes:
        p.set_origin(0, y)
        canvas.copy(p, p.irect)
        y += p.height
    canvas.save(out_path)
    return True


def trim_segs(rows_by_seg, figs_by_page, segs, two_col, doc):
    """구간 안에서 실제 내용(텍스트/그림)이 있는 범위로 세로를 좁힌다."""
    out = []
    for (pno, col, y0, y1) in segs:
        page = doc[pno]
        cx0, cx1 = col_bounds(page, col, two_col)
        ys = []
        for r in figs_by_page.get(pno, []):
            if r.x1 > cx0 and r.x0 < cx1 and r.y1 > y0 and r.y0 < y1:
                ys += [max(r.y0, y0 + 1), min(r.y1, y1 - 1)]
        for r in rows_by_seg.get((pno, col), []):
            if r["y0"] >= y0 - 1 and r["y1"] <= y1 + 1:
                ys += [r["y0"], r["y1"]]
        if ys:
            out.append((pno, col, min(ys), max(ys)))
    return out


def has_fig(figs_by_page, segs, doc, two_col):
    for (pno, col, y0, y1) in segs:
        if y1 - y0 < 12:
            continue
        cx0, cx1 = col_bounds(doc[pno], col, two_col)
        for r in figs_by_page.get(pno, []):
            ov = min(r.y1, y1) - max(r.y0, y0)
            if r.x1 > cx0 and r.x0 < cx1 and ov >= 6:
                return True
    return False


def parse(pdf_path, out_dir, src_id):
    doc = pymupdf.open(pdf_path)
    W = doc[0].rect.width
    # 2단 여부: 오른쪽 단에 '숫자.'로 시작하는 행이 많으면 2단
    sample = doc[min(1, len(doc) - 1)]
    right_q = sum(1 for b in sample.get_text("dict")["blocks"] if b["type"] == 0
                  for l in b["lines"] if l["bbox"][0] > W / 2 and
                  Q_RE.match("".join(s["text"] for s in l["spans"])))
    two_col = right_q >= 2

    img_counts = {}
    for p in doc:
        for info in p.get_image_info(xrefs=True):
            img_counts[info.get("xref")] = img_counts.get(info.get("xref"), 0) + 1

    stream, figs_by_page, rows_by_seg = [], {}, {}
    answers = {}
    for pno, page in enumerate(doc):
        figs_by_page[pno] = figure_rects(page, img_counts, two_col)
        rows = page_rows(page, two_col)
        for r in rows:
            r["page"] = pno
            rows_by_seg.setdefault((pno, r["col"]), []).append(r)
        stream += rows
        full = page.get_text()
        if "정답" in full:
            for m in re.finditer(r"(\d{1,2})\s*\.\s*([①②③④])", full.split("정답")[-1]):
                answers[int(m.group(1))] = CIRCLED.index(m.group(2)) + 1

    # 정답표 영역 이후는 버린다
    cut = len(stream)
    for i, r in enumerate(stream):
        if r["text"].strip() == "정답":
            cut = i
            break
    stream = stream[:cut]

    # 문제 시작 위치
    starts, expect = [], 1
    for i, r in enumerate(stream):
        m = Q_RE.match(r["text"])
        if m and int(m.group(1)) == expect and r["x0"] - col_bounds(doc[r["page"]], r["col"], two_col)[0] < 40:
            starts.append((i, expect))
            expect += 1
    starts.append((len(stream), None))

    os.makedirs(os.path.join(out_dir, "img"), exist_ok=True)
    questions = []
    section = None
    for k in range(len(starts) - 1):
        si, no = starts[k]
        ei = starts[k + 1][0]
        rows = stream[si:ei]
        # 문제집의 [섹션] 머리말은 다음 문제의 태그로
        tail_section = None
        while rows and re.fullmatch(r"\[[^\]]{2,20}\]", rows[-1]["text"].strip()) and "해설" not in rows[-1]["text"]:
            tail_section = rows[-1]["text"].strip()[1:-1]
            rows = rows[:-1]
        rows = [r for r in rows if not re.match(r"^\s*(제\s*\d\s*과목|※ 다음 문제를|답란\()", r["text"])]

        expl_rows = []
        for j, r in enumerate(rows):
            if r["text"].strip().startswith("[해설]"):
                expl_rows = rows[j + 1:]
                rows = rows[:j]
                break

        opt_i = next((j for j, r in enumerate(rows) if r["text"].lstrip().startswith("①")), None)
        if opt_i is None:
            print(f"  ! {src_id} Q{no}: 보기 없음", file=sys.stderr)
            continue
        stem_rows, opt_rows = rows[:opt_i], rows[opt_i:]
        q_end = next((j for j, r in enumerate(stem_rows) if "?" in r["text"]), None)
        if q_end is None:
            q_end = len(stem_rows) - 1
        sent_rows, zone_rows = stem_rows[:q_end + 1], stem_rows[q_end + 1:]

        # 그림 영역: 질문 문장 끝 ~ ① 시작 (단/페이지 걸침 처리)
        def segments(a_row, b_row, a_bottom=True):
            segs = []
            pos = [(r["page"], r["col"]) for r in rows]
            s_key = (a_row["page"], a_row["col"])
            e_key = (b_row["page"], b_row["col"])
            keys = []
            for kk in pos:
                if kk not in keys:
                    keys.append(kk)
            started = False
            for kk in keys:
                if kk == s_key:
                    started = True
                if not started:
                    continue
                y0 = a_row["y1"] if (kk == s_key and a_bottom) else (a_row["y0"] if kk == s_key else 58)
                y1 = b_row["y0"] if kk == e_key else 798
                segs.append((kk[0], kk[1], y0, y1))
                if kk == e_key:
                    break
            return segs

        zsegs = segments(sent_rows[-1], opt_rows[0])
        figures = []
        stem = join_rows(sent_rows)
        stem = Q_RE.sub("", stem, count=1)
        if has_fig(figs_by_page, zsegs, doc, two_col):
            tsegs = trim_segs(rows_by_seg, figs_by_page, zsegs, two_col, doc)
            name = f"{src_id}_q{no:03d}.png"
            if crop(doc, tsegs, os.path.join(out_dir, "img", name), two_col):
                figures.append(name)
        elif zone_rows:
            stem += "\n" + "\n".join(r["text"].strip() for r in zone_rows)

        opt_text = join_rows(opt_rows)
        options = split_options(opt_text)
        options_figure = None
        last = opt_rows[-1]
        osegs = segments(opt_rows[0], last, a_bottom=False)
        nxt = stream[ei] if ei < len(stream) else None
        def obound(p, c, y1):
            if (p, c) != (last["page"], last["col"]):
                return y1
            b = last["y1"] + 30
            if nxt and (nxt["page"], nxt["col"]) == (p, c):
                b = min(b, nxt["y0"] - 3)
            return b
        osegs = [(p, c, y0, obound(p, c, y1)) for p, c, y0, y1 in osegs]
        if sum(1 for o in options if len(o) < 1) >= 2 or (has_fig(figs_by_page, osegs, doc, two_col) and sum(len(o) for o in options) < 8):
            tsegs = trim_segs(rows_by_seg, figs_by_page, osegs, two_col, doc)
            name = f"{src_id}_q{no:03d}_opts.png"
            if crop(doc, tsegs, os.path.join(out_dir, "img", name), two_col):
                options_figure = name

        q = {
            "no": no,
            "stem": stem.strip(),
            "options": options,
            "answer": answers.get(no),
            "figures": figures,
            "optionsFigure": options_figure,
        }
        if expl_rows:
            q["sourceExplanation"] = "\n".join(r["text"].rstrip() for r in expl_rows if not re.fullmatch(r"\s*[→]\s*", r["text"]))
        if section:
            q["section"] = section
        questions.append(q)
        if tail_section:
            section = tail_section
    return {"id": src_id, "file": os.path.basename(pdf_path), "twoColumn": two_col, "questions": questions}


def src_id_of(name):
    m = re.match(r"(\d{4})년\s*상시(\d+)", name)
    if m:
        return f"{m.group(1)}-{int(m.group(2))}"
    m = re.match(r"컴퓨터활용능력1급_(\d+)_", name)
    if m:
        return f"topic-{m.group(1)}"
    raise ValueError(name)


if __name__ == "__main__":
    src, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    # 문제집 첫 섹션 태그는 첫 행에서 잡는다
    for f in sorted(os.listdir(src)):
        if not f.endswith(".pdf"):
            continue
        f = nfc(f)
        sid = src_id_of(f)
        data = parse(os.path.join(src, f), out, sid)
        qs = data["questions"]
        miss = [q["no"] for q in qs if q["answer"] is None]
        empty = [q["no"] for q in qs if not q["optionsFigure"] and any(not o for o in q["options"])]
        print(f"{sid}: {len(qs)}문항, 그림 {sum(1 for q in qs if q['figures'])}, 보기그림 {sum(1 for q in qs if q['optionsFigure'])}, 정답없음 {len(miss)}, 빈보기 {empty}")
        with open(os.path.join(out, f"{sid}.json"), "w") as fp:
            json.dump(data, fp, ensure_ascii=False, indent=1)
