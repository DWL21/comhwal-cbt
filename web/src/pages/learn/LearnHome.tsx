import { ArrowRight, BookMarked, Check, RotateCcw, Star, Target } from "lucide-react";
import { reviewStats } from "../../drill/engine";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, getSession } from "../../api";
import type { Me } from "../../types";
import { PARTS, UNITS } from "../../learn/lessons";
import { nextStep, overall, STAGES, unitProgress } from "../../learn/flow";
import { resetMine, useLearn, usePartners } from "../../learn/store";
import LearnShell from "./Shell";

export default function LearnHome() {
  const s = useLearn();
  const partners = usePartners();
  const nav = useNavigate();
  const me = getSession()!;
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    api<Me>("/api/me").then((m) => setNames(Object.fromEntries(m.members.map((x) => [x.id, x.name])))).catch(() => {});
  }, []);

  const next = nextStep(s);
  const pct = overall(s);
  const solved = Object.keys(s.answers).length;
  const correct = Object.values(s.answers).filter((a) => a.ok).length;
  const wrongN = Object.keys(s.wrong).length;
  const totalQ = Object.values(STAGES).reduce((a, st) => a + st.flat().length, 0);
  const partner = partners[0];
  const pName = partner ? names[partner.userId] ?? "짝" : "";

  return (
    <LearnShell>
      <section className="ln-hero">
        <div>
          <p className="ln-eyebrow">학습 모드 · 3과목 18단원</p>
          <h1>강의 듣고, 기출로 확인하고,<br />틀린 건 다시.</h1>
          <p className="muted">단원마다 짧은 강의와 O/X 체크, 이어서 그 단원 기출 원본을 5문제씩 풉니다. 60% 넘게 맞히면 다음 스테이지가 열려요.</p>
        </div>
        <button className="ln-next" onClick={() => nav(next.to)}>
          <span className="ln-next-k">지금 할 차례</span>
          <span className="ln-next-t">{next.label}</span>
          <span className="ln-next-s">{next.sub}</span>
          <span className="ln-next-go">시작하기 <ArrowRight size={18} /></span>
        </button>
      </section>

      <section className="ln-ov">
        <div className="ln-ov-i">
          <span className="ln-ov-k">내 진도</span>
          <span className="ln-ov-v num">{pct}%</span>
          <span className="ln-bar"><span style={{ width: `${pct}%` }} /></span>
        </div>
        {partner && (
          <div className="ln-ov-i partner">
            <span className="ln-ov-k">{pName} 진도</span>
            <span className="ln-ov-v num">{overall(partner.state)}%</span>
            <span className="ln-bar partner"><span style={{ width: `${overall(partner.state)}%` }} /></span>
          </div>
        )}
        <div className="ln-ov-i">
          <span className="ln-ov-k">푼 기출</span>
          <span className="ln-ov-v num">{solved}<small>/{totalQ}</small></span>
          <span className="muted ln-small">정답률 {solved ? Math.round((correct / solved) * 100) : 0}%</span>
        </div>
        <Link className="ln-ov-i link" to="/learn/review">
          <span className="ln-ov-k"><BookMarked size={15} /> 오답 노트</span>
          <span className="ln-ov-v num">{wrongN}</span>
          <span className="muted ln-small">두 번 연속 맞히면 졸업</span>
        </Link>
        <Link className="ln-ov-i link" to="/drill">
          <span className="ln-ov-k"><Target size={15} /> N제 드릴</span>
          <span className="ln-ov-v num">{reviewStats(s).due}</span>
          <span className="muted ln-small">지금 복습할 문제 · 약점 주제 집중</span>
        </Link>
      </section>

      {[0, 1, 2, 3].map((part) => (
        <section key={part} className="ln-part">
          <h2>{PARTS[part]}</h2>
          <ol className="ln-path">
            {UNITS.filter((u) => u.part === part).map((u) => {
              const p = unitProgress(s, u.id);
              const pp = partner ? unitProgress(partner.state, u.id) : null;
              const complete = p.done === p.total;
              const current = next.unit?.id === u.id;
              return (
                <li key={u.id}>
                  <Link to={`/learn/${u.id}`} className={`ln-unit ${complete ? "complete" : ""} ${current ? "current" : ""}`}>
                    <span className="ln-unit-no num">{complete ? <Check size={18} /> : u.part === 0 ? "0" : u.no}</span>
                    <span className="ln-unit-body">
                      <span className="ln-unit-t">{u.title}</span>
                      <span className="ln-unit-s">{u.subtitle}</span>
                      <span className="ln-bar sm">
                        <span style={{ width: `${p.ratio * 100}%` }} />
                        {pp && pp.ratio > 0 && <i className="ln-mark" style={{ left: `${pp.ratio * 100}%` }} title={`${pName} ${Math.round(pp.ratio * 100)}%`} />}
                      </span>
                    </span>
                    <span className="ln-unit-r">
                      {p.maxStars > 0 && <span className="ln-stars num"><Star size={14} /> {p.stars}/{p.maxStars}</span>}
                      {current && <span className="ln-now">진행 중</span>}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </section>
      ))}

      <footer className="ln-foot">
        <span className="muted ln-small">진도는 내 모든 기기에 자동 저장되고, {partner ? `${pName}님에게도` : "짝에게도"} 보여요. 진도 막대의 주황 점이 짝의 위치예요.</span>
        <button className="text-link" onClick={() => { if (confirm(`${me.name}님의 학습 모드 진도·XP·오답 노트를 지울까요? 되돌릴 수 없어요.`)) resetMine(); }}>
          <RotateCcw size={13} /> 내 진도 처음부터
        </button>
      </footer>
    </LearnShell>
  );
}
