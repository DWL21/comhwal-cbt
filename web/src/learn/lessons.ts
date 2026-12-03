/*
 * 학습 모드 강의 (oracle OCP 앱과 같은 구조).
 * 한 단원 = 강의 슬라이드(설명·비유·시험 함정·OX 체크) → 실전 스테이지(기출 5문제씩).
 * 원고는 git 에 없고 R2 의 content.json 에 있다(content/lessons.ts → scripts/content.mjs).
 * 학습 화면은 콘텐츠를 받은 뒤에 불러오므로(App.tsx 의 lazy) 모듈을 불러올 때 값이 채워져 있다.
 */
import { content } from "../content";
export type Check = { q: string; answer: boolean; why: string };
export type Slide = { title: string; body: string; analogy?: string; trap?: string; check?: Check };
export type Unit = {
  id: string;
  part: 0 | 1 | 2 | 3;
  no: number;
  title: string;
  subtitle: string;
  hook: string;
  topics: string[];
  slides: Slide[];
};
export const PARTS: Record<number, string> = content().parts;
export const UNITS: Unit[] = content().units;
export const UNIT_BY_ID: Record<string, Unit> = Object.fromEntries(UNITS.map((u) => [u.id, u]));
export const unitLabel = (u: Unit) => (u.part === 0 ? "오리엔테이션" : `${u.part}과목 ${u.no}단원`);
