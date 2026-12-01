import ModelPicker from "./ModelPicker";
import ElapsedTime from "./ElapsedTime";
import { Clock, Loader2, MessageCircleQuestion, RotateCcw, Send, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, getSession } from "../api";
import { cancel, enqueue, retry, useAskQueue, type QA } from "../askQueue";
import { Md } from "../md";

export type { QA };

const SUGGEST = ["왜 다른 보기는 틀렸는지 더 자세히", "비슷하게 헷갈리는 개념과 비교해 주세요", "시험에 어떻게 변형돼서 나오나요?"];
const SUGGEST_LESSON = ["예시를 하나 더 들어 주세요", "기출에서는 어떻게 물어보나요?", "헷갈리는 개념과 비교해 주세요"];

/**
 * 꼬리 질문: 펼칠 때 그 문제(슬라이드)의 방 기록을 불러오고, 질문은 큐(askQueue)에 넣어 차례로 묻는다(oracle 과 같은 프록시).
 * 답을 기다리는 동안에도 다음 질문을 쌓을 수 있고, 대기 중·생각하는 중인 질문은 취소할 수 있다.
 * 질문과 답은 Worker가 D1(qa)에 방 단위로 기록하므로 두 사람이 같이 본다.
 */
export default function FollowUp({ qid, title, choice = null, context }: { qid: string; title: string; choice?: number | null; context?: string }) {
  const me = getSession();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<QA[] | null>(null);
  const [q, setQ] = useState("");
  const queue = useAskQueue();
  const endRef = useRef<HTMLDivElement>(null);

  const mine = queue.jobs.filter((j) => j.qid === qid);
  const items = useMemo(() => {
    if (!loaded) return null;
    const seen = new Set(loaded.map((x) => x.id));
    return [...loaded, ...queue.done.filter((x) => x.qid === qid && !seen.has(x.id))];
  }, [loaded, queue.done, qid]);

  useEffect(() => { setOpen(false); setLoaded(null); setQ(""); }, [qid]);
  // 대기 중인 질문이 있으면 다시 왔을 때 펼쳐 둔다
  useEffect(() => { if (mine.length) setOpen(true); }, [mine.length]);

  useEffect(() => {
    if (!open || loaded) return;
    api<{ items: QA[] }>(`/api/qa?qid=${encodeURIComponent(qid)}`)
      .then((d) => setLoaded(d.items))
      .catch(() => setLoaded([]));
  }, [open, loaded, qid]);

  useEffect(() => { if (mine.length || items?.length) endRef.current?.scrollIntoView({ block: "nearest" }); }, [mine.length, items?.length]);

  const ask = (text: string) => {
    const question = text.trim();
    if (!question) return;
    enqueue({ qid, title, question, choice, context });
    setQ("");
  };

  if (!open) {
    return (
      <button type="button" className="fu-open" onClick={() => setOpen(true)}>
        <MessageCircleQuestion size={17} /> 꼬리 질문하기
      </button>
    );
  }

  const ahead = (id: number) => queue.jobs.findIndex((j) => j.id === id);

  return (
    <section className="fu" lang="ko">
      <h4><MessageCircleQuestion size={16} /> 꼬리 질문 <Link to="/qa" className="fu-log">질문 기록 · 사용량 →</Link></h4>
      <ModelPicker />
      {items === null && <p className="muted" style={{ margin: 0, fontSize: 13.5 }}><Loader2 size={14} className="spin" style={{ verticalAlign: -2 }} /> 기록을 불러오는 중…</p>}
      {items?.map((it) => (
        <div key={it.id} className="fu-pair">
          <p className={`fu-q ${it.user_id === me?.userId ? "" : "partner"}`}>
            {it.user_id !== me?.userId && <span className="fu-who">{it.name}</span>}
            {it.question}
          </p>
          <div className="fu-a"><Md src={it.answer} /></div>
        </div>
      ))}
      {mine.map((j) => (
        <div key={`j${j.id}`} className="fu-pair">
          <p className={`fu-q${j.status === "waiting" ? " pending" : ""}`}>{j.question}</p>
          <div className={`fu-a fu-wait${j.status === "error" ? " err" : ""}`}>
            {j.status === "running" && <><Loader2 size={16} className="spin" /> <span>강사가 생각하는 중… <ElapsedTime startedAt={j.startedAt} /></span></>}
            {j.status === "waiting" && <><Clock size={16} /> 차례를 기다리는 중{ahead(j.id) > 0 ? ` (앞에 ${ahead(j.id)}개)` : ""}</>}
            {j.status === "error" && <>{j.error}</>}
            <span className="fu-acts">
              {j.status === "error" && <button type="button" className="fu-act" onClick={() => retry(j.id)}><RotateCcw size={14} /> 다시</button>}
              <button type="button" className="fu-act" onClick={() => cancel(j.id)}><X size={14} /> {j.status === "error" ? "지우기" : "취소"}</button>
            </span>
          </div>
        </div>
      ))}
      <div ref={endRef} />
      {!mine.length && items?.length === 0 && (
        <div className="fu-suggest">
          {(context ? SUGGEST_LESSON : SUGGEST).map((s) => <button key={s} type="button" className="chip" onClick={() => ask(s)}>{s}</button>)}
        </div>
      )}
      <form className="fu-form" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
        <textarea
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(q); } }}
          placeholder={mine.length ? "답을 기다리는 동안 다음 질문을 쌓아 둘 수 있어요" : "궁금한 점을 물어보세요 (Enter 보내기, Shift+Enter 줄바꿈)"}
          rows={2}
        />
        <button className="btn primary" disabled={!q.trim()} aria-label="보내기"><Send size={16} /></button>
      </form>
    </section>
  );
}
