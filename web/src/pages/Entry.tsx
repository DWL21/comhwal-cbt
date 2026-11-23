import { ArrowLeft, BookOpen, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, setSession, type Session } from "../api";

type Login = { roomCode: string; userId: string; token: string; name: string };
const MEMBERS = ["현", "주연"];

const SAMPLE = [
  [1, 3, null], [2, 2, 2], [3, 4, 1], [4, 1, 1], [5, 2, 3], [6, 4, 4],
] as const;

export default function Entry() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const [view, setView] = useState<"main" | "other">(sp.get("code") ? "other" : "main");

  const done = (r: Login) => {
    const s: Session = { token: r.token, roomCode: r.roomCode, userId: r.userId, name: r.name };
    setSession(s);
    nav("/", { replace: true });
  };

  return (
    <div className="entry">
      <aside className="entry-side">
        <div className="entry-brand"><span className="brand-mark"><BookOpen size={15} /></span>컴활 1급 CBT</div>
        <div>
          <h1>둘이 같이 푸는<br />컴활 1급 필기</h1>
          <div className="entry-sheet" aria-hidden="true">
            {SAMPLE.map(([n, mine, p]) => (
              <div className="row" key={n}>
                <span className="no">{n}</span>
                {[1, 2, 3, 4].map((b) => <span key={b} className={`b ${mine === b ? "on" : ""} ${p === b && mine !== b ? "p" : ""}`}>{b}</span>)}
              </div>
            ))}
          </div>
        </div>
        <span />
      </aside>
      <main className="entry-main">
        {view === "main" ? <MemberLogin onDone={done} onOther={() => setView("other")} /> : <OtherRoom onDone={done} onBack={() => setView("main")} initialCode={sp.get("code") ?? ""} />}
      </main>
    </div>
  );
}

function MemberLogin({ onDone, onOther }: { onDone: (r: Login) => void; onOther: () => void }) {
  const [name, setName] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const pinRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (name) pinRef.current?.focus(); }, [name]);

  const submit = async (p = pin) => {
    if (!name || p.length !== 4 || busy) return;
    setBusy(true);
    setErr("");
    try {
      onDone(await api<Login>("/api/login", { method: "POST", json: { name, pin: p } }));
    } catch (e) {
      setErr((e as Error).message);
      setPin("");
      pinRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="entry-card" onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <div>
        <h2>누구세요?</h2>
        <p className="muted" style={{ margin: "6px 0 0" }}>한 번 들어오면 이 기기에서는 계속 로그인돼 있어요.</p>
      </div>
      <div className="who" role="radiogroup" aria-label="닉네임">
        {MEMBERS.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={name === m} className={`who-btn ${name === m ? "on" : ""}`} onClick={() => { setName(m); setErr(""); setPin(""); }}>
            <span className="who-avatar">{m.slice(0, 1)}</span>
            <span className="who-name">{m}</span>
          </button>
        ))}
      </div>
      {name && (
        <div className="field">
          <label htmlFor="pin">{name}님 확인 번호</label>
          <input
            id="pin" ref={pinRef} className="input pin-input" inputMode="numeric" autoComplete="one-time-code" maxLength={4}
            value={pin} placeholder="••••"
            onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 4); setPin(v); if (v.length === 4) submit(v); }}
          />
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>힌트: 휴대폰 번호 뒷 4자리</p>
        </div>
      )}
      {err && <p className="error-text" role="alert" style={{ margin: 0 }}>{err}</p>}
      <button className="btn primary lg" type="submit" disabled={!name || pin.length !== 4 || busy}>{busy ? "확인 중…" : "들어가기"}</button>
      <button type="button" className="text-link" onClick={onOther}>다른 스터디 방 만들기 · 코드로 입장 <ChevronRight size={15} /></button>
    </form>
  );
}

function OtherRoom({ onDone, onBack, initialCode }: { onDone: (r: Login) => void; onBack: () => void; initialCode: string }) {
  const [tab, setTab] = useState<"join" | "create">(initialCode ? "join" : "create");
  const [name, setName] = useState("");
  const [code, setCode] = useState(initialCode);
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
      onDone(tab === "create"
        ? await api<Login>("/api/rooms", { method: "POST", json: { name, roomName } })
        : await api<Login>(`/api/rooms/${code.trim().toUpperCase()}/join`, { method: "POST", json: { name } }));
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="entry-card" onSubmit={submit}>
      <button type="button" className="text-link" style={{ justifySelf: "start" }} onClick={onBack}><ArrowLeft size={15} /> 처음으로</button>
      <div>
        <h2>{tab === "create" ? "다른 스터디 방 만들기" : "코드로 입장하기"}</h2>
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
      </div>
    </form>
  );
}
