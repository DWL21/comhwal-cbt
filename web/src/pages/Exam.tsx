import { Calculator as CalcIcon, ChevronLeft, ChevronRight, Flag, ListChecks, LogOut, Send } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { api, fmtClock, getSession, loadQuestionsByIds, loadSet, SUBJECTS } from "../api";
import Calculator from "../components/Calculator";
import QuestionView from "../components/QuestionView";
import type { Attempt, MatchDetail, Question } from "../types";

const EXAM_SEC = 60 * 60;
type Ans = { choice: number | null; flagged: boolean };

function usePref<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(() => {
    try {
      const s = localStorage.getItem(key);
      return s ? (JSON.parse(s) as T) : init;
    } catch {
      return init;
    }
  });
  const set = (nv: T) => {
    setV(nv);
    try { localStorage.setItem(key, JSON.stringify(nv)); } catch { /* noop */ }
  };
  return [v, set];
}

export default function Exam() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const me = getSession();
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [title, setTitle] = useState("");
  const [qs, setQs] = useState<Question[]>([]);
  const [ans, setAns] = useState<Record<string, Ans>>({});
  const [cur, setCur] = useState(0);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [now, setNow] = useState(Date.now());
  const [omrOpen, setOmrOpen] = useState(false);
  const [calc, setCalc] = useState(false);
  const [scale, setScale] = usePref("cbt.scale", 1);
  const [layout, setLayout] = usePref<"one" | "all">("cbt.layout", "one");
  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const confirmRef = useRef<HTMLDialogElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const skew = useRef(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const a = await api<Attempt>(`/api/attempts/${id}`);
        if (a.submitted_at) return nav(`/attempt/${id}/result`, { replace: true });
        if (a.user_id !== me?.userId) return nav(`/attempt/${id}/result`, { replace: true });
        let questions: Question[];
        let t: string;
        if (a.set_id.startsWith("custom:")) {
          questions = await loadQuestionsByIds(a.question_ids);
          t = customTitle(a.set_id);
        } else {
          const s = await loadSet(a.set_id);
          questions = s.questions;
          t = s.title;
        }
        if (!alive) return;
        const m: Record<string, Ans> = {};
        for (const r of a.answers) m[r.qid] = { choice: r.choice, flagged: !!r.flagged };
        setAttempt(a);
        setTitle(t);
        setQs(questions);
        setAns(m);
        setCur(Math.min(Math.max((a.current_no || 1) - 1, 0), questions.length - 1));
      } catch (e) {
        setError((e as Error).message);
      }
    })();
    return () => { alive = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 대결 상대 진행률 폴링
  useEffect(() => {
    if (!attempt?.match_id) return;
    let stop = false;
    const tick = async () => {
      try {
        const m = await api<MatchDetail>(`/api/matches/${attempt.match_id}`);
        skew.current = m.serverNow - Date.now();
        if (!stop) setMatch(m);
      } catch { /* 다음 폴링에서 재시도 */ }
    };
    tick();
    const t = setInterval(tick, 4000);
    return () => { stop = true; clearInterval(t); };
  }, [attempt?.match_id]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const isExam = attempt?.mode === "exam";
  const startAt = attempt ? (attempt.matchStartedAt ?? match?.started_at ?? attempt.started_at) : now;
  const elapsed = (now + skew.current - startAt) / 1000;
  const remain = EXAM_SEC - elapsed;

  const submit = useCallback(async (auto = false) => {
    if (!attempt || submitting) return;
    setSubmitting(true);
    try {
      await api(`/api/attempts/${attempt.id}/submit`, { method: "POST" });
      nav(`/attempt/${attempt.id}/result${auto ? "?timeout=1" : ""}`, { replace: true });
    } catch (e) {
      setToast((e as Error).message);
      setSubmitting(false);
    }
  }, [attempt, submitting, nav]);

  useEffect(() => {
    if (isExam && qs.length && remain <= 0 && !submitting) submit(true);
  }, [isExam, remain, qs.length, submitting, submit]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  const save = useCallback((qid: string, next: Ans, no: number) => {
    if (!attempt) return;
    api(`/api/attempts/${attempt.id}/answers`, { method: "PUT", json: { qid, choice: next.choice, flagged: next.flagged, currentNo: no } })
      .catch((e) => setToast(`답안 저장 실패: ${(e as Error).message}`));
  }, [attempt]);

  const choose = (idx: number, n: number) => {
    const q = qs[idx];
    const prev = ans[q.id];
    if (!isExam && prev?.choice) return; // 연습 모드는 첫 선택으로 확정
    const next = { choice: prev?.choice === n && isExam ? null : n, flagged: prev?.flagged ?? false };
    setAns((a) => ({ ...a, [q.id]: next }));
    save(q.id, next, idx + 1);
  };
  const toggleFlag = (idx: number) => {
    const q = qs[idx];
    const prev = ans[q.id] ?? { choice: null, flagged: false };
    const next = { ...prev, flagged: !prev.flagged };
    setAns((a) => ({ ...a, [q.id]: next }));
    save(q.id, next, idx + 1);
  };

  const go = useCallback((idx: number) => {
    const i = Math.max(0, Math.min(qs.length - 1, idx));
    setCur(i);
    setOmrOpen(false);
    if (layout === "all") document.getElementById(`q-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
    else paperRef.current?.scrollTo({ top: 0 });
  }, [qs.length, layout]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement | null;
      if (tg?.closest?.("input, textarea, dialog") || e.metaKey || e.ctrlKey || e.altKey) return;
      if (["1", "2", "3", "4"].includes(e.key)) choose(cur, Number(e.key));
      else if (e.key === "ArrowRight") go(cur + 1);
      else if (e.key === "Enter" && !isExam && qs[cur] && ans[qs[cur].id]?.choice != null && !(e.target as HTMLElement)?.closest?.("button")) go(cur + 1);
      else if (e.key === "ArrowLeft") go(cur - 1);
      else if (e.key.toLowerCase() === "f") toggleFlag(cur);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // 답안 표기란에서 현재 문항이 보이도록
  useEffect(() => {
    document.querySelector(".omr-row.cur")?.scrollIntoView({ block: "nearest" });
  }, [cur]);

  const unanswered = useMemo(() => qs.filter((q) => ans[q.id]?.choice == null).length, [qs, ans]);
  const practiceRight = useMemo(() => qs.filter((q) => ans[q.id]?.choice === q.answer).length, [qs, ans]);
  const partner = match?.participants.find((p) => p.user_id !== me?.userId);

  if (error) return <div className="lobby"><div className="panel lobby-card"><strong>시험을 불러오지 못했어요</strong><p className="muted">{error}</p><button className="btn" onClick={() => nav("/")}>홈으로</button></div></div>;
  if (!attempt || !qs.length) return <div className="cbt"><div className="cbt-head"><div className="cbt-head-in"><div className="skeleton" style={{ width: 240, height: 28 }} /></div></div><div style={{ padding: 40 }}><div className="skeleton" style={{ height: 200, maxWidth: 820, margin: "0 auto" }} /></div></div>;

  const waiting = !!attempt.match_id && match && !match.started_at;

  const q = qs[cur];
  const subjectChange = (i: number) => i === 0 || qs[i].subject !== qs[i - 1].subject;
  const practiceReveal = (qq: Question) => !isExam && ans[qq.id]?.choice != null;

  return (
    <div className="cbt" style={{ ["--q-scale" as string]: scale }}>
      <header className="cbt-head">
        <div className="cbt-head-in">
          <div className="cbt-title">
            <strong>{title}</strong>
            <span>{isExam ? "실전 모의고사 모드 · 제출 후 채점" : "공부하기 모드 · 한 문제씩 정답·해설"} · 수험자 {me?.name}</span>
          </div>
          <div className="cbt-info">
            <div className="info-cell">
              <span className="k">{isExam ? "남은 시간" : "경과 시간"}</span>
              <span className={`v timer num ${isExam && remain < 300 ? "low" : ""}`}>{isExam ? fmtClock(remain) : fmtClock(elapsed)}</span>
            </div>
            <div className="info-cell hide-sm">
              <span className="k">전체 문제</span>
              <span className="v num">{qs.length}</span>
            </div>
            {!isExam && (
              <div className="info-cell">
                <span className="k">맞힌 문제</span>
                <span className="v num" style={{ color: "var(--correct)" }}>{practiceRight}<span className="muted" style={{ fontSize: 13, fontWeight: 600 }}> / {qs.length - unanswered}</span></span>
              </div>
            )}
            <div className="info-cell">
              <span className="k">안 푼 문제</span>
              <span className="v num" style={{ color: unanswered ? "var(--wrong)" : undefined }}>{unanswered}</span>
            </div>
          </div>
          {partner && (
            <div className="partner-track" title={`${partner.name}의 진행 상황`}>
              <b>{partner.name}</b>
              <div className="bar partner"><i style={{ width: `${(partner.answered / partner.total) * 100}%` }} /></div>
              <span className="num">{partner.submitted_at ? "제출 완료" : `${partner.answered}/${partner.total}`}</span>
            </div>
          )}
          <div className="spacer" />
          <div className="cbt-tools">
            <div className="tool-group">
              <span className="tool-label">글자 크기</span>
              <div className="seg" role="group" aria-label="글자 크기">
                {[1, 1.15, 1.3].map((s, i) => <button key={s} aria-pressed={scale === s} onClick={() => setScale(s)}>{["100", "115", "130"][i]}%</button>)}
              </div>
            </div>
            <div className="tool-group">
              <span className="tool-label">화면 배치</span>
              <div className="seg" role="group" aria-label="화면 배치">
                <button aria-pressed={layout === "one"} onClick={() => setLayout("one")}>한 문제씩</button>
                <button aria-pressed={layout === "all"} onClick={() => setLayout("all")}>전체</button>
              </div>
            </div>
            <button className="btn sm omr-toggle" onClick={() => setOmrOpen(true)}><ListChecks size={16} />답안</button>
          </div>
        </div>
      </header>

      <div className="cbt-body">
        <main className="cbt-paper" ref={paperRef}>
          <div className="paper-in">
            {waiting ? (
              <div className="empty"><strong>상대가 시작하기를 기다리는 중</strong>대기실에서 시작하면 동시에 타이머가 돌아가요.</div>
            ) : layout === "one" ? (
              <>
                <div className="subject-band">{q.subject}과목 {SUBJECTS[q.subject]}</div>
                <QuestionView q={q} no={cur + 1} choice={ans[q.id]?.choice ?? null} onChoose={(n) => choose(cur, n)} reveal={practiceReveal(q)} showMeta={!isExam} />
                {practiceReveal(q) && (
                  <div className="next-row">
                    {cur < qs.length - 1 ? (
                      <button className="btn primary lg" onClick={() => go(cur + 1)} autoFocus>다음 문제<ChevronRight size={18} /></button>
                    ) : (
                      <button className="btn primary lg" onClick={() => confirmRef.current?.showModal()}>결과 보기<ChevronRight size={18} /></button>
                    )}
                    <span className="muted" style={{ fontSize: 13 }}><span className="kbd">Enter</span> 또는 <span className="kbd">→</span></span>
                  </div>
                )}
              </>
            ) : (
              qs.map((qq, i) => (
                <div key={qq.id}>
                  {subjectChange(i) && <div className="subject-band" style={{ marginTop: i ? 24 : 0 }}>{qq.subject}과목 {SUBJECTS[qq.subject]}</div>}
                  <div onFocusCapture={() => setCur(i)} onMouseDown={() => setCur(i)}>
                    <QuestionView id={`q-${i}`} q={qq} no={i + 1} choice={ans[qq.id]?.choice ?? null} onChoose={(n) => choose(i, n)} reveal={practiceReveal(qq)} showMeta={!isExam} />
                  </div>
                </div>
              ))
            )}
          </div>
        </main>

        <aside className={`omr ${omrOpen ? "open" : ""}`} aria-label="답안 표기란">
          <div className="omr-head">
            <strong>답안 표기란</strong>
            <span className="muted num" style={{ fontSize: 13 }}>{qs.length - unanswered}/{qs.length}</span>
          </div>
          <div className="omr-list">
            {qs.map((qq, i) => {
              const a = ans[qq.id];
              const rev = practiceReveal(qq);
              return (
                <div key={qq.id}>
                  {subjectChange(i) && <div className="omr-subj">{qq.subject}과목 {SUBJECTS[qq.subject]}</div>}
                  <div
                    className={`omr-row ${i === cur ? "cur" : ""} ${a?.choice == null ? "blank" : ""} ${a?.flagged ? "flag" : ""}`}
                    role="button" tabIndex={0}
                    onClick={() => go(i)}
                    onKeyDown={(e) => e.key === "Enter" && go(i)}
                    aria-label={`${i + 1}번${a?.choice ? `, ${a.choice}번 선택` : ", 미응답"}`}
                  >
                    <span className="n">{i + 1}</span>
                    {[1, 2, 3, 4].map((n) => {
                      let cls = "bub";
                      if (rev) { if (n === qq.answer) cls += " ok"; else if (a?.choice === n) cls += " no"; }
                      else if (a?.choice === n) cls += " on";
                      return (
                        <span key={n} className={cls} onClick={(e) => { e.stopPropagation(); setCur(i); choose(i, n); }}>{n}</span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="omr-foot">
            <button className="btn primary" onClick={() => confirmRef.current?.showModal()} disabled={submitting}><Send size={16} />{isExam ? "답안 제출" : "끝내고 결과 보기"}</button>
            <button className="btn ghost sm omr-toggle" onClick={() => setOmrOpen(false)}>닫기</button>
          </div>
        </aside>
      </div>

      <footer className="cbt-foot">
        <div className="cbt-foot-in">
          <button className="btn sm ghost" onClick={() => nav("/")} title="나가기(답안은 저장돼요)"><LogOut size={16} /><span className="lbl">나가기</span></button>
          <button className="btn sm" onClick={() => setCalc((v) => !v)} aria-pressed={calc}><CalcIcon size={16} /><span className="lbl">계산기</span></button>
          <button className={`btn sm ${ans[q.id]?.flagged ? "primary" : ""}`} onClick={() => toggleFlag(cur)}><Flag size={16} /><span className="lbl">다시 볼 문제</span></button>
          <span className="hint muted" style={{ fontSize: 12.5, marginLeft: 8 }}>
            <span className="kbd">1</span>–<span className="kbd">4</span> 선택 · <span className="kbd">←</span><span className="kbd">→</span> 이동 · <span className="kbd">F</span> 표시
          </span>
          <div className="spacer" />
          <button className="btn sm" onClick={() => go(cur - 1)} disabled={cur === 0}><ChevronLeft size={16} /><span className="lbl">이전</span></button>
          <span className="num muted" style={{ fontSize: 13, minWidth: 54, textAlign: "center" }}>{cur + 1} / {qs.length}</span>
          <button className="btn sm" onClick={() => go(cur + 1)} disabled={cur === qs.length - 1}><span className="lbl">다음</span><ChevronRight size={16} /></button>
        </div>
      </footer>

      {calc && <Calculator onClose={() => setCalc(false)} />}

      <dialog className="sheet" ref={confirmRef} onClick={(e) => e.target === confirmRef.current && confirmRef.current?.close()}>
        <div className="sheet-body">
          <h3>{isExam ? "답안을 제출할까요?" : "여기까지 풀고 끝낼까요?"}</h3>
          <p style={{ margin: 0, color: "var(--ink-2)" }}>
            {unanswered > 0 ? <>안 푼 문제가 <b style={{ color: "var(--wrong)" }}>{unanswered}개</b> 있어요. 제출하면 오답으로 채점돼요.</> : "모든 문제에 답했어요."}
            {isExam && " 제출 후에는 답을 바꿀 수 없어요."}
          </p>
        </div>
        <div className="sheet-foot">
          <button className="btn" onClick={() => confirmRef.current?.close()}>계속 풀기</button>
          {unanswered > 0 && <button className="btn" onClick={() => { confirmRef.current?.close(); go(qs.findIndex((qq) => ans[qq.id]?.choice == null)); }}>안 푼 문제로</button>}
          <button className="btn primary" onClick={() => { confirmRef.current?.close(); submit(); }} disabled={submitting}>제출하기</button>
        </div>
      </dialog>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

export function customTitle(setId: string) {
  const k = setId.split(":")[1];
  return ({ wrong: "오답 다시 풀기", bookmark: "북마크 문제", random: "랜덤 문제", topic: "주제별 연습", mock: "랜덤 모의고사" } as Record<string, string>)[k] ?? "맞춤 문제";
}
