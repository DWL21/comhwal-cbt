import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { getSession } from "./api";
import Entry from "./pages/Entry";
import Exam from "./pages/Exam";
import Home from "./pages/Home";
import Match from "./pages/Match";
import QaLog from "./pages/QaLog";
import Result from "./pages/Result";
import { lazy, Suspense, useState, type ComponentType } from "react";
import { Loader2, RotateCcw } from "lucide-react";
import { loadContent } from "./content";

/*
 * 학습 모드·드릴 화면은 강의·문제 목록(R2 콘텐츠)을 받은 뒤에 불러온다(content.ts).
 * 받지 못하면(오프라인·토큰 만료) 다시 시도 버튼을 보인다.
 */
function withContent(load: () => Promise<{ default: ComponentType }>) {
  return lazy(() => loadContent().then(load, (e: Error) => ({ default: () => <ContentError msg={e.message} /> })));
}
function ContentError({ msg }: { msg: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <main className="page ln-page"><div className="ln-center">
      <p className="muted">{msg}</p>
      <button className="btn" disabled={busy} onClick={() => { setBusy(true); location.reload(); }}><RotateCcw size={15} /> 다시 시도</button>
    </div></main>
  );
}
const Loading = () => <main className="page ln-page"><p className="muted"><Loader2 size={15} className="spin" /> 강의·문제를 불러오는 중…</p></main>;

const LearnHome = withContent(() => import("./pages/learn/LearnHome"));
const LearnUnit = withContent(() => import("./pages/learn/LearnUnit"));
const Lesson = withContent(() => import("./pages/learn/Lesson"));
const Stage = withContent(() => import("./pages/learn/Stage"));
const Review = withContent(() => import("./pages/learn/Review"));
const Practical = lazy(() => import("./pages/Practical"));
const Drill = withContent(() => import("./pages/learn/Drill"));

function Guard({ children }: { children: React.ReactElement }) {
  const loc = useLocation();
  if (!getSession()) return <Navigate to={`/enter${loc.search}`} replace />;
  return <Suspense fallback={<Loading />}>{children}</Suspense>;
}

export default function App() {
  return (
    <Routes>
      <Route path="/enter" element={<Entry />} />
      <Route path="/" element={<Guard><Home /></Guard>} />
      <Route path="/attempt/:id" element={<Guard><Exam /></Guard>} />
      <Route path="/attempt/:id/result" element={<Guard><Result /></Guard>} />
      <Route path="/qa" element={<Guard><QaLog /></Guard>} />
      <Route path="/learn" element={<Guard><LearnHome /></Guard>} />
      <Route path="/practical/:unitId?" element={<Guard><Practical /></Guard>} />
      <Route path="/drill" element={<Guard><Drill /></Guard>} />
      <Route path="/learn/review" element={<Guard><Review /></Guard>} />
      <Route path="/learn/:id" element={<Guard><LearnUnit /></Guard>} />
      <Route path="/learn/:id/lesson" element={<Guard><Lesson /></Guard>} />
      <Route path="/learn/:id/s/:n" element={<Guard><Stage /></Guard>} />
      <Route path="/match/:id" element={<Guard><Match /></Guard>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
