import { useSyncExternalStore } from "react";
import { getSession } from "../api";
import { blank, merge, normalize, stampChanges, type State } from "./merge";

/*
 * 학습 모드 진도. 브라우저(localStorage, 사람마다)에 바로 저장하고 Worker(/api/learn → D1)와 자동으로 맞춘다.
 * - 바뀌면 3초 뒤 PUT (응답이 합친 결과라 받아오기도 끝). 탭을 떠나거나 닫을 때 keepalive 로 한 번 더.
 * - 앱을 열 때, 그리고 2분 넘게 떠났다 돌아올 때 GET. 짝의 진도도 이때 함께 받는다(읽기 전용).
 * - 충돌은 기록마다 최신 변경이 이긴다(merge.ts, Worker와 같은 코드).
 */
const BASE = import.meta.env.VITE_API_BASE ?? (location.hostname.endsWith("pages.dev") ? "https://comhwal-cbt-api.nggus5.workers.dev" : "");
const keyFor = (uid: string) => `cbt.learn.v1.${uid}`;
const metaFor = (uid: string) => `cbt.learn.meta.${uid}`;

export type Partner = { userId: string; state: State };
type Meta = { rev: number; seen: number; dirty: boolean };

let uid = "";
let state: State = blank();
let partners: Partner[] = [];
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

function readMeta(): Meta {
  try { return { rev: 0, seen: 0, dirty: false, ...JSON.parse(localStorage.getItem(metaFor(uid)) || "{}") }; } catch { return { rev: 0, seen: 0, dirty: false }; }
}
function writeMeta(m: Partial<Meta>) {
  try { localStorage.setItem(metaFor(uid), JSON.stringify({ ...readMeta(), ...m })); } catch { /* noop */ }
}
function save() {
  try { localStorage.setItem(keyFor(uid), JSON.stringify({ state, partners })); } catch { /* noop */ }
}

/** 로그인한 사람이 바뀌면 그 사람의 진도를 불러온다 */
function ensureUser() {
  const id = getSession()?.userId || "";
  if (id === uid) return;
  uid = id;
  try {
    const raw = JSON.parse(localStorage.getItem(keyFor(uid)) || "null");
    state = normalize(raw?.state);
    partners = Array.isArray(raw?.partners) ? raw.partners : [];
  } catch {
    state = blank();
    partners = [];
  }
}

export const getState = () => (ensureUser(), state);
export function useLearn(): State {
  return useSyncExternalStore((f) => (subs.add(f), () => { subs.delete(f); }), getState);
}
export function usePartners(): Partner[] {
  return useSyncExternalStore((f) => (subs.add(f), () => { subs.delete(f); }), () => (ensureUser(), partners));
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function update(fn: (s: State) => void) {
  ensureUser();
  const next = structuredClone(state);
  fn(next);
  const now = Date.now();
  stampChanges(state, next, now);
  next.updatedAt = now;
  state = next;
  save();
  emit();
  writeMeta({ dirty: true });
  schedule();
}

export function addXp(s: State, n: number) {
  s.xp += n;
  const t = today();
  s.days[t] = (s.days[t] || 0) + n;
}

/** 오늘부터 거꾸로 이어진 학습일 수 (오늘 아직 안 했으면 어제부터) */
export function streak(s: State) {
  let n = 0;
  const d = new Date();
  const key = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  if (!s.days[key(d)]) d.setDate(d.getDate() - 1);
  while (s.days[key(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/** 문제 하나를 채점해 기록한다. 처음 맞히면 +10XP, 다시 맞히면 +3XP. 오답 노트도 갱신. */
export function recordAnswer(qid: string, pick: number, ok: boolean) {
  update((s) => {
    const prev = s.answers[qid];
    s.answers[qid] = { last: pick, ok, tries: (prev?.tries || 0) + 1, streak: ok ? (prev?.streak || 0) + 1 : 0, at: Date.now() };
    if (ok) addXp(s, prev?.ok ? 3 : 10);
    if (!ok) s.wrong[qid] = 0;
    else if (qid in s.wrong) {
      s.wrong[qid] += 1;
      if (s.wrong[qid] >= 2) delete s.wrong[qid];
    }
  });
}

export const starsFor = (score: number, total: number) => {
  const r = total ? score / total : 0;
  return r >= 1 ? 3 : r >= 0.8 ? 2 : r >= 0.6 ? 1 : 0;
};

/** 내 진도만 처음부터. resetAt 이전 기록은 다른 기기와 합칠 때도 버려진다. */
export function resetMine() {
  ensureUser();
  const now = Date.now();
  state = { ...blank(), updatedAt: now, resetAt: now };
  save();
  emit();
  writeMeta({ dirty: true });
  void syncNow();
}

/* ---------- 동기화 ---------- */
let inflight: Promise<void> | null = null;
let again = false;
let lastAt = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export function syncNow(opts: { keepalive?: boolean } = {}): Promise<void> {
  ensureUser();
  const s = getSession();
  if (!s) return Promise.resolve();
  if (inflight) { again = true; return inflight; }
  inflight = (async () => {
    try {
      const { rev, seen, dirty } = readMeta();
      const sent = state;
      const headers: Record<string, string> = { Authorization: `Bearer ${s.token}` };
      let res: Response;
      if (dirty) {
        const body = JSON.stringify({ state: sent });
        res = await fetch(`${BASE}/api/learn`, { method: "PUT", headers: { ...headers, "Content-Type": "application/json" }, body, keepalive: !!opts.keepalive && body.length < 60_000 });
        if (res.ok) {
          const d = (await res.json()) as { state: State; rev: number };
          const changed = state !== sent;
          state = merge(state, d.state);
          writeMeta({ rev: d.rev, dirty: changed });
          save();
          emit();
          if (changed) schedule();
          if (!opts.keepalive) await pull(true);
        }
      } else {
        res = await fetch(`${BASE}/api/learn?rev=${rev}&seen=${seen}`, { headers, cache: "no-store" });
        if (res.ok) applyPull((await res.json()) as PullBody);
      }
      lastAt = Date.now();
    } catch {
      if (readMeta().dirty) schedule(10_000);
    } finally {
      inflight = null;
      if (again) { again = false; void syncNow(); }
    }
  })();
  return inflight;
}

type PullBody = { state: State; rev: number; seen: number; partners: Partner[] };
function applyPull(d: PullBody) {
  if (!readMeta().dirty) state = merge(state, d.state);
  partners = d.partners || [];
  writeMeta({ rev: d.rev, seen: d.seen });
  save();
  emit();
}
async function pull(force = false) {
  const s = getSession();
  if (!s) return;
  const { rev, seen } = readMeta();
  const res = await fetch(`${BASE}/api/learn${force ? "" : `?rev=${rev}&seen=${seen}`}`, { headers: { Authorization: `Bearer ${s.token}` }, cache: "no-store" });
  if (res.ok) applyPull((await res.json()) as PullBody);
}

function schedule(ms = 3000) {
  clearTimeout(timer);
  timer = setTimeout(() => { timer = undefined; if (readMeta().dirty) void syncNow(); }, ms);
}

let started = false;
export function startLearnSync() {
  if (started) return;
  started = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") { if (readMeta().dirty) void syncNow({ keepalive: true }); }
    else if (Date.now() - lastAt > 120_000) void syncNow();
  });
  window.addEventListener("pagehide", () => { if (readMeta().dirty) void syncNow({ keepalive: true }); });
  void syncNow();
}
