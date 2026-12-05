#!/usr/bin/env node
/*
 * 강의·문제(콘텐츠)를 R2 에 올린다. 콘텐츠는 git 에 없다(content/, data/ 는 gitignore).
 *
 *   content/lessons.ts        강의 원고 (PARTS, UNITS)
 *   content/learn-pool.json   학습 모드 스테이지 문제 id   ┐ python3 -I scripts/build_learn.py 가 만든다
 *   content/drill-pool.json   N제 드릴 주제별 문제 id      ┘
 *   data/bank/seed.sql        D1 문제 은행 (--seed 일 때만, CI 의 seed 단계가 R2 에서 받아 적재)
 *
 * → R2 comhwal-cbt/content/content.json (Worker /api/content 가 입장 토큰을 확인하고 내려준다)
 *
 *   node --experimental-strip-types scripts/content.mjs            # 운영 R2 (--remote)
 *   node --experimental-strip-types scripts/content.mjs --local    # wrangler dev 의 로컬 R2
 *   ... --practical                                                # 창작 실기 문제만 올림
 *   ... --seed                                                     # seed.sql 도 올림
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const where = args.includes("--local") ? "--local" : "--remote";
const BUCKET = "comhwal-cbt";

const put = (key, file, type) =>
  execFileSync("npx", ["wrangler", "r2", "object", "put", `${BUCKET}/${key}`, `--file=${file}`, `--content-type=${type}`, where], { cwd: join(ROOT, "worker"), stdio: "inherit" });

if (args.includes("--practical")) {
  put("content/practical.json", join(ROOT, "content/practical.json"), "application/json");
  process.exit(0);
}

const { PARTS, UNITS } = await import(pathToFileURL(join(ROOT, "content/lessons.ts")).href);
const json = (f) => JSON.parse(readFileSync(join(ROOT, "content", f), "utf8"));
const content = { parts: PARTS, units: UNITS, learnPool: json("learn-pool.json"), drillPool: json("drill-pool.json") };

const outDir = join(ROOT, "content/dist");
mkdirSync(outDir, { recursive: true });
const out = join(outDir, "content.json");
writeFileSync(out, JSON.stringify(content));
console.log(`content.json: 단원 ${UNITS.length}개, 드릴 주제 ${Object.keys(content.drillPool).length}개, ${(readFileSync(out).length / 1024).toFixed(0)} KB`);

put("content/content.json", out, "application/json");
if (args.includes("--seed")) put("content/seed.sql", join(ROOT, "data/bank/seed.sql"), "application/sql");
