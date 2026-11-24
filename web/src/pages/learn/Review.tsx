import { BookMarked, PartyPopper, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { UNITS } from "../../learn/lessons";
import { STAGES } from "../../learn/flow";
import { getState, useLearn } from "../../learn/store";
import LearnShell from "./Shell";
import Solver, { type Result } from "./Solver";

const shuffle = <T,>(a: T[]) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

// 문제 id → 단원
const UNIT_OF: Record<string, string> = {};
for (const u of UNITS) for (const ids of STAGES[u.id] || []) for (const q of ids) UNIT_OF[q] = u.id;

export default function Review() {
  const s = useLearn();
  const [run, setRun] = useState<string[] | null>(null);
  const [last, setLast] = useState<Result[] | null>(null);
  const ids = Object.keys(s.wrong);
  const byUnit: Record<string, number> = {};
  ids.forEach((q) => { const u = UNIT_OF[q]; if (u) byUnit[u] = (byUnit[u] || 0) + 1; });

  if (run) {
    return (
      <LearnShell>
        <Solver ids={run} onDone={(r) => { setLast(r); setRun(null); }} title={<button className="ln-back text-link" onClick={() => setRun(null)}><X size={16} /> 오답 노트</button>} />
      </LearnShell>
    );
  }

  const start = (unit?: string) => {
    const pool = Object.keys(getState().wrong).filter((q) => !unit || UNIT_OF[q] === unit);
    setLast(null);
    setRun(shuffle(pool).slice(0, 10));
  };

  return (
    <LearnShell back={{ to: "/learn", label: "전체 과정" }}>
      <h1 className="ln-h1"><BookMarked size={26} /> 오답 노트</h1>
      <p className="muted">학습 모드에서 틀린 문제가 자동으로 모입니다. 이후 <b>두 번 연속</b> 맞히면 노트에서 졸업해요. 한 번에 최대 10문제씩 섞어서 냅니다.</p>
      {last && <p className="ln-xp">방금 {last.length}문제 중 {last.filter((x) => x.ok).length}문제 정답!</p>}
      {ids.length === 0 ? (
        <div className="ln-center">
          <PartyPopper size={36} />
          <h2>오답 노트가 비어 있어요</h2>
          <p className="muted">스테이지에서 틀린 문제가 여기에 쌓입니다.</p>
          <Link className="btn primary" to="/learn">학습 이어 가기</Link>
        </div>
      ) : (
        <>
          <button className="btn primary lg" onClick={() => start()}>오답 {Math.min(ids.length, 10)}문제 풀기 (전체 {ids.length})</button>
          <h3 className="ln-sub">단원별로 풀기</h3>
          <div className="ln-chips">
            {UNITS.filter((u) => byUnit[u.id]).map((u) => (
              <button key={u.id} className="chip" onClick={() => start(u.id)}>{u.title} <b className="num">{byUnit[u.id]}</b></button>
            ))}
          </div>
        </>
      )}
    </LearnShell>
  );
}
