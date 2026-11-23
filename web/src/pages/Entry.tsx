import { BookOpen } from "lucide-react";
import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, setSession, type Session } from "../api";

const SAMPLE = [
  [1, 3, null], [2, 2, 2], [3, 4, 1], [4, 1, 1], [5, 2, 3], [6, 4, 4],
] as const;

export default function Entry() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [tab, setTab] = useState<"join" | "create">(sp.get("code") ? "join" : "create");
  const [name, setName] = useState("");
  const [code, setCode] = useState(sp.get("code") ?? "");
  const [roomName, setRoomName] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!name.trim()) return setErr("닉네임을 입력해 주세요");
    if (tab === "join" && code.trim().length !== 6) return setErr("방 코드는 6자리예요");
    setBusy(true);
    try {
      const r = tab === "create"
        ? await api<{ roomCode: string; userId: string; token: string; name: string }>("/api/rooms", { method: "POST", json: { name, roomName } })
        : await api<{ roomCode: string; userId: string; token: string; name: string }>(`/api/rooms/${code.trim().toUpperCase()}/join`, { method: "POST", json: { name } });
      const s: Session = { token: r.token, roomCode: r.roomCode, userId: r.userId, name: r.name };
      setSession(s);
      nav("/", { replace: true });
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="entry">
      <aside className="entry-side">
        <div className="entry-brand"><span className="brand-mark"><BookOpen size={15} /></span>컴활 1급 CBT</div>
        <div>
          <h1>둘이 같이 푸는<br />컴활 1급 필기</h1>
          <p>2024–2025 상시 기출 10회와 출제 방식을 그대로 따른 예상 문제를 실제 CBT 화면에서 풀고, 짝과 문항별로 답을 비교해요.</p>
          <div className="entry-sheet" aria-hidden="true">
            {SAMPLE.map(([n, mine, p]) => (
              <div className="row" key={n}>
                <span className="no">{n}</span>
                {[1, 2, 3, 4].map((b) => <span key={b} className={`b ${mine === b ? "on" : ""} ${p === b && mine !== b ? "p" : ""}`}>{b}</span>)}
              </div>
            ))}
          </div>
        </div>
        <p className="entry-legend" style={{ fontSize: 13, color: "#7d879d" }}>파랑은 내 답, 주황 테두리는 짝의 답</p>
      </aside>
      <main className="entry-main">
        <form className="entry-card" onSubmit={submit}>
          <div>
            <h2>{tab === "create" ? "스터디 방 만들기" : "짝의 방에 들어가기"}</h2>
            <p className="muted" style={{ margin: "6px 0 0" }}>로그인 없이 닉네임과 방 코드로 기록이 이어져요.</p>
          </div>
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "create"} onClick={() => setTab("create")}>방 만들기</button>
            <button type="button" role="tab" aria-selected={tab === "join"} onClick={() => setTab("join")}>코드로 입장</button>
          </div>
          <div className="stack">
            <div className="field">
              <label htmlFor="name">닉네임</label>
              <input id="name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={12} placeholder="예: 레오" autoComplete="nickname" />
            </div>
            {tab === "join" ? (
              <div className="field">
                <label htmlFor="code">방 코드</label>
                <input id="code" className="input code-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} maxLength={6} placeholder="ABC123" autoComplete="off" />
              </div>
            ) : (
              <div className="field">
                <label htmlFor="room">방 이름 <span className="muted" style={{ fontWeight: 400 }}>(선택)</span></label>
                <input id="room" className="input" value={roomName} onChange={(e) => setRoomName(e.target.value)} maxLength={24} placeholder="예: 이번 주 컴활 합격" />
              </div>
            )}
            {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
            <button className="btn primary lg" type="submit" disabled={busy}>{busy ? "잠시만요…" : tab === "create" ? "방 만들고 시작" : "입장하기"}</button>
            {tab === "join" && <p className="muted" style={{ margin: 0, fontSize: 13 }}>이전에 쓰던 닉네임으로 들어오면 그 기록을 그대로 이어서 볼 수 있어요.</p>}
          </div>
        </form>
      </main>
    </div>
  );
}
