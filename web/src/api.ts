import type { SetPayload, Question } from "./types";

// 커스텀 도메인에서는 같은 출처의 /api 라우트(Worker), pages.dev 미리보기에서는 workers.dev로 호출
const BASE = import.meta.env.VITE_API_BASE ?? (location.hostname.endsWith("pages.dev") ? "https://comhwal-cbt-api.nggus5.workers.dev" : "");
const KEY = "cbt.session.v1";

export type Session = { token: string; roomCode: string; userId: string; name: string };

export function getSession(): Session | null {
  try {
    const s = localStorage.getItem(KEY);
    return s ? (JSON.parse(s) as Session) : null;
  } catch {
    return null;
  }
}
export function setSession(s: Session | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    /* 저장 불가(사파리 개인정보 보호 모드 등) */
  }
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const s = getSession();
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (s) headers.Authorization = `Bearer ${s.token}`;
  let body = init.body;
  if (init.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.json);
  }
  let res: Response;
  try {
    res = await fetch(BASE + path, { ...init, headers, body });
  } catch {
    throw new ApiError(0, "네트워크에 연결할 수 없어요. 연결을 확인해 주세요.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) setSession(null);
    throw new ApiError(res.status, (data as { error?: string }).error || "요청을 처리하지 못했어요");
  }
  return data as T;
}

export const imgUrl = (name: string) => `${BASE}/img/${name}`;

const setCache = new Map<string, Promise<SetPayload>>();
export function loadSet(id: string) {
  if (!setCache.has(id)) {
    const p = api<SetPayload>(`/api/sets/${id}`, { cache: "no-cache" });
    p.catch(() => setCache.delete(id));
    setCache.set(id, p);
  }
  return setCache.get(id)!;
}

export async function loadQuestionsByIds(ids: string[]): Promise<Question[]> {
  const out: Question[] = [];
  for (let i = 0; i < ids.length; i += 60) {
    const r = await api<{ questions: Question[] }>(`/api/questions?ids=${ids.slice(i, i + 60).join(",")}`, { cache: "no-cache" });
    out.push(...r.questions);
  }
  return out;
}

export const SUBJECTS: Record<number, string> = { 1: "컴퓨터 일반", 2: "스프레드시트 일반", 3: "데이터베이스 일반" };
export const CIRCLED = ["①", "②", "③", "④"];

export function fmtClock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
export function timeAgo(ts: number) {
  const d = (Date.now() - ts) / 1000;
  if (d < 60) return "방금";
  if (d < 3600) return `${Math.floor(d / 60)}분 전`;
  if (d < 86400) return `${Math.floor(d / 3600)}시간 전`;
  return `${Math.floor(d / 86400)}일 전`;
}
