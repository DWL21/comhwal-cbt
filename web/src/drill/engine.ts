/*
 * 객관식 N제 드릴 엔진 (시스템프로그래밍 학습 사이트의 drill/engine.ts 를 컴활 문제 은행에 맞게 옮김).
 *
 * - 주제 = 문제 은행의 "과목|주제"(R2 콘텐츠의 drillPool, scripts/build_learn.py 가 만든다). 문제는 기출·필수 유형·예상 문제 전부.
 * - 주제별 숙련도 m(0~1, 지수 이동 평균)이 낮을수록, 기출 빈도가 높을수록 자주 낸다.
 * - 같은 유형이 연달아 나오지 않게 섞는다(interleaving): 직전 2문제 주제 제외, 최근 6문제 빈도만큼 0.3^n 감쇠.
 * - 틀린 문제(모르겠음 포함)는 복습 카드(drillq)가 되어 Anki 식 간격 반복(drill/srs.ts)으로 다시 나온다:
 *   10분 뒤 → 1일 → 간격 × ease … (맞힌 뒤 어려움/보통/쉬움으로 간격 조절).
 * - 문제 본문은 이 파일이 모른다. 화면이 /api/questions 로 받아 와서 채점한 결과(ok)를 record() 에 넘긴다.
 */
import { content } from "../content";
import { getState, recordAnswer, update } from "../learn/store";
import type { DrillTopic, State } from "../learn/merge";
import { asCard, preview, schedule, type Grade } from "./srs";

type PoolTopic = { past: number; ids: string[] };
const POOL: Record<string, PoolTopic> = content().drillPool;

export type Topic = { id: string; subject: 1 | 2 | 3; name: string; freq: number; size: number };
export type Item = { qid: string; topic: string; review?: boolean };

/** 빈도 가중치: 기출 원본 수 2~48 → 1.1~3.4 */
export const TOPICS: Topic[] = Object.entries(POOL).map(([id, t]) => {
  const [s, ...rest] = id.split("|");
  return { id, subject: Number(s) as 1 | 2 | 3, name: rest.join("|"), freq: Math.round((1 + t.past / 20) * 100) / 100, size: t.ids.length };
});
export const TOPIC_BY_ID: Record<string, Topic> = Object.fromEntries(TOPICS.map((t) => [t.id, t]));
const TOPIC_OF: Record<string, string> = {};
for (const [id, t] of Object.entries(POOL)) for (const q of t.ids) TOPIC_OF[q] ??= id;
export const topicOf = (qid: string) => TOPIC_OF[qid] ?? "";

const COUNT = "_count";
const PRIOR = 0.5;
export const counter = (s: State = getState()) => s.drill[COUNT]?.n || 0;
export const masteryOf = (t?: DrillTopic) => (t ? t.m : PRIOR);
/** 숙련도 70% 미만이면서 2문제 이상 풀어 본 주제 = 약점 */
export const isWeak = (t?: DrillTopic) => !!t && t.n >= 2 && t.m < 0.7;

/* ───────── 다음 문제 고르기 ───────── */

export type Mode = "auto" | "weak" | "review" | "pick";
export type Cfg = { mode: Mode; topics?: string[] };

export function allowedTopics(cfg: Cfg, s: State = getState()): Topic[] {
  switch (cfg.mode) {
    case "pick": return TOPICS.filter((t) => cfg.topics?.includes(t.id));
    case "weak": {
      const weak = TOPICS.filter((t) => isWeak(s.drill[t.id]));
      if (weak.length >= 3) return weak;
      // 약점이 아직 적으면 숙련도 낮은 순 5개
      return [...TOPICS].sort((a, b) => masteryOf(s.drill[a.id]) - masteryOf(s.drill[b.id])).slice(0, 5);
    }
    default: return TOPICS;
  }
}

/** 지금 복습할 카드들 (오래 기다린 순) */
export const dueReviews = (s: State = getState(), now = Date.now()) =>
  Object.entries(s.drillq)
    .map(([k, v]) => [k, { ...v, ...asCard(v, now) }] as const)
    .filter(([k, v]) => v.due <= now && TOPIC_OF[k])
    .sort((a, b) => a[1].due - b[1].due);

/** 복습 카드 수, 지금 복습할 수, 오늘(자정까지) 복습할 수, 다음 복습 시각 */
export function reviewStats(s: State = getState(), now = Date.now()) {
  const cards = Object.values(s.drillq).map((v) => asCard(v, now));
  const end = new Date(now);
  end.setHours(24, 0, 0, 0);
  const later = cards.filter((c) => c.due > now).map((c) => c.due);
  return {
    total: cards.length,
    due: cards.filter((c) => c.due <= now).length,
    today: cards.filter((c) => c.due <= end.getTime()).length,
    next: later.length ? Math.min(...later) : null,
  };
}

