/*
 * 학습 모드 진도를 여러 기기 사이에서 합친다. Worker(서버)와 브라우저가 같은 코드를 쓴다. (oracle OCP 앱과 같은 방식)
 *
 * 충돌은 "최신 변경이 이긴다". 단위는 기록 하나(강의 하나, 스테이지 하나, 문제 하나, 하루 XP …).
 * 기록마다 마지막으로 바뀐 시각(stamps)을 두고, 더 늦게 바뀐 쪽 값을 쓴다.
 * 지워진 기록(오답 노트 졸업 등)은 값 없이 시각만 남겨 지운 것도 최신이면 이긴다.
 * "처음부터 다시"는 resetAt 이전의 모든 기록을 버린다.
 */
export type AnswerRec = { last: number; ok: boolean; tries: number; streak: number; at: number };
export type StageRec = { best: number; total: number; stars: number };
export type LessonRec = { slide: number; done: boolean; checks: Record<number, boolean> };
/** N제 드릴 주제별 통계: 푼 수, 맞힌 수, 숙련도(지수 이동 평균 0~1), 마지막으로 푼 시각. "_count" 는 전체 푼 수 */
export type DrillTopic = { n: number; ok: number; m: number; at: number };
/** N제 드릴 오답·복습 카드(Anki SM-2, drill/srs.ts). key = 문제 id */
export type DrillCard = { topic: string; at: number; ease: number; ivl: number; learn: number; due: number; reps: number; lapses: number };
export type State = {
  v: 1;
  lessons: Record<string, LessonRec>;
  stages: Record<string, StageRec>; // key: `${unit}-${index}`
  answers: Record<string, AnswerRec>;
  wrong: Record<string, number>; // 오답 노트: qid → 연속 정답 수(2가 되면 졸업)
  xp: number; // = days 합계
  days: Record<string, number>; // YYYY-MM-DD → 그날 얻은 XP
  drill: Record<string, DrillTopic>; // N제 드릴: 주제("과목|주제") → 숙련도
  drillq: Record<string, DrillCard>; // N제 드릴 복습 카드: 문제 id → 카드
  practical: Record<string, true>;
  updatedAt: number;
  stamps: Record<string, number>; // 기록 경로 → 마지막 변경 시각
  resetAt: number;
};

export const blank = (): State => ({ v: 1, lessons: {}, stages: {}, answers: {}, wrong: {}, xp: 0, days: {}, drill: {}, drillq: {}, practical: {}, updatedAt: 0, stamps: {}, resetAt: 0 });

export function normalize(s: unknown): State {
  const b = blank();
  if (!s || typeof s !== "object" || (s as State).v !== 1) return b;
  const n = { ...b, ...(s as State) };
  n.stamps = { ...(n.stamps || {}) };
  // 드릴 기능 이전에 저장된 진도에는 drill/drillq 가 없다
  n.drill = n.drill || {};
  n.drillq = n.drillq || {};
  n.practical = n.practical || {};
  return n;
}

const MAPS = ["lessons", "stages", "answers", "wrong", "days", "drill", "drillq", "practical"] as const;

/** 기록 경로 → 값(JSON 문자열). 비교와 합치기의 단위. */
export function records(s: State): Map<string, string> {
  const m = new Map<string, string>();
  for (const k of MAPS) for (const [id, v] of Object.entries(s[k] || {})) m.set(`${k}.${id}`, JSON.stringify(v));
  return m;
}

function build(recs: Map<string, string>, stamps: Record<string, number>, resetAt: number): State {
  const out = blank();
  out.stamps = stamps;
  out.resetAt = resetAt;
  for (const [path, json] of recs) {
    const dot = path.indexOf(".");
    const head = path.slice(0, dot) as (typeof MAPS)[number];
    (out[head] as Record<string, unknown>)[path.slice(dot + 1)] = JSON.parse(json);
  }
  out.xp = Object.values(out.days).reduce((a, n) => a + n, 0);
  out.updatedAt = Math.max(0, ...Object.values(stamps));
  return out;
}

/** 기록이 바뀐 경로에 now 를 찍는다 (브라우저에서 진도를 바꿀 때마다) */
export function stampChanges(prev: State, next: State, now: number) {
  const a = records(prev), b = records(next);
  for (const p of new Set([...a.keys(), ...b.keys()])) if (a.get(p) !== b.get(p)) next.stamps[p] = now;
}

export function merge(aIn: unknown, bIn: unknown): State {
  const a = normalize(aIn), b = normalize(bIn);
  const ra = records(a), rb = records(b);
  const resetAt = Math.max(a.resetAt, b.resetAt);
  const stampOf = (s: State, r: Map<string, string>, p: string) => s.stamps[p] ?? (r.has(p) ? s.updatedAt : 0);
  const recs = new Map<string, string>();
  const stamps: Record<string, number> = {};
  for (const p of new Set([...ra.keys(), ...rb.keys(), ...Object.keys(a.stamps), ...Object.keys(b.stamps)])) {
    const ta = stampOf(a, ra, p), tb = stampOf(b, rb, p);
    const [t, r] = ta >= tb ? [ta, ra] : [tb, rb];
    if (t < resetAt) continue; // 초기화 이전 기록은 버림
    stamps[p] = t;
    const v = r.get(p);
    if (v !== undefined) recs.set(p, v);
  }
  return build(recs, stamps, resetAt);
}
