import { ArrowLeft, Bookmark, BookmarkCheck, RotateCcw, Send, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, fmtClock, getSession, loadQuestionsByIds, loadSet, timeAgo } from "../api";
import QuestionView from "../components/QuestionView";
import type { Attempt, Comment, Partner, Question, Score } from "../types";
import { customTitle } from "./Exam";

type Filter = "all" | "wrong" | "diff" | "flag" | "comment";

export function ScoreBlock({ score, compact }: { score: Score; compact?: boolean }) {
  return (
    <div className="subj-scores">
      {Object.entries(score.subjects).map(([k, s]) => (
        <div className="subj-score" key={k}>
          <span>{s.name}</span>
          <div className={`bar ${s.score < 40 ? "weak" : ""}`}>
            <i style={{ width: `${s.score}%` }} />
            <span className="cut" title="과락 기준 40점" />
          </div>
          <span className="v">{s.score}점 <span className="muted">({s.correct}/{s.total})</span></span>
        </div>
      ))}
      {!compact && <p className="muted" style={{ margin: 0, fontSize: 13 }}>합격 기준: 과목별 40점 이상, 평균 60점 이상</p>}
    </div>
  );
}

export default function Result() {
  const { id = "" } = useParams();
  const [sp] = useSearchParams();
  const nav = useNavigate();
  const me = getSession();
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [qs, setQs] = useState<Question[]>([]);
  const [title, setTitle] = useState("");
  const [partners, setPartners] = useState<Partner[]>([]);
  const [comments, setComments] = useState<Comment[]>([]);
  const [bookmarks, setBookmarks] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState<Filter>("all");
  const [error, setError] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    (async () => {
      try {
        const a = await api<Attempt>(`/api/attempts/${id}`);
        let questions: Question[];
        if (a.set_id.startsWith("custom:")) {
          questions = await loadQuestionsByIds(a.question_ids);
          setTitle(customTitle(a.set_id));
        } else {
          const s = await loadSet(a.set_id);
          questions = s.questions;
          setTitle(s.title);
        }
        setAttempt(a);
        setQs(questions);
        const [cmp, cm, bm] = await Promise.all([
          api<{ partners: Partner[] }>(`/api/attempts/${id}/compare`),
          api<{ comments: Comment[] }>(`/api/comments?qids=${a.question_ids.join(",")}`),
          api<{ qids: string[] }>(`/api/bookmarks`),
        ]);
        setPartners(cmp.partners);
        setComments(cm.comments);
        setBookmarks(new Set(bm.qids));
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [id]);

  // 대결 중이면 상대 제출을 기다리며 갱신
  useEffect(() => {
    if (!attempt?.match_id || partners.some((p) => p.submitted)) return;
    const t = setInterval(async () => {
      try {
        const cmp = await api<{ partners: Partner[] }>(`/api/attempts/${id}/compare`);
        setPartners(cmp.partners);
      } catch { /* 재시도 */ }
    }, 5000);
    return () => clearInterval(t);
  }, [attempt?.match_id, partners, id]);

  const myAns = useMemo(() => new Map((attempt?.answers ?? []).map((r) => [r.qid, r])), [attempt]);
  const partner = partners[0];
  const pAns = useMemo(() => new Map((partner?.answers ?? []).map((r) => [r.qid, r.choice])), [partner]);
  const cmtBy = useMemo(() => {
    const m = new Map<string, Comment[]>();
    for (const c of comments) m.set(c.qid, [...(m.get(c.qid) ?? []), c]);
    return m;
  }, [comments]);

  if (error) return <div className="lobby"><div className="panel lobby-card"><strong>결과를 불러오지 못했어요</strong><p className="muted">{error}</p><Link className="btn" to="/">홈으로</Link></div></div>;
  if (!attempt || !qs.length) return <div className="page"><div className="skeleton" style={{ height: 180 }} /></div>;
  if (!attempt.submitted_at) {
    return <div className="lobby"><div className="panel lobby-card"><strong>아직 제출하지 않은 시험이에요</strong><div style={{ display: "flex", gap: 8 }}><Link className="btn primary" to={`/attempt/${id}`}>이어서 풀기</Link><Link className="btn" to="/">홈으로</Link></div></div></div>;
  }

  const score = attempt.score!;
  const mine = attempt.user_id === me?.userId;
  const isWrong = (q: Question) => myAns.get(q.id)?.choice !== q.answer;
  const visible = qs.map((q, i) => ({ q, i })).filter(({ q }) => {
    if (filter === "wrong") return isWrong(q);
    if (filter === "diff") return partner && pAns.get(q.id) !== myAns.get(q.id)?.choice;
    if (filter === "flag") return bookmarks.has(q.id);
    if (filter === "comment") return cmtBy.has(q.id);
    return true;
  });
  const wrongCount = qs.filter(isWrong).length;

  const toggleBm = async (qid: string) => {
    const has = bookmarks.has(qid);
    const next = new Set(bookmarks);
    if (has) next.delete(qid); else next.add(qid);
    setBookmarks(next);
    try { await api(`/api/bookmarks/${qid}`, { method: has ? "DELETE" : "POST" }); } catch { setBookmarks(bookmarks); }
  };
  const postComment = async (qid: string) => {
    const body = (drafts[qid] || "").trim();
    if (!body) return;
    try {
      const c = await api<Comment>(`/api/comments`, { method: "POST", json: { qid, body } });
      setComments((cs) => [...cs, c]);
      setDrafts((d) => ({ ...d, [qid]: "" }));
    } catch (e) { alert((e as Error).message); }
  };
  const delComment = async (cid: string) => {
    await api(`/api/comments/${cid}`, { method: "DELETE" });
    setComments((cs) => cs.filter((c) => c.id !== cid));
  };
  const retryWrong = async () => {
    const ids = qs.filter(isWrong).map((q) => q.id);
    if (!ids.length) return;
    const r = await api<{ id: string }>(`/api/attempts`, { method: "POST", json: { setId: "custom:wrong", mode: "practice", questionIds: ids } });
    nav(`/attempt/${r.id}`);
  };

  return (
    <>
      <div className="topbar result-top"><div className="topbar-in">
        <Link to="/" className="btn ghost sm"><ArrowLeft size={16} />홈</Link>
        <strong style={{ fontSize: 15 }}>{title}</strong>
        <div className="spacer" />
        {wrongCount > 0 && mine && <button className="btn sm" onClick={retryWrong}><RotateCcw size={15} />틀린 {wrongCount}문제<span className="lbl">&nbsp;다시 풀기</span></button>}
      </div></div>
      <div className="page">
        {sp.get("timeout") && <p className="chip fail" style={{ marginBottom: 12 }}>시간이 끝나 자동 제출됐어요</p>}
        <section className="panel result-hero">
          <div className={`verdict ${score.pass ? "pass" : "fail"}`}>
            <div><b>{score.average}</b><span>{score.pass ? "합격" : "불합격"}</span></div>
          </div>
          <div style={{ display: "grid", gap: 14 }}>
            <div>
              <div style={{ fontSize: 13, color: "var(--ink-3)", fontWeight: 600 }}>{mine ? "내 결과" : "짝의 결과"} · {attempt.mode === "exam" ? "실전 모의고사" : "공부하기"} · {fmtClock(score.durationSec)} 소요 · {timeAgo(attempt.submitted_at)}</div>
              <div style={{ fontSize: 22, fontWeight: 800, letterSpacing: "-0.02em" }} className="num">{score.correct} / {score.total} 정답</div>
            </div>
            <ScoreBlock score={score} />
            {partners.length > 0 && (
              <div className="compare-strip">
                {partners.map((p) => (
                  <span key={p.userId} className="chip partner">
                    {p.name}: {p.score ? `${p.score.average}점 ${p.score.pass ? "합격" : "불합격"}` : p.submitted ? "채점 중" : "아직 푸는 중"}
                  </span>
                ))}
              </div>
            )}
          </div>
        </section>

        <div className="filters" role="group" aria-label="문항 필터">
          {([
            ["all", `전체 ${qs.length}`],
            ["wrong", `틀린 문제 ${wrongCount}`],
            ...(partner ? [["diff", `${partner.name}와 다른 답`]] : []),
            ["flag", `북마크 ${qs.filter((q) => bookmarks.has(q.id)).length}`],
            ["comment", `코멘트 ${new Set(comments.map((c) => c.qid)).size}`],
          ] as [Filter, string][]).map(([k, label]) => (
            <button key={k} className="btn sm" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label}</button>
          ))}
        </div>

        {visible.length === 0 && <div className="empty panel"><strong>해당하는 문제가 없어요</strong>다른 필터를 골라 보세요.</div>}
        {visible.map(({ q, i }) => {
          const cs = cmtBy.get(q.id) ?? [];
          return (
            <section className="review-q" key={q.id}>
              <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: -30 }}>
                <button className="btn ghost sm icon-btn" onClick={() => toggleBm(q.id)} aria-label={bookmarks.has(q.id) ? "북마크 해제" : "북마크"} title="북마크">
                  {bookmarks.has(q.id) ? <BookmarkCheck size={18} color="var(--accent)" /> : <Bookmark size={18} />}
                </button>
              </div>
              <QuestionView
                q={q}
                no={i + 1}
                choice={myAns.get(q.id)?.choice ?? null}
                reveal
                showMeta
                partnerChoice={partner ? { name: partner.name, choice: pAns.get(q.id) ?? null } : null}
              />
              <div className="comments">
                {cs.map((c) => (
                  <div className="cmt" key={c.id}>
                    <span className={`avatar ${c.user_id === me?.userId ? "" : "partner"}`}>{c.name.slice(0, 1)}</span>
                    <div><span className="cmt-name">{c.name}</span><span className="muted" style={{ fontSize: 12 }}>{timeAgo(c.created_at)}</span><div className="cmt-body">{c.body}</div></div>
                    {c.user_id === me?.userId ? <button className="btn ghost sm icon-btn" onClick={() => delComment(c.id)} aria-label="코멘트 삭제"><Trash2 size={14} /></button> : <span />}
                  </div>
                ))}
                <form className="cmt-form" onSubmit={(e) => { e.preventDefault(); postComment(q.id); }}>
                  <input className="input" placeholder="짝에게 남길 메모 (헷갈린 이유, 암기 팁…)" value={drafts[q.id] ?? ""} onChange={(e) => setDrafts((d) => ({ ...d, [q.id]: e.target.value }))} maxLength={1000} />
                  <button className="btn sm" type="submit" disabled={!(drafts[q.id] || "").trim()} aria-label="코멘트 등록"><Send size={14} /></button>
                </form>
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
