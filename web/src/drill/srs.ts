/*
 * Anki(SM-2) 식 간격 반복 (시스템프로그래밍 학습 사이트와 같은 코드). 시간 기준(ms)이라 "몇 문제 뒤"가 아니라 망각 곡선에 맞춰 다시 나온다.
 *
 * - 학습 단계(learn ≥ 0): 틀린 문제는 10분 뒤 다시 → 맞히면 졸업(1일 뒤 복습).
 * - 복습 단계(learn = -1): 다음 간격 = 지금 간격 × ease. 어려움은 ×1.2(ease -0.15), 쉬움은 ×ease×1.3(ease +0.15).
 * - 복습 중에 틀리면(lapse) ease -0.2, 간격 절반으로 줄이고 10분 뒤 다시 학습.
 * - 간격이 RETIRE_DAYS 를 넘으면 충분히 외운 것으로 보고 목록에서 뺀다(동기화 기록이 끝없이 늘지 않게).
 */
export type Card = { ease: number; ivl: number; learn: number; due: number; reps: number; lapses: number };
export type Grade = "again" | "hard" | "good" | "easy";

export const MIN = 60_000;
export const DAY = 86_400_000;
/** 학습 단계 간격 (틀린 직후) */
export const STEPS = [10 * MIN];
const START_EASE = 2.5;
const MIN_EASE = 1.3;
const RETIRE_DAYS = 60;

const fuzz = (days: number) => (days < 3 ? days : days * (0.95 + Math.random() * 0.1));

/** 처음 보는 카드(틀렸을 때 만든다) */
export const newCard = (now: number): Card => ({ ease: START_EASE, ivl: 0, learn: 0, due: now + STEPS[0], reps: 0, lapses: 0 });

/**
 * 다음 상태. null 이면 목록에서 뺀다(졸업).
 * c 가 null(목록에 없던 문제를 맞힘)이면: 어려움 → 내일 한 번 더, 그 밖엔 카드 안 만듦.
 */
export function schedule(c: Card | null, g: Grade, now: number): Card | null {
  if (!c) {
    if (g === "again") return newCard(now);
    if (g === "hard") return { ease: START_EASE, ivl: 1, learn: -1, due: now + DAY, reps: 1, lapses: 0 };
    return null;
  }
  const reps = c.reps + 1;
  if (c.learn >= 0) {
    if (g === "again") return { ...c, reps, learn: 0, due: now + STEPS[0] };
    if (g === "hard") return { ...c, reps, learn: -1, ease: Math.max(MIN_EASE, c.ease - 0.15), ivl: Math.max(1, c.ivl), due: now + DAY };
    if (g === "good" && c.learn + 1 < STEPS.length) return { ...c, reps, learn: c.learn + 1, due: now + STEPS[c.learn + 1] };
    const ivl = g === "easy" ? Math.max(4, c.ivl * 1.3) : Math.max(1, c.ivl);
    return { ...c, reps, learn: -1, ivl, due: now + fuzz(ivl) * DAY };
  }
  if (g === "again") {
    return { ...c, reps, lapses: c.lapses + 1, ease: Math.max(MIN_EASE, c.ease - 0.2), ivl: Math.max(1, Math.round(c.ivl * 0.5)), learn: 0, due: now + STEPS[0] };
  }
  let ease = c.ease, ivl: number;
  if (g === "hard") { ease = Math.max(MIN_EASE, ease - 0.15); ivl = Math.max(c.ivl + 1, c.ivl * 1.2); }
  else if (g === "good") ivl = Math.max(c.ivl + 1, c.ivl * ease);
  else { ease += 0.15; ivl = Math.max(c.ivl + 1, c.ivl * ease * 1.3); }
  ivl = Math.round(ivl * 10) / 10;
  if (ivl > RETIRE_DAYS) return null;
  return { ...c, reps, ease: Math.round(ease * 100) / 100, ivl, due: now + fuzz(ivl) * DAY };
}

/** 버튼에 보일 "다음 복습까지" (null = 목록에서 빠짐/카드 안 만듦) */
export function preview(c: Card | null, g: Grade, now: number): number | null {
  const n = schedule(c, g, now);
  return n ? Math.max(0, n.due - now) : null;
}

/** 10분, 3시간, 2일, 1.5개월 */
export function fmtGap(ms: number): string {
  if (ms < 50 * MIN) return `${Math.max(1, Math.round(ms / MIN))}분`;
  if (ms < 20 * 3_600_000) return `${Math.round(ms / 3_600_000)}시간`;
  const d = ms / DAY;
  if (d < 30) return `${d < 10 ? Math.round(d * 10) / 10 : Math.round(d)}일`;
  return `${Math.round((d / 30) * 10) / 10}개월`;
}

/** 예전 형식(문제 수 기준 due)의 기록을 카드로 */
export function asCard(x: Partial<Card> & { due?: number }, now: number): Card {
  if (typeof x.ease === "number" && typeof x.learn === "number") return x as Card;
  return { ease: START_EASE, ivl: 0, learn: 0, due: x.due && x.due > 1e12 ? x.due : now, reps: 0, lapses: 0 };
}
