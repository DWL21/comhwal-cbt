/*
 * 강의·문제 목록(콘텐츠). git 에는 없고 Cloudflare R2 의 content/content.json 에 있다
 * (content/ 폴더 → node scripts/content.mjs 로 묶어 올림).
 * 학습 모드·드릴 화면은 App.tsx 에서 lazy 로 불러오는데, 그 전에 loadContent() 가 Worker /api/content(입장 토큰 필요)에서 받아 둔다.
 * 그래서 lessons.ts·flow.ts·drill/engine.ts 처럼 모듈을 불러올 때 계산하는 코드도 채워진 콘텐츠를 본다.
 */
import type { Unit } from "./learn/lessons";
import { getSession } from "./api";

export type Content = {
  parts: Record<number, string>;
  units: Unit[];
  /** 학습 모드 스테이지: "과목|주제" → 문제 id (기출 원본 → 필수 유형) */
  learnPool: Record<string, string[]>;
  /** N제 드릴: "과목|주제" → { 기출 원본 수, 문제 id } */
  drillPool: Record<string, { past: number; ids: string[] }>;
};

let C: Content = { parts: {}, units: [], learnPool: {}, drillPool: {} };
let loaded: Promise<void> | null = null;
export const content = () => C;

const BASE = import.meta.env.VITE_API_BASE ?? (location.hostname.endsWith("pages.dev") ? "https://comhwal-cbt-api.nggus5.workers.dev" : "");
const CACHE = "cbt-content";

/** 한 번만 받는다. 오프라인이면 마지막으로 받은 것을 쓴다. */
export function loadContent(): Promise<void> {
  if (!loaded) {
    loaded = fetchContent();
    loaded.catch(() => { loaded = null; });
  }
  return loaded;
}

async function fetchContent() {
  const url = `${BASE}/api/content`;
  const token = getSession()?.token;
  let text: string | null = null;
  try {
    const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: "no-cache" });
    if (!res.ok) throw new Error(res.status === 401 ? "다시 입장해 주세요" : `강의·문제를 받지 못했어요 (${res.status})`);
    text = await res.text();
    try { await (await caches.open(CACHE)).put(url, new Response(text, { headers: { "Content-Type": "application/json" } })); } catch { /* noop */ }
  } catch (e) {
    try { const hit = await (await caches.open(CACHE)).match(url); text = hit ? await hit.text() : null; } catch { /* noop */ }
    if (text === null) throw e;
  }
  C = { ...C, ...(JSON.parse(text) as Partial<Content>) };
}
