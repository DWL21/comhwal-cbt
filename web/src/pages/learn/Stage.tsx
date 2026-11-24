import { Check, Lock, RotateCcw, Star, X } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { UNIT_BY_ID, UNITS, unitLabel } from "../../learn/lessons";
import { stageKey, stageOpen, STAGES } from "../../learn/flow";
import { addXp, getState, starsFor, update, useLearn } from "../../learn/store";
import LearnShell from "./Shell";
import Solver, { type Result } from "./Solver";

const CHEERS = [
  "괜찮아요. 틀린 문제가 제일 좋은 선생님이에요. 해설을 한 번 더 보고 다시 도전!",
  "통과! 별을 더 모으려면 다시 풀어 보세요.",
  "아주 좋아요. 거의 다 왔어요!",
  "만점! 이 주제는 완전히 내 것이 됐네요.",
];

export default function Stage() {
  const { id = "", n = "0" } = useParams();
  const idx = Number(n);
  const u = UNIT_BY_ID[id];
  const s = useLearn();
  const nav = useNavigate();
  const [run, setRun] = useState(0);
  const [result, setResult] = useState<{ r: Result[]; stars: number; prevStars: number } | null>(null);
  const ids = STAGES[id]?.[idx];
  if (!u || !ids) return <Navigate to="/learn" replace />;

  if (!stageOpen(s, id, idx) && !result) {
    return (
      <LearnShell back={{ to: `/learn/${id}`, label: u.title }}>
        <div className="ln-center">
          <Lock size={36} />
          <h2>아직 잠겨 있어요</h2>
          <p className="muted">{idx === 0 ? "강의를 먼저 들어 볼까요?" : `스테이지 ${idx}에서 60% 이상 맞히면 열립니다.`}</p>
          <Link className="btn primary" to={idx === 0 ? `/learn/${id}/lesson` : `/learn/${id}/s/${idx - 1}`}>{idx === 0 ? "강의 듣기" : `스테이지 ${idx} 풀기`}</Link>
        </div>
      </LearnShell>
    );
  }

  const done = (r: Result[]) => {
    const score = r.filter((x) => x.ok).length;
    const stars = starsFor(score, r.length);
    const key = stageKey(id, idx);
    const prevStars = getState().stages[key]?.stars || 0;
    update((st) => {
      const prev = st.stages[key];
      st.stages[key] = { best: Math.max(prev?.best || 0, score), total: r.length, stars: Math.max(prev?.stars || 0, stars) };
      if (stars > prevStars) addXp(st, (stars - prevStars) * 10);
    });
    setResult({ r, stars, prevStars });
    window.scrollTo({ top: 0 });
  };

  if (result) {
    const score = result.r.filter((x) => x.ok).length;
    const hasNext = idx + 1 < STAGES[id].length;
    const passed = result.stars >= 1;
    const nextUnit = UNITS[UNITS.findIndex((x) => x.id === id) + 1];
    return (
      <LearnShell>
        <div className="ln-result">
          <p className="ln-eyebrow">{unitLabel(u)} {u.title} · 스테이지 {idx + 1}</p>
          <div className="ln-big-stars">{[0, 1, 2].map((k) => <Star key={k} size={44} className={k < result.stars ? "on" : ""} />)}</div>
          <h1 className="num">{score} / {result.r.length}</h1>
          <p className="muted">{CHEERS[result.stars]}</p>
          {result.stars > result.prevStars && <p className="ln-xp">+{(result.stars - result.prevStars) * 10} XP 별 보너스</p>}
          <ul className="ln-res">
            {result.r.map((x) => (
              <li key={x.id} className={x.ok ? "ok" : "no"}>
                {x.ok ? <Check size={16} /> : <X size={16} />}
                <span className="ln-ell">{x.stem}</span>
              </li>
            ))}
          </ul>
          <div className="ln-row-btns">
            {passed && hasNext && <button className="btn primary lg" onClick={() => { setResult(null); nav(`/learn/${id}/s/${idx + 1}`); }}>스테이지 {idx + 2}로</button>}
            {passed && !hasNext && nextUnit && <button className="btn primary lg" onClick={() => nav(`/learn/${nextUnit.id}/lesson`)}>{unitLabel(nextUnit)} {nextUnit.title}</button>}
            {passed && !hasNext && !nextUnit && <button className="btn primary lg" onClick={() => nav("/")}>실전 모의고사 보러 가기</button>}
            <button className={`btn lg ${passed ? "" : "primary"}`} onClick={() => { setResult(null); setRun(run + 1); }}><RotateCcw size={16} /> 다시 풀기</button>
            <Link className="btn lg" to={`/learn/${id}`}>단원 목차</Link>
          </div>
        </div>
      </LearnShell>
    );
  }

  return (
    <LearnShell>
      <Solver
        key={`${id}-${idx}-${run}`}
        ids={ids}
        onDone={done}
        title={<Link to={`/learn/${id}`} className="ln-back"><X size={16} /> {u.title} · 스테이지 {idx + 1}</Link>}
      />
    </LearnShell>
  );
}
