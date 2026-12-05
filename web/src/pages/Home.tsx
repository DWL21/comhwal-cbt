import { GraduationCap, MessageCircleQuestion, Zap, BookOpen, Bookmark, Copy, Dices, LogOut, Moon, Shuffle, Sun, Swords, Table2, Target, Users, XCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, getSession, setSession, SUBJECTS, timeAgo } from "../api";
import type { FeedAttempt, MatchRow, Me, Question, SetMeta } from "../types";
import { customTitle } from "./Exam";

const MAIN_ROOM = "HJ2026";
type StatRow = { user_id: string; subject: number; topic: string; n: number; ok: number };
type Start = { setId: string; title: string; count: number } | null;

function useTheme() {
  const [t, setT] = useState<string>(() => {
    try { return localStorage.getItem("cbt.theme") || ""; } catch { return ""; }
  });
  useEffect(() => {
    if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
    try { localStorage.setItem("cbt.theme", t); } catch { /* noop */ }
  }, [t]);
  const dark = t ? t === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  return { dark, toggle: () => setT(dark ? "light" : "dark") };
}

export default function Home() {
  const nav = useNavigate();
  const s = getSession()!;
  const theme = useTheme();
  const [me, setMe] = useState<Me | null>(null);
  const [sets, setSets] = useState<SetMeta[]>([]);
  const [feed, setFeed] = useState<FeedAttempt[]>([]);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [stats, setStats] = useState<{ rows: StatRow[]; totals: { user_id: string; solved: number }[]; bankSize: number } | null>(null);
  const [start, setStart] = useState<Start>(null);
  const [mode, setMode] = useState<"exam" | "practice">("exam");
  const [together, setTogether] = useState(false);
  const [showAllMock, setShowAllMock] = useState(false);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [randSubj, setRandSubj] = useState(0);
  const dlg = useRef<HTMLDialogElement>(null);

  const refresh = async () => {
    try {
      const [m, f] = await Promise.all([api<Me>("/api/me"), api<{ attempts: FeedAttempt[]; matches: MatchRow[] }>("/api/room/feed")]);
      setMe(m);
      setFeed(f.attempts);
      setMatches(f.matches);
    } catch (e) {
      if ((e as { status?: number }).status === 401) nav("/enter");
    }
  };
  useEffect(() => {
    refresh();
    api<{ sets: SetMeta[] }>("/api/sets").then((r) => setSets(r.sets)).catch(() => setToast("회차 목록을 불러오지 못했어요"));
    api<typeof stats>("/api/room/stats").then(setStats).catch(() => {});
    const t = setInterval(refresh, 8000);
    return () => clearInterval(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(""), 2400); return () => clearTimeout(t); } }, [toast]);

  const partner = me?.members.find((m) => m.id !== s.userId);
  const online = (ts: number | null) => !!ts && Date.now() - ts < 60_000;
  const setTitle = (id: string) => (id.startsWith("custom:") ? customTitle(id) : sets.find((x) => x.id === id)?.title ?? id);

  // 회차별 최고 점수
  const best = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of feed) {
      if (!a.score || a.set_id.startsWith("custom:")) continue;
      const k = `${a.user_id}|${a.set_id}`;
      m.set(k, Math.max(m.get(k) ?? 0, a.score.average));
    }
    return m;
  }, [feed]);
  const inProgress = feed.find((a) => a.user_id === s.userId && !a.submitted_at);

  const summary = (uid: string) => {
    const mine = feed.filter((a) => a.user_id === uid && a.score && a.mode === "exam");
    const avg = mine.length ? Math.round(mine.reduce((x, a) => x + a.score!.average, 0) / mine.length) : null;
    return { exams: mine.length, avg, pass: mine.filter((a) => a.score!.pass).length, solved: stats?.totals.find((t) => t.user_id === uid)?.solved ?? 0 };
  };

  const topicRows = useMemo(() => {
    if (!stats) return [];
    const m = new Map<string, { subject: number; topic: string; me?: number; mn?: number; p?: number; pn?: number }>();
    for (const r of stats.rows) {
      if (!r.topic) continue;
      const k = `${r.subject}|${r.topic}`;
      const e = m.get(k) ?? { subject: r.subject, topic: r.topic };
      if (r.user_id === s.userId) { e.me = r.ok / r.n; e.mn = r.n; } else { e.p = r.ok / r.n; e.pn = r.n; }
      m.set(k, e);
    }
    return [...m.values()].filter((e) => e.mn).sort((a, b) => (a.me ?? 1) - (b.me ?? 1)).slice(0, 12);
  }, [stats, s.userId]);

  const openStart = (setId: string, title: string, count: number, opts?: { together?: boolean }) => {
    setStart({ setId, title, count });
    setTogether(!!opts?.together);
    setMode("exam");
    dlg.current?.showModal();
  };

  const begin = async () => {
    if (!start) return;
    setBusy(true);
    try {
      if (together) {
        const m = await api<{ id: string }>("/api/matches", { method: "POST", json: { setId: start.setId } });
        nav(`/match/${m.id}`);
      } else {
        const a = await api<{ id: string }>("/api/attempts", { method: "POST", json: { setId: start.setId, mode } });
        nav(`/attempt/${a.id}`);
      }
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const custom = async (kind: string, extra: Record<string, unknown> = {}, m: "exam" | "practice" = "practice") => {
    setBusy(true);
    try {
      const r = await api<{ questions: Question[] }>("/api/custom", { method: "POST", json: { kind, ...extra } });
      const a = await api<{ id: string }>("/api/attempts", { method: "POST", json: { setId: `custom:${kind}`, mode: m, questionIds: r.questions.map((q) => q.id) } });
      nav(`/attempt/${a.id}`);
    } catch (e) {
      setToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const copyCode = async () => {
    const link = `${location.origin}/enter?code=${s.roomCode}`;
    try { await navigator.clipboard.writeText(link); setToast("초대 링크를 복사했어요"); } catch { setToast(`방 코드: ${s.roomCode}`); }
  };
  const leave = () => {
    if (!confirm("이 기기에서 나갈까요? 같은 방 코드와 닉네임으로 다시 들어오면 기록이 이어져요.")) return;
    setSession(null);
    nav("/enter");
  };

  const past = sets.filter((x) => x.kind === "past");
  const mocks = sets.filter((x) => x.kind === "mock");
  const topics = sets.filter((x) => x.kind === "topic");
  const my = summary(s.userId);
  const pt = partner ? summary(partner.id) : null;

  const SetRows = ({ list }: { list: SetMeta[] }) => (
    <table className="set-table">
      <thead>
        <tr><th>회차</th><th>내 최고</th><th className="col-hide-sm">{partner?.name ?? "짝"} 최고</th><th style={{ textAlign: "right" }}>응시</th></tr>
      </thead>
      <tbody>
        {list.map((x) => {
          const b = best.get(`${s.userId}|${x.id}`);
          const pb = partner ? best.get(`${partner.id}|${x.id}`) : undefined;
          return (
            <tr key={x.id}>
              <td><div className="set-title">{x.title}</div><div className="set-sub">{x.subtitle ?? `${x.count}문항`}</div></td>
              <td><div className="score-cell">{b != null ? <><span className={`chip ${b >= 60 ? "pass" : "fail"}`}>{b}점</span></> : <span className="muted">—</span>}</div></td>
              <td className="col-hide-sm"><div className="score-cell">{pb != null ? <span className="chip partner">{pb}점</span> : <span className="muted">—</span>}</div></td>
              <td>
                <div className="row-actions">
                  <button className="btn sm" onClick={() => openStart(x.id, x.title, x.count)}>풀기</button>
                  {partner && <button className="btn sm ghost icon-btn" title={`${partner.name}와 동시에 풀기`} aria-label="같이 풀기" onClick={() => openStart(x.id, x.title, x.count, { together: true })}><Swords size={16} /></button>}
                </div>
              </td>
            </tr>
          );
        })}
        {!list.length && Array.from({ length: 4 }, (_, i) => <tr key={i}><td colSpan={4}><div className="skeleton" style={{ height: 22 }} /></td></tr>)}
      </tbody>
    </table>
  );

  return (
    <>
      <header className="topbar">
        <div className="topbar-in">
          <Link to="/" className="brand"><span className="brand-mark"><BookOpen size={15} /></span>컴활 1급 CBT</Link>
          <span className="muted room-name" style={{ fontSize: 14 }}>{me?.room.name}</span>
          <div className="spacer" />
          <div className="members">
            {me?.members.map((m) => (
              <span className="member" key={m.id} title={online(m.last_seen) ? "접속 중" : m.last_seen ? `${timeAgo(m.last_seen)} 접속` : ""}>
                <span className={`dot ${online(m.last_seen) ? "on" : ""}`} />
                <span className="member-name">{m.name}{m.id === s.userId ? " (나)" : ""}</span>
              </span>
            ))}
          </div>
          {s.roomCode !== MAIN_ROOM && <button className="room-code" onClick={copyCode} title="초대 링크 복사"><Copy size={12} style={{ verticalAlign: -1, marginRight: 4 }} />{s.roomCode}</button>}
          <Link className="btn ghost sm icon-btn" to="/qa" aria-label="꼬리 질문 기록" title="꼬리 질문 기록"><MessageCircleQuestion size={16} /></Link>
          <button className="btn ghost sm icon-btn" onClick={theme.toggle} aria-label="테마 전환">{theme.dark ? <Sun size={16} /> : <Moon size={16} />}</button>
          <button className="btn ghost sm icon-btn" onClick={leave} aria-label="나가기"><LogOut size={16} /></button>
        </div>
      </header>

      <main className="page">
        <section className="hero">
          <div>
            <h1>{s.name}님, 오늘 한 회차 더 풀어요</h1>
            <p>{partner ? `${partner.name}님과 같은 회차를 풀면 결과 화면에서 문항별로 답을 비교할 수 있어요.` : s.roomCode === MAIN_ROOM ? "짝이 첫 화면에서 이름을 고르고 들어오면 여기서 같이 보여요." : `짝에게 방 코드 ${s.roomCode}를 알려 주면 같이 공부할 수 있어요.`}</p>
            <div className="versus">
              <div className="versus-item"><span className="label">내 실전 평균</span><span className="val">{my.avg ?? "—"}{my.avg != null && <small style={{ fontSize: 13 }}>점</small>}</span></div>
              <div className="versus-item"><span className="label">푼 문제</span><span className="val">{my.solved}<small className="muted" style={{ fontSize: 13 }}> / {stats?.bankSize ?? "—"}</small></span></div>
              <div className="versus-item"><span className="label">합격 회차</span><span className="val">{my.pass}<small className="muted" style={{ fontSize: 13 }}> / {my.exams}</small></span></div>
              {pt && <div className="versus-item"><span className="label" style={{ color: "var(--partner)" }}>{partner!.name} 평균</span><span className="val">{pt.avg ?? "—"}</span></div>}
            </div>
          </div>
          <div className="hero-actions">
            {inProgress ? (
              <Link className="btn primary lg" to={`/attempt/${inProgress.id}`}>이어서 풀기 · {setTitle(inProgress.set_id)}</Link>
            ) : (
              <button className="btn primary lg" onClick={() => custom("mock", {}, "exam")} disabled={busy}><Dices size={18} />실전 모의고사 60문항</button>
            )}
            <button className="btn lg" onClick={() => custom("random", { count: 20, source: "all" })} disabled={busy}><Zap size={18} />공부하기 20문제</button>
            <Link className="btn lg learn-btn" to="/learn"><GraduationCap size={18} />학습 모드 · 강의 + 단원별 기출</Link>
            <Link className="btn lg learn-btn" to="/drill"><Target size={18} />N제 드릴 · 약점 집중 + 복습</Link>
            <Link className="btn lg learn-btn" to="/practical"><Table2 size={18} />실기 실습 · Excel + Access</Link>
          </div>
        </section>

        {matches.map((m) => (
          <div className="live-banner" key={m.id}>
            <span className="pulse" />
            <div style={{ flex: 1 }}>
              <strong>{m.host_id === s.userId ? "내가 연" : `${m.host_name}님이 연`} 동시 풀기</strong> · {setTitle(m.set_id)}
              <span className="muted" style={{ marginLeft: 8, fontSize: 13 }}>{m.status === "live" ? "진행 중" : "대기 중"}</span>
            </div>
            <Link className="btn sm primary" to={`/match/${m.id}`}>{m.status === "live" ? "들어가기" : "대기실로"}</Link>
          </div>
        ))}

        <section className="section">
          <div className="section-head"><h2>기출문제</h2><span className="muted">2024–2025 상시 · 실제 시험지 그대로</span></div>
          <SetRows list={past} />
        </section>

        <section className="section">
          <div className="section-head"><h2>예상 모의고사</h2><span className="muted">기출 출제 방식을 분석해 만든 새 문제 · 과목별 20문항</span></div>
          <SetRows list={showAllMock ? mocks : mocks.slice(0, 6)} />
          {mocks.length > 6 && <button className="btn ghost sm" style={{ marginTop: 8 }} onClick={() => setShowAllMock((v) => !v)}>{showAllMock ? "접기" : `${mocks.length - 6}회차 더 보기`}</button>}
        </section>

        <section className="section">
          <div className="section-head"><h2>집중 연습</h2><span className="muted">바로 정답과 해설을 보며 풀어요</span></div>
          <div className="grid-3">
            <button className="tile" onClick={() => custom("wrong", { count: 40 })} disabled={busy}><strong><XCircle size={17} color="var(--wrong)" />오답 다시 풀기</strong><span>마지막에 틀린 문제만 최대 40개</span></button>
            <button className="tile" onClick={() => custom("bookmark", { count: 60 })} disabled={busy}><strong><Bookmark size={17} color="var(--accent)" />북마크 문제</strong><span>결과 화면에서 저장한 문제</span></button>
            <div className="tile" style={{ cursor: "default" }}>
              <strong><Shuffle size={17} />랜덤 20문제</strong>
              <div className="seg" role="group" aria-label="과목 선택" style={{ marginTop: 4, flexWrap: "wrap" }}>
                {[0, 1, 2, 3].map((n) => <button key={n} aria-pressed={randSubj === n} onClick={() => setRandSubj(n)}>{n ? `${n}과목` : "전체"}</button>)}
              </div>
              <button className="btn sm" style={{ marginTop: 8, justifySelf: "start" }} onClick={() => custom("random", { count: 20, subject: randSubj || undefined })} disabled={busy}>시작</button>
            </div>
          </div>
          <div className="section-head" style={{ marginTop: 24 }}><h2 style={{ fontSize: 15.5 }}>유형별 문제집</h2></div>
          <div className="grid-3 tiles-2sm">
            {topics.map((x) => (
              <button className="tile" key={x.id} onClick={() => openStart(x.id, x.title, x.count)}>
                <strong><Target size={16} />{x.title}</strong><span>{x.subtitle ?? ""} · {x.count}문항</span>
              </button>
            ))}
          </div>
        </section>

        <div className="grid-2 section">
          <section>
            <div className="section-head"><h2>약한 주제</h2><span className="muted">내 정답률 낮은 순</span></div>
            <div className="panel">
              {topicRows.length ? (
                <table className="topic-table">
                  <thead><tr><th>주제</th><th>나</th>{partner && <th>{partner.name}</th>}<th /></tr></thead>
                  <tbody>
                    {topicRows.map((r) => (
                      <tr key={r.subject + r.topic}>
                        <td><div style={{ fontWeight: 600, fontSize: 13.5 }}>{r.topic}</div><div className="muted" style={{ fontSize: 12 }}>{SUBJECTS[r.subject]} · {r.mn}문항</div></td>
                        <td className="rate-cell"><div className="rate"><div className={`bar ${(r.me ?? 0) < 0.6 ? "weak" : ""}`}><i style={{ width: `${(r.me ?? 0) * 100}%` }} /></div><span>{Math.round((r.me ?? 0) * 100)}%</span></div></td>
                        {partner && <td className="rate-cell">{r.p != null ? <div className="rate"><div className="bar partner"><i style={{ width: `${r.p * 100}%` }} /></div><span>{Math.round(r.p * 100)}%</span></div> : <span className="muted">—</span>}</td>}
                        <td><button className="btn sm ghost" onClick={() => custom("topic", { topic: r.topic, subject: r.subject, count: 20 })}>연습</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <div className="empty"><strong>아직 데이터가 없어요</strong>한 회차를 풀면 주제별 정답률이 쌓여요.</div>}
            </div>
          </section>
          <section>
            <div className="section-head"><h2>최근 기록</h2><span className="muted"><Users size={13} style={{ verticalAlign: -2 }} /> 방 전체</span></div>
            <div className="panel">
              {feed.length ? (
                <ul className="feed">
                  {feed.slice(0, 10).map((a) => (
                    <li key={a.id}>
                      <span className={`avatar ${a.user_id === s.userId ? "" : "partner"}`}>{a.user_name.slice(0, 1)}</span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{setTitle(a.set_id)}</div>
                        <div className="muted" style={{ fontSize: 12.5 }}>{a.user_name} · {a.mode === "exam" ? "실전 모의고사" : "공부하기"} · {timeAgo(a.started_at)}{a.match_id ? " · 동시 풀기" : ""}</div>
                      </div>
                      {a.score ? (
                        <Link className={`chip ${a.score.pass ? "pass" : "fail"}`} to={`/attempt/${a.id}/result`}>{a.score.average}점</Link>
                      ) : a.user_id === s.userId ? (
                        <Link className="chip accent" to={`/attempt/${a.id}`}>{a.answered}/{a.total} 이어 풀기</Link>
                      ) : <span className="chip">{a.answered}/{a.total} 푸는 중</span>}
                    </li>
                  ))}
                </ul>
              ) : <div className="empty"><strong>첫 회차를 시작해 보세요</strong>기출 1회차부터 실전처럼 60분 동안 풀어 보는 걸 추천해요.</div>}
            </div>
          </section>
        </div>
      </main>

      <dialog className="sheet" ref={dlg} onClick={(e) => e.target === dlg.current && dlg.current?.close()}>
        <div className="sheet-body">
          <div>
            <h3>{start?.title}</h3>
            <p className="muted" style={{ margin: "4px 0 0", fontSize: 14 }}>{start?.count}문항{start?.count === 60 ? " · 60분" : ""}</p>
          </div>
          {partner && (
            <div className="seg" role="group" aria-label="혼자 또는 같이">
              <button aria-pressed={!together} onClick={() => setTogether(false)}>혼자 풀기</button>
              <button aria-pressed={together} onClick={() => setTogether(true)}>{partner.name}와 동시에</button>
            </div>
          )}
          {together ? (
            <p style={{ margin: 0, color: "var(--ink-2)", fontSize: 14.5 }}>대기실을 열어요. {partner?.name}님이 들어오면 시작 버튼으로 같은 시각에 타이머가 돌아가고, 서로의 진행률이 상단에 보여요. 동시 풀기는 실전 모의고사 모드로 진행돼요.</p>
          ) : (
            <div className="stack" style={{ gap: 8 }}>
              <label className="mode-opt"><input type="radio" name="mode" checked={mode === "exam"} onChange={() => setMode("exam")} /><div><strong>실전 모의고사 모드</strong><span>60분 타이머, 제출 후 한꺼번에 채점. 실제 CBT와 같아요.</span></div></label>
              <label className="mode-opt"><input type="radio" name="mode" checked={mode === "practice"} onChange={() => setMode("practice")} /><div><strong>공부하기 모드</strong><span>한 문제 풀면 바로 정답, 해설, 보기별 설명을 보여줘요.</span></div></label>
            </div>
          )}
        </div>
        <div className="sheet-foot">
          <button className="btn" onClick={() => dlg.current?.close()}>취소</button>
          <button className="btn primary" onClick={begin} disabled={busy}>{together ? "대기실 열기" : "시작하기"}</button>
        </div>
      </dialog>
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
