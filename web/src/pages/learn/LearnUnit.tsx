import { GraduationCap, Lock, Shuffle, Star, Swords } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { api } from "../../api";
import type { Question } from "../../types";
import { UNIT_BY_ID, unitLabel } from "../../learn/lessons";
import { stageKey, stageOpen, STAGES } from "../../learn/flow";
import { useLearn, usePartners } from "../../learn/store";
import LearnShell from "./Shell";

export default function LearnUnit() {
  const { id = "" } = useParams();
  const u = UNIT_BY_ID[id];
  const s = useLearn();
  const partner = usePartners()[0];
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!u) return <Navigate to="/learn" replace />;
  const stages = STAGES[id] || [];
  const lesson = s.lessons[id];

  // 예상 문제(합성)는 기존 공부하기 모드로: 주제별 10문제, 바로 채점
  const extra = async (topic: string) => {
    setBusy(true);
    setErr("");
    try {
      const [subject, name] = topic.split("|");
      const r = await api<{ questions: Question[] }>("/api/custom", { method: "POST", json: { kind: "topic", subject: Number(subject), topic: name, count: 10, source: "syn" } });
      const a = await api<{ id: string }>("/api/attempts", { method: "POST", json: { setId: "custom:topic", mode: "practice", questionIds: r.questions.map((q) => q.id) } });
      nav(`/attempt/${a.id}`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <LearnShell back={{ to: "/learn", label: "전체 과정" }}>
      <p className="ln-eyebrow">{unitLabel(u)}</p>
      <h1 className="ln-h1">{u.title}</h1>
      <p className="ln-hook">“{u.hook}”</p>

      <ol className="ln-steps">
        <li>
          <Link to={`/learn/${id}/lesson`} className={`ln-step ${lesson?.done ? "done" : "todo"}`}>
            <GraduationCap size={22} />
            <span>
              <b>강의</b>
              <span className="muted">{u.slides.length}장 · {lesson?.done ? "완료" : lesson?.slide ? `${lesson.slide + 1}장까지 들음` : "약 5분"}</span>
            </span>
            {partner?.state.lessons[id]?.done && <span className="chip partner">짝 완료</span>}
          </Link>
        </li>
        {stages.map((ids, i) => {
          const open = stageOpen(s, id, i);
          const rec = s.stages[stageKey(id, i)];
          const prec = partner?.state.stages[stageKey(id, i)];
          const body = (
            <>
              {open ? <Swords size={22} /> : <Lock size={22} />}
              <span>
                <b>실전 스테이지 {i + 1}</b>
                <span className="muted">
                  기출 {ids.length}문제
                  {rec ? ` · 최고 ${rec.best}/${rec.total}` : open ? "" : i === 0 ? " · 강의를 마치면 열려요" : " · 앞 스테이지 60% 이상"}
                </span>
              </span>
              {prec && <span className="chip partner" title="짝의 최고 기록">짝 {prec.best}/{prec.total}</span>}
              <span className="ln-stars3" aria-label={`별 ${rec?.stars || 0}개`}>
                {[0, 1, 2].map((k) => <Star key={k} size={16} className={k < (rec?.stars || 0) ? "on" : ""} />)}
              </span>
            </>
          );
          return (
            <li key={i}>
              {open ? <Link to={`/learn/${id}/s/${i}`} className={`ln-step ${rec?.stars ? "done" : "todo"}`}>{body}</Link> : <div className="ln-step locked">{body}</div>}
            </li>
          );
        })}
      </ol>

      {u.topics.length > 0 && (
        <section className="ln-extra">
          <h3><Shuffle size={16} /> 예상 문제로 더 풀기</h3>
          <p className="muted ln-small">기출 출제 방식으로 만든 새 문제 10개씩. 바로 정답과 해설을 보는 공부하기 모드로 열려요.</p>
          <div className="ln-chips">
            {u.topics.map((t) => <button key={t} className="chip" disabled={busy} onClick={() => extra(t)}>{t.split("|")[1]}</button>)}
          </div>
          {err && <p className="error-text">{err}</p>}
        </section>
      )}
    </LearnShell>
  );
}