/**
 * 다음 문제. recent = 이번 회차에 낸 문제 id(순서대로).
 * - 복습 시점이 된 카드가 있으면 그것부터(오래 기다린 순). 단 직전 2문제와 같은 주제는 뒤로 미룬다.
 * - 새 문제는 주제 가중치 = 빈도 × (1 + 1.5 × (1 − 숙련도)) × 0.3^(최근 6문제 중 그 주제 수), 직전 2문제 주제는 뺀다.
 * - 주제 안에서는 이번 회차에 안 낸 문제 중, 아직 못 맞힌 문제를 70% 확률로 우선.
 */
export function nextItem(cfg: Cfg, recent: string[], s: State = getState()): Item | null {
  const allowed = allowedTopics(cfg, s);
  const ids = new Set(allowed.map((t) => t.id));
  const recentTopics = recent.map(topicOf);
  const last2 = new Set(recentTopics.slice(-2));
  const window = recentTopics.slice(-6);

  const due = dueReviews(s).filter(([k, v]) => (cfg.mode === "review" || ids.has(v.topic)) && !recent.slice(-3).includes(k));
  const pickReview = due.find(([, v]) => !last2.has(v.topic)) ?? (cfg.mode === "review" ? due[0] : undefined);
  if (pickReview) return { qid: pickReview[0], topic: topicOf(pickReview[0]), review: true };
  if (cfg.mode === "review" || !allowed.length) return null;

  const pool = allowed.length > 2 ? allowed.filter((t) => !last2.has(t.id)) : allowed;
  const w = pool.map((t) => t.freq * (1 + 1.5 * (1 - masteryOf(s.drill[t.id]))) * 0.3 ** window.filter((x) => x === t.id).length);
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  let topic = pool[pool.length - 1];
  for (let i = 0; i < pool.length; i++) {
    r -= w[i];
    if (r <= 0) { topic = pool[i]; break; }
  }

  const all = POOL[topic.id].ids;
  const notRecent = all.filter((q) => !recent.includes(q) && !s.drillq[q]); // 복습 카드는 제 시간에만
  const list = notRecent.length ? notRecent : all.filter((q) => !recent.includes(q));
  if (!list.length) return null;
  const fresh = list.filter((q) => !s.answers[q]?.ok);
  const from = fresh.length && Math.random() < 0.7 ? fresh : list;
  return { qid: from[Math.floor(Math.random() * from.length)], topic: topic.id };
}

/* ───────── 채점 기록 ───────── */

/**
 * 답을 냈을 때(pick = null 은 모르겠음): 학습 모드 기록(정답률·XP·오답 노트)과 주제 숙련도를 남기고,
 * 틀렸으면 복습 카드를 10분 뒤로. 맞혔으면 간격은 grade() 에서(어려움/보통/쉬움).
 */
export function record(it: Item, pick: number | null, ok: boolean) {
  recordAnswer(it.qid, pick ?? 0, ok);
  update((s) => {
    const now = Date.now();
    const c = (s.drill[COUNT]?.n || 0) + 1;
    s.drill[COUNT] = { n: c, ok: (s.drill[COUNT]?.ok || 0) + (ok ? 1 : 0), m: 0, at: now };
    const t = s.drill[it.topic];
    s.drill[it.topic] = {
      n: (t?.n || 0) + 1,
      ok: (t?.ok || 0) + (ok ? 1 : 0),
      m: Math.round((0.65 * (t ? t.m : PRIOR) + 0.35 * (ok ? 1 : 0)) * 1000) / 1000,
      at: now,
    };
    if (ok) return;
    const cur = s.drillq[it.qid];
    const next = schedule(cur ? asCard(cur, now) : null, "again", now)!;
    s.drillq[it.qid] = { topic: it.topic, at: now, ...next };
  });
}

/** 맞힌 뒤 체감 난이도로 다음 복습 시점을 정한다 (null 이 나오면 목록에서 뺀다) */
export function grade(it: Item, g: Grade) {
  update((s) => {
    const now = Date.now();
    const cur = s.drillq[it.qid];
    const next = schedule(cur ? asCard(cur, now) : null, g, now);
    if (next) s.drillq[it.qid] = { topic: it.topic, at: now, ...next };
    else delete s.drillq[it.qid];
  });
}

/** 버튼에 보일 다음 복습까지 남은 시간 (null = 목록에서 빠짐/카드 안 만듦) */
export function gradePreview(it: Item, g: Grade): number | null {
  const now = Date.now();
  const cur = getState().drillq[it.qid];
  return preview(cur ? asCard(cur, now) : null, g, now);
}
