import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Check, Crosshair, Flame, HelpCircle, Repeat, RotateCcw, Shuffle, Sparkles, Target, X, type LucideIcon } from "lucide-react";
import { loadQuestionsByIds, SUBJECTS } from "../../api";
import QuestionView from "../../components/QuestionView";
import type { Question } from "../../types";
import { useLearn } from "../../learn/store";
import type { State } from "../../learn/merge";
import {
  counter, grade, gradePreview, isWeak, masteryOf, nextItem, record, reviewStats, TOPIC_BY_ID, TOPICS,
  type Cfg, type Item, type Mode,
} from "../../drill/engine";
import { fmtGap, type Grade } from "../../drill/srs";
import LearnShell from "./Shell";

/*
 * 객관식 N제 드릴. 보기를 누르는 순간 채점·보기별 해설·꼬리 질문(QuestionView).
 * 약점·빈출 주제를 더 자주, 같은 주제는 연달아 내지 않고, 틀린 문제는 10분 뒤 → 1일 → … 다시 낸다(drill/engine.ts).
 */

const GRADE_LABEL: Record<Grade, string> = { again: "다시", hard: "어려움", good: "보통", easy: "쉬움" };
const MODES: { id: Mode; label: string; sub: string; icon: LucideIcon }[] = [
  { id: "auto", label: "추천", sub: "약점·빈출 위주로 자동", icon: Sparkles },
  { id: "weak", label: "약점만", sub: "숙련도 낮은 주제", icon: Crosshair },
  { id: "review", label: "복습", sub: "복습 시점이 된 문제", icon: Repeat },
];
const COUNTS = [10, 20, 50, 0];

type Done = { it: Item; q: Question; pick: number | null; ok: boolean };

const qCache = new Map<string, Promise<Question | null>>();
function loadQ(id: string) {
  if (!qCache.has(id)) {
    const p = loadQuestionsByIds([id]).then((l) => l[0] ?? null);
    p.catch(() => qCache.delete(id));
    qCache.set(id, p);
  }
  return qCache.get(id)!;
}

