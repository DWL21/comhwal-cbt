import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { getSession } from "./api";
import Entry from "./pages/Entry";
import Exam from "./pages/Exam";
import Home from "./pages/Home";
import Match from "./pages/Match";
import QaLog from "./pages/QaLog";
import Result from "./pages/Result";
import LearnHome from "./pages/learn/LearnHome";
import LearnUnit from "./pages/learn/LearnUnit";
import Lesson from "./pages/learn/Lesson";
import Stage from "./pages/learn/Stage";
import Review from "./pages/learn/Review";
import Drill from "./pages/learn/Drill";

function Guard({ children }: { children: React.ReactElement }) {
  const loc = useLocation();
  if (!getSession()) return <Navigate to={`/enter${loc.search}`} replace />;
  return children;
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
