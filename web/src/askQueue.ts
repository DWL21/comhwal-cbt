import { useSyncExternalStore } from "react";
import { getCodexModel } from "./codexModel";
import { api } from "./api";

/*
 * 꼬리 질문 큐 (oracle OCP 앱과 같은 방식). 앱 전체에서 한 번에 하나씩 차례로 묻는다(앞 답이 기록돼야 다음 질문의 맥락에 들어가므로).
 * 모듈에 두어 다른 문제·슬라이드로 넘어가도 대기 중인 질문이 사라지지 않는다.
 * - 대기 중 취소: 큐에서 뺀다(요청 없음).
 * - 생각하는 중 취소: 요청을 끊는다 → Worker가 프록시 요청을 끊고, 프록시는 codex 를 멈춘다. 기록도 남지 않는다.
 */
export type QA = { id: number; qid: string; user_id: string; name?: string; title: string; question: string; answer: string; ms: number; created_at: number };
export type Job = {
  id: number;
  qid: string;
  title: string;
  question: string;
  choice: number | null;
  context?: string;
  key?: string; // 생각하는 중 취소를 Worker에 알릴 때 쓰는 질문 키
  status: "waiting" | "running" | "error";
  error?: string;
  startedAt?: number;
};

let jobs: Job[] = [];
let done: QA[] = []; // 이번 실행에서 받은 답 (펼친 화면이 서버 기록과 합쳐 보여 준다)
let seq = 0;
let ctrl: AbortController | null = null;
let snap = { jobs, done };
const subs = new Set<() => void>();
const emit = () => { snap = { jobs, done }; subs.forEach((f) => f()); };

export function useAskQueue() {
  return useSyncExternalStore((f) => (subs.add(f), () => { subs.delete(f); }), () => snap);
}

export function enqueue(j: Omit<Job, "id" | "status">) {
  jobs = [...jobs, { ...j, id: ++seq, status: "waiting" }];
  emit();
  pump();
}

export function cancel(id: number) {
  const job = jobs.find((j) => j.id === id);
  if (!job) return;
  if (job.status === "running") {
    ctrl?.abort(); // run() 이 정리한다
    // 연결 끊김이 Worker까지 안 갈 때를 대비해 취소 표시도 남긴다(답이 와도 기록 안 함)
    if (job.key) void api("/api/ask/cancel", { method: "POST", json: { key: job.key }, keepalive: true }).catch(() => {});
  }
  else { jobs = jobs.filter((j) => j.id !== id); emit(); }
}

export function retry(id: number) {
  jobs = jobs.map((j) => (j.id === id ? { ...j, status: "waiting", error: undefined } : j));
  emit();
  pump();
}

function pump() {
  if (jobs.some((j) => j.status === "running")) return;
  const next = jobs.find((j) => j.status === "waiting");
  if (next) void run(next);
}

const patch = (id: number, p: Partial<Job>) => { jobs = jobs.map((j) => (j.id === id ? { ...j, ...p } : j)); emit(); };

async function run(job: Job) {
  const c = (ctrl = new AbortController());
  const key = crypto.randomUUID();
  patch(job.id, { status: "running", startedAt: performance.now(), key });
  try {
    const { item } = await api<{ item: QA }>("/api/ask", {
      method: "POST",
      json: { qid: job.qid, title: job.title, question: job.question, choice: job.choice, context: job.context, key, codexModel: getCodexModel() },
      signal: c.signal,
    });
    done = [...done, item];
    jobs = jobs.filter((j) => j.id !== job.id);
    emit();
  } catch (e) {
    if (c.signal.aborted) { jobs = jobs.filter((j) => j.id !== job.id); emit(); }
    else patch(job.id, { status: "error", error: (e as Error).message || "답을 받지 못했어요." });
  } finally {
    ctrl = null;
    pump();
  }
}
