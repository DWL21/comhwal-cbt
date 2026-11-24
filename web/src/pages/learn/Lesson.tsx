import { ChevronLeft, ChevronRight, Lightbulb, PartyPopper, TriangleAlert, X } from "lucide-react";
import { useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import FollowUp from "../../components/FollowUp";
import { Inline, Md } from "../../md";
import { STAGES } from "../../learn/flow";
import { UNIT_BY_ID, UNITS, unitLabel, type Check } from "../../learn/lessons";
import { addXp, update, useLearn } from "../../learn/store";
import LearnShell from "./Shell";

function OX({ c, answered, onAnswer }: { c: Check; answered: boolean | undefined; onAnswer: (v: boolean) => void }) {
  const done = answered !== undefined;
  const right = done && answered === c.answer;
  return (
    <div className="ln-ox">
      <span className="ln-ox-tag">체크 · O일까 X일까?</span>
      <p className="ln-ox-q"><Inline text={c.q} /></p>
      <div className="ln-ox-btns">
        {[true, false].map((v) => (
          <button
            key={String(v)}
            type="button"
            disabled={done}
            className={`ln-ox-b ${done && v === c.answer ? "right" : ""} ${done && answered === v && v !== c.answer ? "wrong" : ""}`}
            onClick={() => onAnswer(v)}
          >
            {v ? "O" : "X"}
          </button>
        ))}
      </div>
      {done && (
        <p className={`ln-ox-why ${right ? "ok" : "no"}`}>
          <b>{right ? "맞았어요! " : `정답은 ${c.answer ? "O" : "X"}. `}</b>
          <Inline text={c.why} />
        </p>
      )}
    </div>
  );
}

export default function Lesson() {
  const { id = "" } = useParams();
  const u = UNIT_BY_ID[id];
  const nav = useNavigate();
  const s = useLearn();
  const rec = s.lessons[id];
  const [i, setI] = useState(() => Math.max(0, Math.min(rec?.done ? 0 : rec?.slide || 0, (u?.slides.length || 1) - 1)));
  const [finished, setFinished] = useState(false);
  if (!u) return <Navigate to="/learn" replace />;

  const slide = u.slides[i];
  const last = i === u.slides.length - 1;
  const checkAnswered = rec?.checks?.[i];
  const needCheck = !!slide.check && checkAnswered === undefined;

  const go = (n: number) => {
    setI(n);
    update((st) => {
      const l = (st.lessons[id] ||= { slide: 0, done: false, checks: {} });
      if (!l.done) l.slide = Math.max(l.slide, n);
    });
    window.scrollTo({ top: 0 });
  };
  const answer = (v: boolean) =>
    update((st) => {
      const l = (st.lessons[id] ||= { slide: 0, done: false, checks: {} });
      l.checks ||= {};
      if (l.checks[i] !== undefined) return;
      l.checks[i] = v;
      if (v === slide.check!.answer) addXp(st, 5);
    });
  const finish = () => {
    update((st) => {
      const l = (st.lessons[id] ||= { slide: 0, done: false, checks: {} });
      if (!l.done) addXp(st, 20);
      l.done = true;
      l.slide = 0;
    });
    setFinished(true);
    window.scrollTo({ top: 0 });
  };

  if (finished) {
    const nextUnit = UNITS[UNITS.findIndex((x) => x.id === id) + 1];
    const hasStages = (STAGES[id] || []).length > 0;
    return (
      <LearnShell>
        <div className="ln-done">
          <PartyPopper size={44} className="ln-party" />
          <h1>{u.part === 0 ? "오리엔테이션 완료!" : `${u.title} 강의 완료!`}</h1>
          <p className="muted">+20 XP. {hasStages ? "이제 배운 걸 기출로 확인해 볼까요?" : "본격적으로 시작해 봅시다."}</p>
          <div className="ln-row-btns">
            {hasStages && <button className="btn primary lg" onClick={() => nav(`/learn/${id}/s/0`)}>실전 스테이지 1 시작</button>}
            {!hasStages && nextUnit && <button className="btn primary lg" onClick={() => nav(`/learn/${nextUnit.id}/lesson`)}>{unitLabel(nextUnit)} {nextUnit.title}</button>}
            <Link className="btn lg" to={`/learn/${id}`}>단원 목차</Link>
          </div>
        </div>
      </LearnShell>
    );
  }

  return (
    <LearnShell>
      <div className="ln-lesson">
        <div className="ln-lesson-top">
          <Link to={`/learn/${id}`} className="ln-back"><X size={16} /> {unitLabel(u)} · {u.title}</Link>
          <span className="muted num">{i + 1} / {u.slides.length}</span>
        </div>
        <div className="ln-dots" aria-hidden>
          {u.slides.map((_, k) => <span key={k} className={k < i ? "past" : k === i ? "cur" : ""} />)}
        </div>

        {i === 0 && <p className="ln-hook">“{u.hook}”</p>}

        <article className="ln-slide">
          <h2>{slide.title}</h2>
          <Md src={slide.body} />
          {slide.analogy && (
            <div className="ln-callout analogy">
              <Lightbulb size={18} />
              <div><b>이렇게 생각해 보세요</b><p><Inline text={slide.analogy} /></p></div>
            </div>
          )}
          {slide.trap && (
            <div className="ln-callout trap">
              <TriangleAlert size={18} />
              <div><b>시험 함정</b><p><Inline text={slide.trap} /></p></div>
            </div>
          )}
          {slide.check && <OX key={`${id}-${i}`} c={slide.check} answered={checkAnswered} onAnswer={answer} />}
          <FollowUp
            key={`fu-${id}-${i}`}
            qid={`lesson:${id}:${i}`}
            title={`${unitLabel(u)} · ${slide.title}`}
            context={[
              `강의: ${unitLabel(u)} ${u.title} — ${i + 1}장 「${slide.title}」`,
              slide.body,
              slide.analogy ? `비유: ${slide.analogy}` : "",
              slide.trap ? `시험 함정: ${slide.trap}` : "",
              slide.check ? `체크 문제(O/X): ${slide.check.q} → ${slide.check.answer ? "O" : "X"}. ${slide.check.why}` : "",
            ].filter(Boolean).join("\n\n")}
          />
        </article>

        <nav className="ln-lesson-nav">
          <button className="btn" disabled={i === 0} onClick={() => go(i - 1)}><ChevronLeft size={16} /> 이전</button>
          {last ? (
            <button className="btn primary" disabled={needCheck} onClick={finish}>{needCheck ? "체크 문제를 풀어 보세요" : "강의 마치기"}</button>
          ) : (
            <button className="btn primary" disabled={needCheck} onClick={() => go(i + 1)}>{needCheck ? "체크 문제를 풀어 보세요" : <>다음 <ChevronRight size={16} /></>}</button>
          )}
        </nav>
      </div>
    </LearnShell>
  );
}
