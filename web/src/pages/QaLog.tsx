import { ArrowLeft, MessageCircleQuestion, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, getSession } from "../api";
import type { QA } from "../components/FollowUp";
import { Md } from "../md";
import UsageCard from "../components/UsageCard";

export default function QaLog() {
  const me = getSession();
  const [items, setItems] = useState<QA[] | null>(null);
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    api<{ items: QA[] }>("/api/qa").then((d) => setItems(d.items)).catch(() => setItems([]));
  }, []);

  const del = async (id: number) => {
    if (!confirm("이 질문과 답을 기록에서 지울까요?")) return;
    await api(`/api/qa/${id}`, { method: "DELETE" }).catch(() => null);
    setItems((xs) => xs?.filter((x) => x.id !== id) || null);
  };

  const f = filter.trim().toLowerCase();
  const shown = (items || []).filter((x) => !f || `${x.title} ${x.question} ${x.answer}`.toLowerCase().includes(f));

  return (
    <>
      <div className="topbar"><div className="topbar-in">
        <Link to="/" className="btn ghost sm"><ArrowLeft size={16} />홈</Link>
        <strong style={{ fontSize: 15 }}>꼬리 질문 기록</strong>
      </div></div>
      <main className="page qa-log">
        <div className="page-head">
          <div>
            <h1><MessageCircleQuestion size={24} style={{ verticalAlign: -3, color: "var(--accent)" }} /> 꼬리 질문 기록</h1>
            <p>해설 아래에서 물어본 질문과 답이 모두 남아요. 짝이 물어본 것도 같이 보여요.</p>
          </div>
        </div>
        <UsageCard />
        <input className="input qa-search" type="search" placeholder="질문·답 검색" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {items === null && <div className="skeleton" style={{ height: 120 }} />}
        {items?.length === 0 && <div className="empty panel"><strong>아직 질문이 없어요</strong>공부하기 모드에서 해설 아래 '꼬리 질문하기'를 눌러 보세요.</div>}
        <ul className="qa-list">
          {shown.map((x) => (
            <li key={x.id} className={open === x.id ? "open" : ""}>
              <button type="button" className="qa-head" onClick={() => setOpen(open === x.id ? null : x.id)}>
                <span className="qa-title">{x.title}</span>
                <span className="qa-q">{x.question}</span>
                <span className="muted num" style={{ fontSize: 12.5 }}>
                  {x.name}{x.user_id === me?.userId ? " (나)" : ""} · {new Date(x.created_at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </span>
              </button>
              {open === x.id && (
                <div className="qa-body">
                  <Md src={x.answer} />
                  {x.user_id === me?.userId && <button type="button" className="text-link" onClick={() => void del(x.id)}><Trash2 size={13} /> 기록에서 지우기</button>}
                </div>
              )}
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