export default function Drill() {
  const s = useLearn();
  const [phase, setPhase] = useState<"setup" | "run" | "done">("setup");
  const [cfg, setCfg] = useState<Cfg>({ mode: "auto" });
  const [count, setCount] = useState(20);
  const [total, setTotal] = useState(20);
  const [hist, setHist] = useState<Done[]>([]);
  const [retry, setRetry] = useState<Item[]>([]);
  const [cur, setCur] = useState<Item | null>(null);
  const [q, setQ] = useState<Question | null>(null);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const rv = reviewStats(s);
  const curRef = useRef<Item | null>(null);

  const advance = useCallback((h: Done[], rq: Item[], tot: number, conf: Cfg, skip: string[] = []) => {
    if (tot && h.length >= tot) { setPhase("done"); setCur(null); return; }
    let it: Item | null;
    if (rq.length) { it = rq[0]; setRetry(rq.slice(1)); }
    else it = nextItem(conf, [...h.map((d) => d.it.qid), ...skip]);
    if (!it) { setPhase("done"); setCur(null); return; }
    curRef.current = it;
    setCur(it); setQ(null); setErr(""); setPick(null); setRevealed(false);
    window.scrollTo({ top: 0 });
    const item = it;
    loadQ(item.qid)
      .then((x) => {
        // 은행에서 빠진 문제(신고 등)는 건너뛴다
        if (!x) return advance(h, rq.slice(1), tot, conf, [...skip, item.qid]);
        if (curRef.current === item) setQ(x);
      })
      .catch((e) => setErr((e as Error).message));
  }, []);

  const start = (conf: Cfg, rq: Item[] = []) => {
    const t = rq.length || count;
    setCfg(conf); setHist([]); setRetry([]); setTotal(t); setPhase("run");
    advance([], rq, t, conf);
  };

  const answer = useCallback((n: number | null) => {
    if (!cur || !q || revealed) return;
    const ok = n === q.answer;
    record(cur, n, ok);
    setPick(n); setRevealed(true);
    setHist((h) => [...h, { it: cur, q, pick: n, ok }]);
  }, [cur, q, revealed]);

  /** 다음 문제로. 맞힌 문제는 체감 난이도(g)로 다음 복습 시점을 정한다 */
  const next = useCallback((g: Grade = "good") => {
    const last = hist[hist.length - 1];
    if (last?.ok) grade(last.it, g);
    advance(hist, retry, total, cfg);
  }, [advance, hist, retry, total, cfg]);

  const lastOk = revealed && pick === q?.answer;
  useEffect(() => {
    if (phase !== "run") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement)?.closest?.("input,textarea")) return;
      if (!revealed && /^[1-4]$/.test(e.key)) { e.preventDefault(); answer(Number(e.key)); }
      else if (!revealed && (e.key === "0" || e.key === "?")) { e.preventDefault(); answer(null); }
      else if (revealed && lastOk && "123".includes(e.key)) { e.preventDefault(); next((["hard", "good", "easy"] as const)["123".indexOf(e.key)]); }
      else if (revealed && (e.key === "Enter" || e.key === "ArrowRight")) { e.preventDefault(); next("good"); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, revealed, lastOk, answer, next]);

  if (phase === "setup") {
    return <LearnShell back={{ to: "/learn", label: "학습 모드" }}><Setup s={s} cfg={cfg} setCfg={setCfg} count={count} setCount={setCount} onStart={start} /></LearnShell>;
  }

  const right = hist.filter((d) => d.ok).length;
  if (phase === "done") {
    const wrong = hist.filter((d, i) => !d.ok && hist.findIndex((e) => !e.ok && e.it.qid === d.it.qid) === i);
    const byTopic = new Map<string, { n: number; ok: number }>();
    for (const d of hist) {
      const t = byTopic.get(d.it.topic) || { n: 0, ok: 0 };
      t.n++; if (d.ok) t.ok++;
      byTopic.set(d.it.topic, t);
    }
    return (
      <LearnShell>
        <div className="drill-done">
          <h1 className="ln-h1">{hist.length ? `${hist.length}문제 중 ${right}개 정답` : cfg.mode === "review" ? "지금 복습할 문제가 없어요" : "낼 문제가 없어요"}</h1>
          {hist.length > 0 && (
            <p className="muted">
              정답률 <b className="num">{Math.round((right / hist.length) * 100)}%</b> · 틀린 문제는 복습 카드가 되어 망각 곡선에 맞춰(10분 → 1일 → 며칠 …) 다시 나옵니다.
              {rv.next ? ` 다음 복습: ${fmtGap(rv.next - Date.now())} 뒤.` : ""}
            </p>
          )}
          <div className="drill-topics">
            {[...byTopic].sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n).map(([id, t]) => (
              <div key={id} className="dt-row">
                <span>{TOPIC_BY_ID[id]?.name || id}</span>
                <span className={`num ${t.ok < t.n ? "no" : "ok"}`}>{t.ok}/{t.n}</span>
              </div>
            ))}
          </div>
          <div className="drill-actions">
            {wrong.length > 0 && <button className="btn primary lg" onClick={() => start(cfg, wrong.map((d) => ({ ...d.it, review: true })))}><RotateCcw size={18} /> 틀린 {wrong.length}문제 바로 다시</button>}
            <button className="btn lg" onClick={() => start(cfg)}><Shuffle size={18} /> 같은 설정으로 한 번 더</button>
            <button className="btn ghost lg" onClick={() => setPhase("setup")}>약점 리포트로</button>
          </div>
          {wrong.length > 0 && (
            <div className="drill-wrong">
              <h3 className="ln-sub">틀린 문제</h3>
              {wrong.map((d, i) => (
                <details key={d.it.qid} className="dw panel">
                  <summary><X size={15} /> <span>{d.q.stem.split("\n")[0]}</span></summary>
                  <QuestionView q={d.q} no={i + 1} choice={d.pick} reveal showMeta />
                </details>
              ))}
            </div>
          )}
        </div>
      </LearnShell>
    );
  }

  if (!cur) return null;
  const topic = TOPIC_BY_ID[cur.topic];
  const tstat = s.drill[cur.topic];
  const n = hist.length + (revealed ? 0 : 1);
  return (
    <LearnShell>
      <div className="drill">
        <div className="drill-top">
          <button className="btn ghost" onClick={() => setPhase(hist.length ? "done" : "setup")}>그만하기</button>
          <span className="num">{n}{total ? ` / ${total}` : ""}</span>
          <span className="drill-score num"><Check size={15} /> {right} <X size={15} /> {hist.length - right}</span>
        </div>
        {total > 0 && <div className="ln-bar sm drill-bar"><span style={{ width: `${(hist.length / total) * 100}%` }} /></div>}
        <div className="drill-meta">
          <span className="chip">{SUBJECTS[topic?.subject ?? 1]} · {topic?.name}</span>
          {cur.review && <span className="chip partner"><Repeat size={12} /> 복습</span>}
          <span className="muted small">숙련도 {Math.round(masteryOf(tstat) * 100)}%</span>
        </div>
        <div className="panel ln-qcard">
          {err ? <p className="error-text">{err}</p>
            : !q ? <p className="muted">문제를 불러오는 중…</p>
            : <QuestionView key={q.id} q={q} no={n} choice={pick} onChoose={revealed ? undefined : answer} reveal={revealed} showMeta />}
          {revealed && !lastOk && (
            <p className="drill-reinforce"><Repeat size={14} /> 복습 카드에 넣었어요 — <b>10분 뒤</b> 다시 나오고, 맞히면 1일 → 며칠 → 몇 주로 간격이 벌어집니다(Anki 식). 학습 모드 오답 노트에도 들어가요.</p>
          )}
          {revealed && lastOk && tstat && isWeak(tstat) && <p className="drill-reinforce muted"><Flame size={14} /> 아직 약점 주제예요(숙련도 {Math.round(tstat.m * 100)}%). 이 주제가 더 자주 나옵니다.</p>}
        </div>
        <div className="ln-solver-act drill-act">
          {!revealed && <button className="btn ghost" onClick={() => answer(null)} disabled={!q}><HelpCircle size={16} /> 모르겠음 <span className="kbd">0</span></button>}
          {revealed && !lastOk && <button className="btn primary lg" onClick={() => next()} autoFocus>다음 <ArrowRight size={18} /> <span className="kbd">Enter</span></button>}
          {revealed && lastOk && cur && (
            <div className="drill-grades">
              {(["hard", "good", "easy"] as const).map((g, i) => {
                const gap = gradePreview(cur, g);
                return (
                  <button key={g} className={`btn lg ${g === "good" ? "primary" : ""}`} onClick={() => next(g)} autoFocus={g === "good"}>
                    <span>{GRADE_LABEL[g]} <span className="kbd">{i + 1}</span></span>
                    <span className="dg-gap">{gap === null ? (cur.review ? "복습 끝" : "복습 안 함") : `${fmtGap(gap)} 뒤 복습`}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <p className="muted small drill-keys">
          {revealed && lastOk ? "얼마나 쉬웠는지 골라 주세요: 1 어려움 · 2/Enter 보통 · 3 쉬움 — 다음 복습 간격이 달라집니다" : "키보드: 1~4 고르기(누르는 순간 채점) · 0 모르겠음 · Enter 다음"}
        </p>
      </div>
    </LearnShell>
  );
}

type SetupProps = {
  s: State;
  cfg: Cfg; setCfg: (c: Cfg) => void;
  count: number; setCount: (n: number) => void;
  onStart: (c: Cfg) => void;
};

function Setup({ s, cfg, setCfg, count, setCount, onStart }: SetupProps) {
  const rv = reviewStats(s);
  const stats = TOPICS.map((t) => s.drill[t.id]);
  const n = stats.reduce((a, t) => a + (t?.n || 0), 0);
  const ok = stats.reduce((a, t) => a + (t?.ok || 0), 0);
  const ranked = useMemo(() => ({
    seen: TOPICS.filter((t) => s.drill[t.id]).sort((a, b) => s.drill[a.id].m - s.drill[b.id].m),
    unseen: TOPICS.filter((t) => !s.drill[t.id]),
  }), [s.drill]);
  const weak = ranked.seen.filter((t) => isWeak(s.drill[t.id]));
  const picked = cfg.mode === "pick" ? cfg.topics || [] : [];
  const setPicked = (ids: string[]) => setCfg(ids.length ? { mode: "pick", topics: ids } : { mode: "auto" });
  const togglePick = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]);
  const subjectIds = (sub: number) => TOPICS.filter((t) => t.subject === sub).map((t) => t.id);
  const subjectOn = (sub: number) => subjectIds(sub).every((id) => picked.includes(id));
  const reviewEmpty = cfg.mode === "review" && !rv.due;

  return (
    <div className="drill">
      <h1 className="ln-h1"><Target size={26} /> 객관식 N제 드릴</h1>
      <p className="muted">기출·필수 유형·예상 문제 {TOPICS.reduce((a, t) => a + t.size, 0).toLocaleString()}문제에서 약점·빈출 주제 위주로 골라 냅니다. 보기를 누르는 순간 채점되고, 같은 주제는 연달아 나오지 않으며, 틀린 문제는 10분 뒤 → 1일 → 며칠 뒤에 다시 나옵니다.</p>

      <section className="drill-stats">
        <div><span className="ln-ov-k">푼 문제</span><b className="num">{counter(s)}</b></div>
        <div><span className="ln-ov-k">정답률</span><b className="num">{n ? Math.round((ok / n) * 100) : 0}%</b></div>
        <div><span className="ln-ov-k">약점 주제</span><b className="num">{weak.length}</b></div>
        <div>
          <span className="ln-ov-k">복습</span>
          <b className="num">{rv.due}<span className="small muted"> / {rv.total}</span></b>
          {rv.due > 0 ? <span className="small due">지금 복습 {rv.due}</span> : rv.next ? <span className="small muted">다음 {fmtGap(rv.next - Date.now())} 뒤 · 오늘 {rv.today}</span> : null}
        </div>
      </section>

      <h3 className="ln-sub">모드</h3>
      <div className="drill-modes">
        {MODES.map((m) => (
          <button key={m.id} className={`dmode ${cfg.mode === m.id ? "on" : ""}`} onClick={() => setCfg({ mode: m.id })} disabled={m.id === "review" && !rv.due}>
            <m.icon size={18} />
            <b>{m.label}</b>
            <span className="muted small">{m.id === "review" ? (rv.due ? `지금 ${rv.due}문제` : rv.next ? `다음 ${fmtGap(rv.next - Date.now())} 뒤` : "비어 있음") : m.sub}</span>
          </button>
        ))}
      </div>
      <div className="ln-chips drill-subj">
        {[1, 2, 3].map((sub) => (
          <button key={sub} className={`chip ${subjectOn(sub) ? "on" : ""}`} onClick={() => setPicked(subjectOn(sub) ? picked.filter((id) => !subjectIds(sub).includes(id)) : [...new Set([...picked, ...subjectIds(sub)])])}>
            {sub}과목 {SUBJECTS[sub]}
          </button>
        ))}
      </div>
      {cfg.mode === "pick" && <p className="small drill-picknote"><Target size={14} /> 고른 주제 {picked.length}개만 냅니다. 아래 리포트에서 주제를 눌러 고르거나 빼세요.</p>}

      <h3 className="ln-sub">문제 수</h3>
      <div className="ln-chips">
        {COUNTS.map((k) => <button key={k} className={`chip ${count === k ? "on" : ""}`} onClick={() => setCount(k)}>{k ? `${k}문제` : "무한"}</button>)}
      </div>
      <button className="btn primary lg drill-start" onClick={() => onStart(cfg)} disabled={reviewEmpty}>시작하기 <ArrowRight size={18} /></button>

      <h3 className="ln-sub">약점 리포트 <span className="muted small">주제를 누르면 그 주제만 골라 풀 수 있어요</span></h3>
      {ranked.seen.length === 0 && <p className="muted small">아직 푼 문제가 없어요. "추천"으로 20문제 풀면 주제별 숙련도가 채워집니다.</p>}
      <div className="dreport">
        {ranked.seen.map((t) => {
          const st = s.drill[t.id];
          const m = Math.round(st.m * 100);
          return (
            <button key={t.id} className={`dr-row ${picked.includes(t.id) ? "on" : ""}`} onClick={() => togglePick(t.id)}>
              <span className="dr-name"><span className="muted small">{t.subject}과목</span> {t.name}{isWeak(st) && <span className="chip fail">약점</span>}</span>
              <span className="ln-bar sm"><span style={{ width: `${m}%`, background: m < 50 ? "var(--wrong)" : m < 70 ? "var(--warn)" : "var(--correct)" }} /></span>
              <span className="num small dr-n">{m}% · {st.ok}/{st.n}</span>
            </button>
          );
        })}
      </div>
      {ranked.unseen.length > 0 && (
        <>
          <p className="muted small">아직 안 푼 주제</p>
          <div className="ln-chips">
            {ranked.unseen.map((t) => <button key={t.id} className={`chip ${picked.includes(t.id) ? "on" : ""}`} onClick={() => togglePick(t.id)}>{t.subject}과목 · {t.name}</button>)}
          </div>
        </>
      )}
    </div>
  );
}
