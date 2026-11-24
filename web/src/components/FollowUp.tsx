import { Loader2, MessageCircleQuestion, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, getSession } from "../api";
import { Md } from "../md";

export type QA = { id: number; qid: string; user_id: string; name?: string; title: string; question: string; answer: string; ms: number; created_at: number };

const SUGGEST = ["왜 다른 보기는 틀렸는지 더 자세히", "비슷하게 헷갈리는 개념과 비교해 주세요", "시험에 어떻게 변형돼서 나오나요?"];
const SUGGEST_LESSON = ["예시를 하나 더 들어 주세요", "기출에서는 어떻게 물어보나요?", "헷갈리는 개념과 비교해 주세요"];

/**
 * 꼬리 질문: 펼칠 때 그 문제의 방 기록을 불러오고, 질문하면 Worker → pahidc Codex 프록시로 묻는다(oracle 과 같은 프록시).
 * 질문과 답은 Worker가 D1(qa)에 방 단위로 기록하므로 두 사람이 같이 본다.
 */
export default function FollowUp({ qid, title, choice = null, context }: { qid: string; title: string; choice?: number | null; context?: string }) {
  const me = getSession();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<QA[] | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setOpen(false); setItems(null); setErr(""); setQ(""); }, [qid]);

  useEffect(() => {
    if (!open || items) return;
    api<{ items: QA[] }>(`/api/qa?qid=${encodeURIComponent(qid)}`)
      .then((d) => setItems(d.items))
      .catch(() => setItems([]));
  }, [open, items, qid]);

  useEffect(() => { if (busy || items?.length) endRef.current?.scrollIntoView({ block: "nearest" }); }, [busy, items]);

  const ask = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true);
    setErr("");
    try {
      const { item } = await api<{ item: QA }>("/api/ask", { method: "POST", json: { qid, title, question, choice, context } });
      setItems((xs) => [...(xs || []), item]);
      setQ("");
    } catch (e) {
      setErr((e as Error).message || "답을 받지 못했어요.");
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className="fu-open" onClick={() => setOpen(true)}>
        <MessageCircleQuestion size={17} /> 꼬리 질문하기
      </button>
    );
  }

  return (
    <section className="fu" lang="ko">
      <h4><MessageCircleQuestion size={16} /> 꼬리 질문 <Link to="/qa" className="fu-log">전체 기록 →</Link></h4>
      {items === null && <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>기록을 불러오는 중…</p>}
      {items?.map((it) => (
        <div key={it.id} className="fu-pair">
          <p className={`fu-q ${it.user_id === me?.userId ? "" : "partner"}`}>
            {it.user_id !== me?.userId && <span className="fu-who">{it.name}</span>}
            {it.question}
          </p>
          <div className="fu-a"><Md src={it.answer} /></div>
        </div>
      ))}
      {busy && (
        <div className="fu-pair">
          <p className="fu-q">{q}</p>
          <p className="fu-a fu-wait"><Loader2 size={16} className="spin" /> 강사가 생각하는 중… (10초 안팎)</p>
        </div>
      )}
      <div ref={endRef} />
      {err && <p className="error-text" style={{ margin: 0 }}>{err}</p>}
      {!busy && items?.length === 0 && (
        <div className="fu-suggest">
          {(context ? SUGGEST_LESSON : SUGGEST).map((s) => <button key={s} type="button" className="chip" onClick={() => { setQ(s); void ask(s); }}>{s}</button>)}
        </div>
      )}
      <form className="fu-form" onSubmit={(e) => { e.preventDefault(); void ask(q); }}>
        <textarea
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(q); } }}
          placeholder="궁금한 점을 물어보세요 (Enter 보내기, Shift+Enter 줄바꿈)"
          rows={2}
          disabled={busy}
        />
        <button className="btn primary" disabled={!q.trim() || busy} aria-label="보내기"><Send size={16} /></button>
      </form>
    </section>
  );
}
