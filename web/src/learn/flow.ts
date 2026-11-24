import raw from "./pool.json";
import { UNITS, type Unit } from "./lessons";
import type { State } from "./merge";

const POOL = raw as Record<string, string[]>;
export const STAGE_SIZE = 5;
export const MAX_STAGES = 6;

/** 단원의 기출 문제를 주제별로 번갈아 섞어 5문제씩 스테이지로 (최대 6개). 남는 3문제 미만은 앞 스테이지에 붙인다. */
export const STAGES: Record<string, string[][]> = {};
for (const u of UNITS) {
  const lists = u.topics.map((t) => [...(POOL[t] || [])]);
  const ids: string[] = [];
  while (ids.length < STAGE_SIZE * MAX_STAGES && lists.some((l) => l.length)) {
    for (const l of lists) if (l.length && ids.length < STAGE_SIZE * MAX_STAGES) ids.push(l.shift()!);
  }
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += STAGE_SIZE) chunks.push(ids.slice(i, i + STAGE_SIZE));
  if (chunks.length > 1 && chunks[chunks.length - 1].length < 3) chunks[chunks.length - 2].push(...chunks.pop()!);
  STAGES[u.id] = chunks;
}

export const stageKey = (unit: string, i: number) => `${unit}-${i}`;

/** 스테이지 i 가 열렸나: 1번은 강의 완료 후, 그 뒤는 앞 스테이지 별 1개 이상 */
export function stageOpen(s: State, unit: string, i: number) {
  if (i === 0) return !!s.lessons[unit]?.done;
  return (s.stages[stageKey(unit, i - 1)]?.stars || 0) >= 1;
}

export function unitProgress(s: State, unit: string) {
  const stages = STAGES[unit] || [];
  const lesson = s.lessons[unit]?.done ? 1 : 0;
  const cleared = stages.filter((_, i) => (s.stages[stageKey(unit, i)]?.stars || 0) >= 1).length;
  const stars = stages.reduce((a, _, i) => a + (s.stages[stageKey(unit, i)]?.stars || 0), 0);
  const total = 1 + stages.length;
  return { done: lesson + cleared, total, ratio: (lesson + cleared) / total, stars, maxStars: stages.length * 3 };
}

export function overall(s: State) {
  const total = UNITS.reduce((a, u) => a + unitProgress(s, u.id).total, 0);
  const done = UNITS.reduce((a, u) => a + unitProgress(s, u.id).done, 0);
  return Math.round((done / total) * 100);
}

export type Next = { to: string; label: string; sub: string; unit?: Unit };

/** 지금 할 차례인 학습 단계 */
export function nextStep(s: State): Next {
  for (const u of UNITS) {
    const stages = STAGES[u.id] || [];
    const name = u.part === 0 ? `오리엔테이션 · ${u.title}` : `${u.part}과목 ${u.no}단원 · ${u.title}`;
    if (!s.lessons[u.id]?.done) {
      const at = s.lessons[u.id]?.slide || 0;
      return { to: `/learn/${u.id}/lesson`, label: name, sub: at ? `강의 ${at + 1}/${u.slides.length}장부터 이어서` : "강의 듣기", unit: u };
    }
    for (let i = 0; i < stages.length; i++) {
      if ((s.stages[stageKey(u.id, i)]?.stars || 0) < 1) return { to: `/learn/${u.id}/s/${i}`, label: name, sub: `실전 스테이지 ${i + 1}/${stages.length}`, unit: u };
    }
  }
  const w = Object.keys(s.wrong).length;
  if (w) return { to: "/learn/review", label: "오답 노트", sub: `${w}문제가 기다리고 있어요` };
  return { to: "/", label: "실전 모의고사", sub: "모든 단원을 마쳤어요. 홈에서 60문항 모의고사로 확인해 보세요" };
}
