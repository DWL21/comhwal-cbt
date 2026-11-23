import { ArrowLeft, Copy, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, getSession, loadSet } from "../api";
import type { MatchDetail } from "../types";

export default function Match() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const me = getSession()!;
  const [m, setM] = useState<MatchDetail | null>(null);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");
  const joined = useRef(false);
  const myAttempt = useRef<string | null>(null);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const d = await api<MatchDetail>(`/api/matches/${id}`);
        if (stop) return;
        if (!title) loadSet(d.set_id).then((s) => setTitle(s.title)).catch(() => {});
        if (d.status === "done" && !d.participants.some((p) => p.user_id === me.userId)) {
          setErr("이미 끝난 동시 풀기예요");
          setM(d);
          return;
        }
        if (!joined.current && d.status !== "done") {
          joined.current = true;
          const a = await api<{ id: string }>("/api/attempts", { method: "POST", json: { setId: d.set_id, mode: "exam", matchId: id } });
          myAttempt.current = a.id;
          return tick();
        }
        const mine = d.participants.find((p) => p.user_id === me.userId);
        if (mine) myAttempt.current = mine.attempt_id;
        setM(d);
        if (d.status === "live" && myAttempt.current) nav(`/attempt/${myAttempt.current}`, { replace: true });
        if (d.status === "done" && myAttempt.current) nav(`/attempt/${myAttempt.current}/result`, { replace: true });
      } catch (e) {
        setErr((e as Error).message);
      }
    };
    tick();
    const t = setInterval(tick, 2500);
    return () => { stop = true; clearInterval(t); };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const startNow = async () => {
    await api(`/api/matches/${id}/start`, { method: "POST" });
  };
  const cancel = async () => {
    await api(`/api/matches/${id}/cancel`, { method: "POST" });
    nav("/");
  };

  return (
    <div className="lobby">
      <Link to="/" className="btn ghost sm" style={{ marginBottom: 12 }}><ArrowLeft size={16} />홈</Link>
      <div className="panel lobby-card">
        <div>
          <span className="chip partner">동시 풀기 대기실</span>
          <h1 style={{ margin: "10px 0 4px", fontSize: 24, letterSpacing: "-0.02em" }}>{title || "회차 불러오는 중"}</h1>
          <p className="muted" style={{ margin: 0 }}>60분 실전 모의고사 모드 · 시작을 누르면 두 사람 모두 같은 시각에 타이머가 돌아가요.</p>
        </div>
        {err && <p className="error-text">{err}</p>}
        <div className="lobby-people">
          {m?.participants.map((p) => (
            <div className="lobby-person" key={p.user_id}>
              <span className={`avatar ${p.user_id === me.userId ? "" : "partner"}`}>{p.name.slice(0, 1)}</span>
              <strong style={{ flex: 1 }}>{p.name}{p.user_id === me.userId ? " (나)" : ""}</strong>
              <span className="chip pass">준비 완료</span>
            </div>
          ))}
          {m && m.participants.length < 2 && (
            <div className="lobby-person" style={{ borderStyle: "dashed" }}>
              <span className="pulse" />
              <span className="muted" style={{ flex: 1 }}>짝이 들어오기를 기다리는 중 · 짝의 홈 화면에 초대가 떠요</span>
              <button className="room-code" onClick={() => navigator.clipboard?.writeText(location.href)}><Copy size={12} style={{ verticalAlign: -1, marginRight: 4 }} />링크</button>
            </div>
          )}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn primary lg" style={{ flex: 1 }} onClick={startNow} disabled={!m || m.status !== "waiting"}>
            <Play size={18} />{m && m.participants.length < 2 ? "혼자라도 시작" : "동시에 시작"}
          </button>
          <button className="btn lg" onClick={cancel}>취소</button>
        </div>
      </div>
    </div>
  );
}
