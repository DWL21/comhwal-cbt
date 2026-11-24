import { ArrowRight } from "lucide-react";
import { useEffect, useState } from "react";
import { loadQuestionsByIds } from "../../api";
import QuestionView from "../../components/QuestionView";
import type { Question } from "../../types";
import { recordAnswer } from "../../learn/store";

export type Result = { id: string; pick: number | null; ok: boolean; stem: string };

/** 한 문제씩: 보기를 고르면 바로 채점·보기별 해설 → 다음. 모두 끝나면 onDone. */
export default function Solver({ ids, onDone, title }: { ids: string[]; onDone: (r: Result[]) => void; title: React.ReactNode }) {
  const [qs, setQs] = useState<Question[] | null>(null);
  const [err, setErr] = useState("");
  const [i, setI] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [results, setResults] = useState<Result[]>([]);

  useEffect(() => {
    loadQuestionsByIds(ids)
      .then((list) => {
        const by = new Map(list.map((q) => [q.id, q]));
        setQs(ids.map((id) => by.get(id)).filter((q): q is Question => !!q));
      })
      .catch((e) => setErr((e as Error).message));
  }, [ids]);

  const q = qs?.[i];
  const last = !!qs && i === qs.length - 1;

  const answer = (n: number | null) => {
    if (!q || revealed) return;
    const ok = n === q.answer;
    recordAnswer(q.id, n ?? 0, ok);
    setPick(n);
    setRevealed(true);
    setResults((r) => [...r, { id: q.id, pick: n, ok, stem: q.stem.split("\n")[0] }]);
  };
  const next = () => {
    if (last) return onDone(results);
    setI(i + 1);
    setPick(null);
    setRevealed(false);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("textarea, input")) return;
      if (revealed && (e.key === "Enter" || e.key === "ArrowRight")) { e.preventDefault(); next(); }
      if (!revealed && /^[1-4]$/.test(e.key)) answer(Number(e.key));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (err) return <p className="error-text">{err}</p>;
  if (!qs || !q) return <p className="muted">문제를 불러오는 중…</p>;

  return (
    <div className="ln-solver">
      <div className="ln-solver-top">{title}<span className="muted num">{i + 1} / {qs.length}</span></div>
      <div className="ln-seg" aria-hidden>
        {qs.map((x, k) => {
          const r = results[k];
          return <span key={x.id} className={r ? (r.ok ? "ok" : "no") : k === i ? "cur" : ""} />;
        })}
      </div>
      <div className="panel ln-qcard">
        <QuestionView key={q.id} q={q} no={i + 1} choice={pick} onChoose={revealed ? undefined : answer} reveal={revealed} showMeta />
      </div>
      <div className="ln-solver-act">
        {!revealed ? (
          <button className="btn ghost" onClick={() => answer(null)}>모르겠어요 · 해설 보기</button>
        ) : (
          <button className="btn primary lg ln-wide" onClick={next}>{last ? "결과 보기" : "다음 문제"} <ArrowRight size={18} /></button>
        )}
      </div>
    </div>
  );
}
