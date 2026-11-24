import { BookOpen, ChevronLeft, Flame, Zap } from "lucide-react";
import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { startLearnSync, streak, useLearn } from "../../learn/store";

/** 학습 모드 공통 상단 바: 홈으로, 연속 학습일, XP */
export default function LearnShell({ children, back }: { children: React.ReactNode; back?: { to: string; label: string } }) {
  const s = useLearn();
  const { pathname } = useLocation();
  useEffect(() => { startLearnSync(); }, []);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);
  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <Link to="/" className="brand"><span className="brand-mark"><BookOpen size={15} /></span>컴활 1급 CBT</Link>
          <Link to="/learn" className="ln-mode">학습 모드</Link>
          <div className="spacer" />
          <span className="ln-pill" title="연속 학습일"><Flame size={15} /><b className="num">{streak(s)}</b>일</span>
          <span className="ln-pill" title="경험치"><Zap size={15} /><b className="num">{s.xp}</b> XP</span>
        </div>
      </header>
      <main className="page ln-page">
        {back && <Link to={back.to} className="ln-back"><ChevronLeft size={16} /> {back.label}</Link>}
        {children}
      </main>
    </>
  );
}
