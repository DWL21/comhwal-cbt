import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { blank, merge, normalize } from "../../web/src/learn/merge";

type Env = {
  DB: D1Database;
  BUCKET: R2Bucket;
  BANK_VERSION: string;
  ALLOWED_ORIGINS: string;
  MEMBER_PINS: string;   // secret: {"현":"....","주연":"...."}
  MAIN_ROOM: string;     // 두 사람 전용 방 코드
  CODEX_PROXY_URL: string;    // oracle과 같은 pahidc Codex 프록시 (Cloudflare Tunnel)
  CODEX_PROXY_SECRET: string; // secret: 프록시와 공유하는 비밀
};
type User = { id: string; room_code: string; name: string };
type Vars = { user: User };
type C = Context<{ Bindings: Env; Variables: Vars }>;

const app = new Hono<{ Bindings: Env; Variables: Vars }>();

app.use("/api/*", async (c, next) => {
  const allowed = (c.env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim());
  return cors({
    origin: (o) =>
      allowed.includes(o) || o.startsWith("http://localhost") || /^https:\/\/([a-z0-9-]+\.)?comhwal-cbt-52a\.pages\.dev$/.test(o) ? o : allowed[0],
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    maxAge: 86400,
  })(c, next);
});

const now = () => Date.now();
const rid = (n = 16) => {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("").slice(0, n);
};
const roomCode = () => {
  const al = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const a = new Uint8Array(6);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => al[b % al.length]).join("");
};
const SUBJECT_NAMES: Record<number, string> = { 1: "컴퓨터 일반", 2: "스프레드시트 일반", 3: "데이터베이스 일반" };

/* ---------- 캐시 (Cache API + R2) ---------- */
async function cachedJson(c: C, key: string, ttl: number, produce: () => Promise<unknown>) {
  const cache = (caches as unknown as { default: Cache }).default;
  const url = new URL(c.req.url);
  const cacheKey = new Request(`${url.origin}/__cache/${c.env.BANK_VERSION}/${key}`);
  const hit = await cache.match(cacheKey);
  if (hit) {
    const r = new Response(hit.body, hit);
    r.headers.set("X-Cache", "HIT");
    return r;
  }
  const body = JSON.stringify(await produce());
  const res = new Response(body, {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${Math.min(ttl, 300)}, s-maxage=${ttl}`,
      ETag: `"${c.env.BANK_VERSION}-${key}"`,
    },
  });
  c.executionCtx.waitUntil(cache.put(cacheKey, res.clone()));
  res.headers.set("X-Cache", "MISS");
  return res;
}

type QRow = {
  id: string; source: string; source_no: number | null; subject: number; topic: string | null;
  stem: string; table_json: string | null; code: string | null; options_json: string; answer: number;
  explanation: string | null; figures_json: string | null; options_figure: string | null; difficulty: number | null;
  option_notes: string | null;
};
const toQ = (r: QRow) => ({
  id: r.id, source: r.source, sourceNo: r.source_no, subject: r.subject, topic: r.topic, stem: r.stem,
  table: r.table_json ? JSON.parse(r.table_json) : null, code: r.code, options: JSON.parse(r.options_json),
  answer: r.answer, explanation: r.explanation, figures: r.figures_json ? JSON.parse(r.figures_json) : [],
  optionsFigure: r.options_figure, difficulty: r.difficulty,
  optionNotes: r.option_notes ? (JSON.parse(r.option_notes) as string[]) : null,
});

async function loadQuestions(env: Env, ids: string[]) {
  const out = new Map<string, ReturnType<typeof toQ>>();
  for (let i = 0; i < ids.length; i += 90) {
    const chunk = ids.slice(i, i + 90);
    const rs = await env.DB.prepare(`SELECT * FROM questions WHERE id IN (${chunk.map(() => "?").join(",")})`)
      .bind(...chunk).all<QRow>();
    for (const r of rs.results) out.set(r.id, toQ(r));
  }
  return ids.map((id) => out.get(id)).filter(Boolean);
}

/* ---------- 문제 은행 (입장 토큰 필요. 그림 /img 는 <img> 로 불러 공개) ---------- */
// auth 는 아래에서 정의된다. Hono 는 등록 순서대로 돌므로 이 라우트들보다 먼저 미들웨어를 건다.
for (const p of ["/api/sets", "/api/sets/*", "/api/questions"]) app.use(p, (c, next) => auth(c as C, next));

app.get("/api/health", (c) => c.json({ ok: true, version: c.env.BANK_VERSION }));

app.get("/api/sets", (c) =>
  cachedJson(c, "sets", 3600, async () => {
    const rs = await c.env.DB.prepare("SELECT id, kind, title, subtitle, ord, question_ids FROM sets ORDER BY kind, ord").all<{
      id: string; kind: string; title: string; subtitle: string | null; ord: number; question_ids: string;
    }>();
    const topics = await c.env.DB.prepare(
      "SELECT subject, topic, COUNT(*) n FROM questions GROUP BY subject, topic ORDER BY subject, n DESC",
    ).all<{ subject: number; topic: string; n: number }>();
    return {
      sets: rs.results.map((s) => ({ id: s.id, kind: s.kind, title: s.title, subtitle: s.subtitle, ord: s.ord, count: JSON.parse(s.question_ids).length })),
      topics: topics.results,
    };
  }),
);

app.get("/api/sets/:id", async (c) => {
  const id = c.req.param("id");
  return cachedJson(c, `set-${id}`, 86400, async () => {
    const obj = await c.env.BUCKET.get(`sets/${c.env.BANK_VERSION}/${id}.json`);
    if (obj) return await obj.json();
    const s = await c.env.DB.prepare("SELECT * FROM sets WHERE id = ?").bind(id).first<{ id: string; kind: string; title: string; subtitle: string; question_ids: string }>();
    if (!s) throw new HTTPError(404, "회차를 찾을 수 없어요");
    const qs = await loadQuestions(c.env, JSON.parse(s.question_ids));
    const payload = { id: s.id, kind: s.kind, title: s.title, subtitle: s.subtitle, questions: qs };
    c.executionCtx.waitUntil(c.env.BUCKET.put(`sets/${c.env.BANK_VERSION}/${id}.json`, JSON.stringify(payload), { httpMetadata: { contentType: "application/json" } }));
    return payload;
  });
});

app.get("/api/questions", async (c) => {
  const ids = (c.req.query("ids") || "").split(",").filter((s) => /^[\w-]+$/.test(s)).slice(0, 60);
  if (!ids.length) return c.json({ questions: [] });
  return cachedJson(c, `q-${ids.join(",")}`, 86400, async () => ({ questions: await loadQuestions(c.env, ids) }));
});

app.get("/img/:name", async (c) => {
  const name = c.req.param("name");
  if (!/^[\w.-]+\.png$/.test(name)) return c.text("bad", 400);
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(c.req.raw);
  if (hit) return hit;
  const obj = await c.env.BUCKET.get(`img/${name}`);
  if (!obj) return c.text("not found", 404);
  const res = new Response(obj.body, {
    headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable", ETag: obj.httpEtag },
  });
  c.executionCtx.waitUntil(cache.put(c.req.raw, res.clone()));
  return res;
});

/* ---------- 방 / 사용자 ---------- */
class HTTPError extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}
app.onError((err, c) => {
  if (err instanceof HTTPError) return c.json({ error: err.message }, err.status as 400);
  console.error(err);
  return c.json({ error: "서버 오류가 발생했어요. 잠시 후 다시 시도해 주세요." }, 500);
});

/* 전용 방 로그인: 닉네임(현/주연) + 휴대폰 뒷 4자리 */
const failures = new Map<string, { n: number; until: number }>();
app.post("/api/login", async (c) => {
  const b = await c.req.json<{ name: string; pin: string }>();
  const pins: Record<string, string> = JSON.parse(c.env.MEMBER_PINS || "{}");
  const name = (b.name || "").trim();
  if (!(name in pins)) throw new HTTPError(400, "닉네임을 선택해 주세요");
  const f = failures.get(name);
  if (f && f.until > now()) throw new HTTPError(429, "여러 번 틀렸어요. 1분 뒤에 다시 시도해 주세요");
  if (String(b.pin || "") !== pins[name]) {
    const n = (f?.n ?? 0) + 1;
    failures.set(name, { n, until: n >= 5 ? now() + 60_000 : 0 });
    throw new HTTPError(401, "번호가 맞지 않아요");
  }
  failures.delete(name);
  const code = c.env.MAIN_ROOM;
  await c.env.DB.prepare("INSERT OR IGNORE INTO rooms (code, name, created_at) VALUES (?,?,?)").bind(code, "현·주연 스터디", now()).run();
  const ex = await c.env.DB.prepare("SELECT id, token FROM users WHERE room_code=? AND name=?").bind(code, name).first<{ id: string; token: string }>();
  if (ex) return c.json({ roomCode: code, userId: ex.id, token: ex.token, name });
  const user = { id: rid(), token: rid(32) };
  await c.env.DB.prepare("INSERT INTO users (id, room_code, name, token, created_at, last_seen) VALUES (?,?,?,?,?,?)").bind(user.id, code, name, user.token, now(), now()).run();
  return c.json({ roomCode: code, userId: user.id, token: user.token, name });
});

app.post("/api/rooms/:code/join", async (c) => {
  const code = c.req.param("code").toUpperCase();
  if (code === c.env.MAIN_ROOM) throw new HTTPError(403, "이 방은 첫 화면에서 이름을 골라 들어와 주세요");
  const body = await c.req.json<{ name: string }>();
  const name = (body.name || "").trim().slice(0, 12);
  if (!name) throw new HTTPError(400, "닉네임을 입력해 주세요");
  const room = await c.env.DB.prepare("SELECT * FROM rooms WHERE code=?").bind(code).first();
  if (!room) throw new HTTPError(404, "방 코드를 다시 확인해 주세요");
  // 같은 닉네임이면 기존 계정으로 복귀(기기 변경 대응)
  const existing = await c.env.DB.prepare("SELECT id, token FROM users WHERE room_code=? AND name=?").bind(code, name).first<{ id: string; token: string }>();
  if (existing) return c.json({ roomCode: code, userId: existing.id, token: existing.token, name });
  const cnt = await c.env.DB.prepare("SELECT COUNT(*) n FROM users WHERE room_code=?").bind(code).first<{ n: number }>();
  if ((cnt?.n ?? 0) >= 6) throw new HTTPError(400, "방 인원이 가득 찼어요");
  const user = { id: rid(), token: rid(32) };
  await c.env.DB.prepare("INSERT INTO users (id, room_code, name, token, created_at, last_seen) VALUES (?,?,?,?,?,?)").bind(user.id, code, name, user.token, now(), now()).run();
  return c.json({ roomCode: code, userId: user.id, token: user.token, name });
});

/* 인증 미들웨어 */
const auth = async (c: C, next: () => Promise<void>) => {
  const token = (c.req.header("Authorization") || "").replace(/^Bearer\s+/, "");
  if (!token) throw new HTTPError(401, "다시 입장해 주세요");
  const u = await c.env.DB.prepare("SELECT id, room_code, name FROM users WHERE token=?").bind(token).first<User>();
  if (!u) throw new HTTPError(401, "다시 입장해 주세요");
  c.set("user", u);
  c.executionCtx.waitUntil(c.env.DB.prepare("UPDATE users SET last_seen=? WHERE id=?").bind(now(), u.id).run());
  await next();
};
for (const p of ["/api/content", "/api/practical", "/api/me/*", "/api/me", "/api/room", "/api/room/*", "/api/attempts", "/api/attempts/*", "/api/matches", "/api/matches/*", "/api/comments", "/api/comments/*", "/api/bookmarks", "/api/bookmarks/*", "/api/custom", "/api/reports", "/api/ask", "/api/ask/*", "/api/qa", "/api/qa/*", "/api/learn", "/api/usage"]) {
  app.use(p, auth);
}

app.get("/api/me", async (c) => {
  const u = c.get("user");
  const room = await c.env.DB.prepare("SELECT code, name FROM rooms WHERE code=?").bind(u.room_code).first();
  const members = await c.env.DB.prepare("SELECT id, name, last_seen FROM users WHERE room_code=? ORDER BY created_at").bind(u.room_code).all();
  return c.json({ user: u, room, members: members.results });
});

/* 방 피드: 최근 응시 기록 + 진행 중인 대결 */
app.get("/api/room/feed", async (c) => {
  const u = c.get("user");
  const attempts = await c.env.DB.prepare(
    `SELECT a.id, a.user_id, us.name user_name, a.set_id, a.mode, a.match_id, a.started_at, a.submitted_at, a.score_json,
       json_array_length(a.question_ids) total,
       (SELECT COUNT(*) FROM answers x WHERE x.attempt_id=a.id AND x.choice IS NOT NULL) answered
     FROM attempts a JOIN users us ON us.id=a.user_id
     WHERE a.room_code=? ORDER BY a.started_at DESC LIMIT 40`,
  ).bind(u.room_code).all();
  const matches = await c.env.DB.prepare(
    `SELECT m.*, us.name host_name FROM matches m JOIN users us ON us.id=m.host_id
     WHERE m.room_code=? AND m.status!='done' AND m.created_at > ? ORDER BY m.created_at DESC LIMIT 5`,
  ).bind(u.room_code, now() - 1000 * 60 * 60 * 3).all();
  return c.json({
    attempts: attempts.results.map((a: Record<string, unknown>) => ({ ...a, score: a.score_json ? JSON.parse(a.score_json as string) : null, score_json: undefined })),
    matches: matches.results,
  });
});

/* ---------- 응시 ---------- */
async function getSetIds(env: Env, setId: string): Promise<string[]> {
  const s = await env.DB.prepare("SELECT question_ids FROM sets WHERE id=?").bind(setId).first<{ question_ids: string }>();
  if (!s) throw new HTTPError(404, "회차를 찾을 수 없어요");
  return JSON.parse(s.question_ids);
}

app.post("/api/attempts", async (c) => {
  const u = c.get("user");
  const b = await c.req.json<{ setId: string; mode: "exam" | "practice"; questionIds?: string[]; matchId?: string }>();
  let qids: string[];
  if (b.setId.startsWith("custom:")) {
    if (!b.questionIds?.length) throw new HTTPError(400, "문제가 없어요");
    qids = b.questionIds.slice(0, 120);
  } else qids = await getSetIds(c.env, b.setId);
  if (b.matchId) {
    const ex = await c.env.DB.prepare("SELECT id FROM attempts WHERE match_id=? AND user_id=?").bind(b.matchId, u.id).first<{ id: string }>();
    if (ex) return c.json({ id: ex.id });
  }
  const id = rid();
  await c.env.DB.prepare(
    "INSERT INTO attempts (id, user_id, room_code, set_id, mode, match_id, question_ids, started_at) VALUES (?,?,?,?,?,?,?,?)",
  ).bind(id, u.id, u.room_code, b.setId, b.mode, b.matchId ?? null, JSON.stringify(qids), now()).run();
  return c.json({ id });
});

async function ownAttempt(c: C, id: string) {
  const a = await c.env.DB.prepare("SELECT * FROM attempts WHERE id=?").bind(id).first<{
    id: string; user_id: string; room_code: string; set_id: string; mode: string; match_id: string | null;
    question_ids: string; started_at: number; submitted_at: number | null; current_no: number; score_json: string | null;
  }>();
  if (!a || a.room_code !== c.get("user").room_code) throw new HTTPError(404, "응시 기록이 없어요");
  return a;
}

app.get("/api/attempts/:id", async (c) => {
  const a = await ownAttempt(c, c.req.param("id"));
  const ans = await c.env.DB.prepare("SELECT qid, choice, flagged, correct FROM answers WHERE attempt_id=?").bind(a.id).all();
  let matchStartedAt: number | null = null;
  if (a.match_id) {
    const m = await c.env.DB.prepare("SELECT started_at FROM matches WHERE id=?").bind(a.match_id).first<{ started_at: number }>();
    matchStartedAt = m?.started_at ?? null;
  }
  return c.json({
    ...a, question_ids: JSON.parse(a.question_ids), score: a.score_json ? JSON.parse(a.score_json) : null,
    score_json: undefined, answers: ans.results, matchStartedAt,
  });
});

app.put("/api/attempts/:id/answers", async (c) => {
  const u = c.get("user");
  const a = await ownAttempt(c, c.req.param("id"));
  if (a.user_id !== u.id) throw new HTTPError(403, "내 답안만 수정할 수 있어요");
  if (a.submitted_at && a.mode === "exam") throw new HTTPError(400, "이미 제출한 시험이에요");
  const b = await c.req.json<{ qid: string; choice: number | null; flagged?: boolean; currentNo?: number; answer?: number }>();
  let correct: number | null = null;
  if (a.mode === "practice" && b.choice) {
    const q = await c.env.DB.prepare("SELECT answer FROM questions WHERE id=?").bind(b.qid).first<{ answer: number }>();
    correct = q ? Number(q.answer === b.choice) : null;
  }
  const stmts = [
    c.env.DB.prepare(
      `INSERT INTO answers (attempt_id, qid, choice, flagged, correct, updated_at) VALUES (?,?,?,?,?,?)
       ON CONFLICT(attempt_id, qid) DO UPDATE SET choice=excluded.choice, flagged=excluded.flagged, correct=excluded.correct, updated_at=excluded.updated_at`,
    ).bind(a.id, b.qid, b.choice ?? null, b.flagged ? 1 : 0, correct, now()),
  ];
  if (b.currentNo) stmts.push(c.env.DB.prepare("UPDATE attempts SET current_no=? WHERE id=?").bind(b.currentNo, a.id));
  await c.env.DB.batch(stmts);
  return c.json({ ok: true, correct });
});

app.post("/api/attempts/:id/submit", async (c) => {
  const u = c.get("user");
  const a = await ownAttempt(c, c.req.param("id"));
  if (a.user_id !== u.id) throw new HTTPError(403, "내 시험만 제출할 수 있어요");
  const qids: string[] = JSON.parse(a.question_ids);
  const qs = await loadQuestions(c.env, qids);
  const ans = await c.env.DB.prepare("SELECT qid, choice FROM answers WHERE attempt_id=?").bind(a.id).all<{ qid: string; choice: number | null }>();
  const amap = new Map(ans.results.map((r) => [r.qid, r.choice]));
  const subj: Record<number, { name: string; correct: number; total: number; score: number }> = {};
  const stmts: D1PreparedStatement[] = [];
  let correctAll = 0;
  for (const q of qs) {
    if (!q) continue;
    const s = (subj[q.subject] ??= { name: SUBJECT_NAMES[q.subject], correct: 0, total: 0, score: 0 });
    s.total++;
    const ch = amap.get(q.id) ?? null;
    const ok = ch === q.answer;
    if (ok) { s.correct++; correctAll++; }
    stmts.push(
      c.env.DB.prepare(
        `INSERT INTO answers (attempt_id, qid, choice, flagged, correct, updated_at) VALUES (?,?,?,0,?,?)
         ON CONFLICT(attempt_id, qid) DO UPDATE SET correct=excluded.correct`,
      ).bind(a.id, q.id, ch, ok ? 1 : 0, now()),
    );
  }
  for (const s of Object.values(subj)) s.score = Math.round((s.correct / s.total) * 100);
  const vals = Object.values(subj);
  const avg = vals.length ? Math.round(vals.reduce((x, s) => x + s.score, 0) / vals.length) : 0;
  const pass = vals.length > 0 && vals.every((s) => s.score >= 40) && avg >= 60;
  const score = { subjects: subj, correct: correctAll, total: qs.length, average: avg, pass, durationSec: Math.round((now() - a.started_at) / 1000) };
  stmts.push(c.env.DB.prepare("UPDATE attempts SET submitted_at=?, score_json=? WHERE id=?").bind(now(), JSON.stringify(score), a.id));
  for (let i = 0; i < stmts.length; i += 50) await c.env.DB.batch(stmts.slice(i, i + 50));
  if (a.match_id) {
    const left = await c.env.DB.prepare("SELECT COUNT(*) n FROM attempts WHERE match_id=? AND submitted_at IS NULL").bind(a.match_id).first<{ n: number }>();
    if (!left?.n) await c.env.DB.prepare("UPDATE matches SET status='done' WHERE id=?").bind(a.match_id).run();
  }
  return c.json({ score });
});

/* 짝과 답 비교: 같은 대결 → 같은 회차의 짝 최신 제출 */
app.get("/api/attempts/:id/compare", async (c) => {
  const a = await ownAttempt(c, c.req.param("id"));
  const others = a.match_id
    ? await c.env.DB.prepare("SELECT a.id, a.user_id, u.name, a.submitted_at, a.score_json FROM attempts a JOIN users u ON u.id=a.user_id WHERE a.match_id=? AND a.user_id!=?").bind(a.match_id, a.user_id).all()
    : await c.env.DB.prepare(
        `SELECT a.id, a.user_id, u.name, a.submitted_at, a.score_json FROM attempts a JOIN users u ON u.id=a.user_id
         WHERE a.room_code=? AND a.set_id=? AND a.user_id!=? AND a.submitted_at IS NOT NULL
         AND a.started_at = (SELECT MAX(b.started_at) FROM attempts b WHERE b.user_id=a.user_id AND b.set_id=a.set_id AND b.submitted_at IS NOT NULL)`,
      ).bind(a.room_code, a.set_id, a.user_id).all();
  const out = [];
  for (const o of others.results as { id: string; user_id: string; name: string; submitted_at: number | null; score_json: string | null }[]) {
    const ans = await c.env.DB.prepare("SELECT qid, choice FROM answers WHERE attempt_id=?").bind(o.id).all();
    out.push({ attemptId: o.id, userId: o.user_id, name: o.name, submitted: !!o.submitted_at, score: o.score_json ? JSON.parse(o.score_json) : null, answers: ans.results });
  }
  return c.json({ partners: out });
});

/* ---------- 동시 대결 ---------- */
app.post("/api/matches", async (c) => {
  const u = c.get("user");
  const b = await c.req.json<{ setId: string }>();
  await getSetIds(c.env, b.setId);
  const id = rid();
  await c.env.DB.prepare("INSERT INTO matches (id, room_code, set_id, host_id, status, created_at) VALUES (?,?,?,?, 'waiting', ?)").bind(id, u.room_code, b.setId, u.id, now()).run();
  return c.json({ id });
});

app.get("/api/matches/:id", async (c) => {
  const u = c.get("user");
  const m = await c.env.DB.prepare("SELECT m.*, us.name host_name FROM matches m JOIN users us ON us.id=m.host_id WHERE m.id=?").bind(c.req.param("id")).first<Record<string, unknown>>();
  if (!m || m.room_code !== u.room_code) throw new HTTPError(404, "대결을 찾을 수 없어요");
  const ps = await c.env.DB.prepare(
    `SELECT a.id attempt_id, a.user_id, us.name, a.submitted_at, a.score_json, a.current_no, json_array_length(a.question_ids) total,
       (SELECT COUNT(*) FROM answers x WHERE x.attempt_id=a.id AND x.choice IS NOT NULL) answered, us.last_seen
     FROM attempts a JOIN users us ON us.id=a.user_id WHERE a.match_id=?`,
  ).bind(m.id).all();
  return c.json({
    ...m,
    participants: ps.results.map((p: Record<string, unknown>) => ({ ...p, score: p.score_json ? JSON.parse(p.score_json as string) : null, score_json: undefined })),
    serverNow: now(),
  });
});

app.post("/api/matches/:id/start", async (c) => {
  const u = c.get("user");
  const m = await c.env.DB.prepare("SELECT * FROM matches WHERE id=?").bind(c.req.param("id")).first<{ id: string; host_id: string; room_code: string; status: string }>();
  if (!m || m.room_code !== u.room_code) throw new HTTPError(404, "대결을 찾을 수 없어요");
  if (m.status === "waiting") await c.env.DB.prepare("UPDATE matches SET status='live', started_at=? WHERE id=?").bind(now(), m.id).run();
  return c.json({ ok: true });
});

app.post("/api/matches/:id/cancel", async (c) => {
  const u = c.get("user");
  await c.env.DB.prepare("UPDATE matches SET status='done' WHERE id=? AND room_code=?").bind(c.req.param("id"), u.room_code).run();
  return c.json({ ok: true });
});

/* ---------- 코멘트 / 북마크 ---------- */
app.get("/api/comments", async (c) => {
  const u = c.get("user");
  const qids = (c.req.query("qids") || "").split(",").filter(Boolean).slice(0, 120);
  if (!qids.length) return c.json({ comments: [] });
  const rs = await c.env.DB.prepare(
    `SELECT cm.id, cm.qid, cm.body, cm.created_at, cm.user_id, us.name FROM comments cm JOIN users us ON us.id=cm.user_id
     WHERE cm.room_code=? AND cm.qid IN (${qids.map(() => "?").join(",")}) ORDER BY cm.created_at`,
  ).bind(u.room_code, ...qids).all();
  return c.json({ comments: rs.results });
});

app.post("/api/comments", async (c) => {
  const u = c.get("user");
  const b = await c.req.json<{ qid: string; body: string }>();
  const body = (b.body || "").trim().slice(0, 1000);
  if (!body) throw new HTTPError(400, "내용을 입력해 주세요");
  const id = rid();
  await c.env.DB.prepare("INSERT INTO comments (id, room_code, qid, user_id, body, created_at) VALUES (?,?,?,?,?,?)").bind(id, u.room_code, b.qid, u.id, body, now()).run();
  return c.json({ id, qid: b.qid, body, created_at: now(), user_id: u.id, name: u.name });
});

app.delete("/api/comments/:id", async (c) => {
  const u = c.get("user");
  await c.env.DB.prepare("DELETE FROM comments WHERE id=? AND user_id=?").bind(c.req.param("id"), u.id).run();
  return c.json({ ok: true });
});

app.get("/api/bookmarks", async (c) => {
  const rs = await c.env.DB.prepare("SELECT qid FROM bookmarks WHERE user_id=? ORDER BY created_at DESC").bind(c.get("user").id).all<{ qid: string }>();
  return c.json({ qids: rs.results.map((r) => r.qid) });
});
app.post("/api/bookmarks/:qid", async (c) => {
  await c.env.DB.prepare("INSERT OR IGNORE INTO bookmarks (user_id, qid, created_at) VALUES (?,?,?)").bind(c.get("user").id, c.req.param("qid"), now()).run();
  return c.json({ ok: true });
});
app.delete("/api/bookmarks/:qid", async (c) => {
  await c.env.DB.prepare("DELETE FROM bookmarks WHERE user_id=? AND qid=?").bind(c.get("user").id, c.req.param("qid")).run();
  return c.json({ ok: true });
});

/* ---------- 맞춤 문제(오답·북마크·랜덤·주제) ----------
   우선순위: 아직 안 푼 문제 → 기출 원본(실제 시험) → 문제집 → 예상 문제, 같은 단계 안에서는 무작위 */
const PRIORITY = `(SELECT COUNT(*) FROM answers x JOIN attempts a ON a.id=x.attempt_id WHERE a.user_id=? AND x.qid=q.id) > 0,
  CASE WHEN q.source GLOB '[0-9]*' THEN 0 WHEN q.source LIKE 'topic-%' THEN 1 ELSE 2 END, RANDOM()`;

/* 문제 오류 신고: 신고된 문제는 랜덤·모의고사 출제에서 빠진다 */
app.post("/api/reports", async (c) => {
  const u = c.get("user");
  const b = await c.req.json<{ qid: string; reason?: string }>();
  await c.env.DB.prepare("INSERT OR REPLACE INTO reports (qid, user_id, reason, created_at) VALUES (?,?,?,?)")
    .bind(b.qid, u.id, (b.reason || "").slice(0, 300), now()).run();
  return c.json({ ok: true });
});
app.get("/api/reports", async (c) => {
  const rs = await c.env.DB.prepare("SELECT r.qid, r.reason, r.created_at, us.name FROM reports r JOIN users us ON us.id=r.user_id ORDER BY r.created_at DESC LIMIT 200").all();
  return c.json({ reports: rs.results });
});
app.post("/api/custom", async (c) => {
  const u = c.get("user");
  const b = await c.req.json<{ kind: "wrong" | "bookmark" | "random" | "topic" | "mock"; subject?: number; topic?: string; count?: number; source?: "all" | "past" | "syn" }>();
  const count = Math.min(Math.max(b.count ?? 20, 5), 100);
  let ids: string[] = [];
  if (b.kind === "wrong") {
    // 각 문제의 가장 최근 응답이 오답인 것
    const rs = await c.env.DB.prepare(
      `SELECT x.qid FROM answers x JOIN attempts a ON a.id=x.attempt_id
       WHERE a.user_id=? AND x.correct IS NOT NULL AND x.choice IS NOT NULL
       AND x.updated_at = (SELECT MAX(y.updated_at) FROM answers y JOIN attempts b2 ON b2.id=y.attempt_id WHERE b2.user_id=a.user_id AND y.qid=x.qid AND y.correct IS NOT NULL)
       AND x.correct=0 GROUP BY x.qid ORDER BY MAX(x.updated_at) DESC LIMIT ?`,
    ).bind(u.id, count).all<{ qid: string }>();
    ids = rs.results.map((r) => r.qid);
  } else if (b.kind === "bookmark") {
    const rs = await c.env.DB.prepare("SELECT qid FROM bookmarks WHERE user_id=? ORDER BY created_at DESC LIMIT ?").bind(u.id, count).all<{ qid: string }>();
    ids = rs.results.map((r) => r.qid);
  } else if (b.kind === "mock") {
    // 실제 시험 구성: 과목별 20문항, 아직 안 푼 문제 우선
    for (const s of [1, 2, 3]) {
      const rs = await c.env.DB.prepare(
        `SELECT q.id FROM questions q WHERE q.subject=? AND q.source NOT LIKE 'topic-%' AND q.id NOT IN (SELECT qid FROM reports)
         ORDER BY ${PRIORITY} LIMIT 20`,
      ).bind(s, u.id).all<{ id: string }>();
      ids.push(...rs.results.map((r) => r.id));
    }
  } else {
    const where: string[] = [];
    const args: unknown[] = [];
    if (b.subject) { where.push("q.subject=?"); args.push(b.subject); }
    if (b.kind === "topic" && b.topic) { where.push("q.topic=?"); args.push(b.topic); }
    if (b.source === "past") where.push("q.source NOT IN ('syn')");
    if (b.source === "syn") where.push("q.source='syn'");
    where.push("q.id NOT IN (SELECT qid FROM reports)");
    const rs = await c.env.DB.prepare(`SELECT q.id FROM questions q WHERE ${where.join(" AND ")} ORDER BY ${PRIORITY} LIMIT ?`).bind(...args, u.id, count).all<{ id: string }>();
    ids = rs.results.map((r) => r.id);
  }
  if (!ids.length) throw new HTTPError(404, b.kind === "wrong" ? "아직 틀린 문제가 없어요" : b.kind === "bookmark" ? "북마크한 문제가 없어요" : "조건에 맞는 문제가 없어요");
  const questions = await loadQuestions(c.env, ids);
  return c.json({ questions });
});

/* ---------- 통계: 방 멤버별 주제 정답률 ---------- */
app.get("/api/room/stats", async (c) => {
  const u = c.get("user");
  const rs = await c.env.DB.prepare(
    `SELECT a.user_id, q.subject, q.topic, COUNT(*) n, SUM(x.correct) ok
     FROM answers x JOIN attempts a ON a.id=x.attempt_id JOIN questions q ON q.id=x.qid
     WHERE a.room_code=? AND x.correct IS NOT NULL AND x.choice IS NOT NULL
     GROUP BY a.user_id, q.subject, q.topic`,
  ).bind(u.room_code).all();
  const totals = await c.env.DB.prepare(
    `SELECT a.user_id, COUNT(DISTINCT x.qid) solved FROM answers x JOIN attempts a ON a.id=x.attempt_id
     WHERE a.room_code=? AND x.choice IS NOT NULL GROUP BY a.user_id`,
  ).bind(u.room_code).all();
  const bank = await c.env.DB.prepare("SELECT COUNT(*) n FROM questions").first<{ n: number }>();
  return c.json({ rows: rs.results, totals: totals.results, bankSize: bank?.n ?? 0 });
});

/* ---------- 꼬리 질문 (oracle과 같은 pahidc Codex 프록시) ---------- */
type QA = { id: number; room_code: string; user_id: string; name?: string; qid: string; title: string; question: string; answer: string; ms: number; created_at: number };

function questionContext(q: QRow, myChoice: number | null) {
  const C = ["①", "②", "③", "④"];
  const opts: string[] = JSON.parse(q.options_json);
  const notes: string[] | null = q.option_notes ? JSON.parse(q.option_notes) : null;
  const lines = [`[${SUBJECT_NAMES[q.subject]}${q.topic ? " · " + q.topic : ""}] ${q.stem}`];
  if (q.table_json) {
    const t = JSON.parse(q.table_json) as { header: string[]; rows: string[][] };
    lines.push("표: " + t.header.join(" | "), ...t.rows.map((r) => "    " + r.join(" | ")));
  }
  if (q.code) lines.push("코드:\n" + q.code);
  const figs: string[] = q.figures_json ? JSON.parse(q.figures_json) : [];
  if (figs.length || q.options_figure) lines.push("(문제에 그림이 있음: 학생은 그림을 보고 있다)");
  opts.forEach((o, i) => lines.push(`${C[i]} ${o}${notes?.[i] ? `  — ${notes[i]}` : ""}`));
  lines.push(`정답: ${C[q.answer - 1]}`);
  if (myChoice) lines.push(`학생이 고른 답: ${C[myChoice - 1]}${myChoice === q.answer ? " (정답)" : " (오답)"}`);
  if (q.explanation) lines.push("해설: " + q.explanation);
  return lines.join("\n");
}

function buildPrompt(context: string, history: QA[], question: string) {
  const past = history.map((h) => `Q(${h.name ?? "학생"}): ${h.question}\nA: ${h.answer}`).join("\n\n");
  return [
    "너는 컴퓨터활용능력 1급 필기(컴퓨터 일반·스프레드시트 Excel·데이터베이스 Access) 시험을 가르치는 명강사다. 학생이 풀던 문제나 듣던 강의에 대해 꼬리 질문을 했다.",
    "규칙:",
    "- 한국어로 답한다. 기준은 Windows 10, MS Office 2021이다.",
    "- 결론부터 1~2문장, 이어서 이유를 짧게. 함수·수식·SQL·VBA는 계산 과정이나 짧은 예시를 쓴다(마크다운: **굵게**, `코드`, ``` 블록, - 목록, | 표).",
    "- 시험 함정이 답에 직접 관련될 때만 한 줄로 덧붙인다.",
    "- 일반 질문은 2~4문장(대략 150~300자). 자세한 설명을 요청하거나 코드가 필요하면 필요한 만큼만 늘린다. 확실하지 않으면 그 점을 밝힌다.",
    "- 파일을 만들거나 명령을 실행하지 말고, 답변 본문만 출력한다.",
    "",
    "[학생이 보고 있던 내용]",
    context,
    ...(past ? ["", "[앞서 나눈 질문과 답변]", past] : []),
    "",
    "[이번 질문]",
    question,
  ].join("\n");
}

app.post("/api/ask", async (c) => {
  const u = c.get("user");
  const b = await c.req.json<{ qid?: string; title?: string; question?: string; choice?: number | null; context?: string; key?: string; codexModel?: unknown }>().catch(() => ({}) as Record<string, never>);
  const qid = (b.qid || "").slice(0, 60), title = (b.title || "").slice(0, 200), question = (b.question || "").trim().slice(0, 2000);
  if (!qid || !question) throw new HTTPError(400, "질문을 입력해 주세요");
  if (!c.env.CODEX_PROXY_URL || !c.env.CODEX_PROXY_SECRET) throw new HTTPError(503, "꼬리 질문 기능이 아직 설정되지 않았어요");
  // 강의 슬라이드("lesson:단원:장")는 화면이 보낸 원고를, 문제는 D1의 문제를 맥락으로 쓴다
  let context: string;
  if (qid.startsWith("lesson:")) {
    context = String((b as { context?: string }).context || "").slice(0, 8000);
    if (!context) throw new HTTPError(400, "강의 내용이 비어 있어요");
  } else {
    const q = await c.env.DB.prepare("SELECT * FROM questions WHERE id=?").bind(qid).first<QRow>();
    if (!q) throw new HTTPError(404, "문제를 찾을 수 없어요");
    context = questionContext(q, b.choice ?? null);
  }
  const { results: history } = await c.env.DB.prepare(
    `SELECT * FROM (SELECT qa.*, us.name FROM qa JOIN users us ON us.id=qa.user_id WHERE qa.room_code=? AND qa.qid=? ORDER BY qa.created_at DESC LIMIT 4) ORDER BY created_at`,
  ).bind(u.room_code, qid).all<QA>();

  const started = now();
  const signal = c.req.raw.signal; // 브라우저가 취소하면 프록시 요청도 끊는다(프록시가 codex 를 멈춤)
  let answer = "";
  try {
    const res = await fetch(c.env.CODEX_PROXY_URL, {
      method: "POST",
      signal,
      headers: { Authorization: `Bearer ${c.env.CODEX_PROXY_SECRET}`, "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: buildPrompt(context, history, question), effort: "low", model: b.codexModel }),
    });
    if (res.status === 429) throw new HTTPError(429, "질문이 몰려 있어요. 잠시 뒤 다시 물어봐 주세요.");
    if (!res.ok) throw new HTTPError(502, "답을 받지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    answer = ((await res.json()) as { answer?: string }).answer?.trim() || "";
  } catch (e) {
    if (e instanceof HTTPError) throw e;
    if (signal.aborted) throw new HTTPError(409, "취소했어요");
    throw new HTTPError(502, "답을 받지 못했어요. 잠시 뒤 다시 시도해 주세요.");
  }
  // 취소된 질문은 기록하지 않는다: 연결이 끊겼거나(request.signal), 브라우저가 취소 표시(/api/ask/cancel)를 남긴 경우
  const key = String(b.key || "").slice(0, 40);
  const cancelled = signal.aborted || (key && (await c.env.DB.prepare("SELECT 1 FROM ask_cancel WHERE key=?").bind(key).first()));
  if (cancelled) throw new HTTPError(409, "취소했어요");
  if (!answer) throw new HTTPError(502, "답이 비어 있어요. 다시 물어봐 주세요.");
  const ms = now() - started, at = now();
  const r = await c.env.DB.prepare("INSERT INTO qa (room_code, user_id, qid, title, question, answer, ms, created_at) VALUES (?,?,?,?,?,?,?,?)")
    .bind(u.room_code, u.id, qid, title, question, answer, ms, at).run();
  return c.json({ item: { id: r.meta.last_row_id, room_code: u.room_code, user_id: u.id, name: u.name, qid, title, question, answer, ms, created_at: at } satisfies QA });
});

// 생각하는 중인 질문 취소 표시. 연결 끊김이 Worker까지 전달되지 않는 경우에도 답을 기록하지 않게 한다.
app.post("/api/ask/cancel", async (c) => {
  const b = await c.req.json<{ key?: string }>().catch(() => ({}) as { key?: string });
  const key = String(b.key || "").slice(0, 40);
  if (!key) throw new HTTPError(400, "key required");
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT OR IGNORE INTO ask_cancel (key, created_at) VALUES (?, ?)").bind(key, now()),
    c.env.DB.prepare("DELETE FROM ask_cancel WHERE created_at < ?").bind(now() - 86400_000),
  ]);
  return c.json({ ok: true });
});

// 사용량: pahidc Codex(ChatGPT 계정)의 5시간·주간 한도(oracle과 같은 프록시 /usage) + 이 방의 꼬리 질문 수. 프록시가 안 되면 codex 는 null.
app.get("/api/usage", async (c) => {
  const u = c.get("user");
  const kstMidnight = (() => { const d = new Date(now() + 9 * 3600_000); d.setUTCHours(0, 0, 0, 0); return d.getTime() - 9 * 3600_000; })();
  const statsP = c.env.DB.prepare(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS today,
            COALESCE(SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END), 0) AS week,
            CAST(COALESCE(AVG(ms), 0) AS INTEGER) AS avgMs
       FROM qa WHERE room_code = ?`,
  ).bind(kstMidnight, now() - 7 * 86400_000, u.room_code).first<{ total: number; today: number; week: number; avgMs: number }>();
  const codexP = (async () => {
    if (!c.env.CODEX_PROXY_URL || !c.env.CODEX_PROXY_SECRET) return null;
    try {
      const r = await fetch(c.env.CODEX_PROXY_URL.replace(/\/ask$/, "/usage"), {
        headers: { Authorization: `Bearer ${c.env.CODEX_PROXY_SECRET}` },
        signal: AbortSignal.timeout(12_000),
      });
      return r.ok ? await r.json() : null;
    } catch { return null; }
  })();
  const [qa, codex] = await Promise.all([statsP, codexP]);
  return c.json({ codex, qa });
});

// ?qid= 가 있으면 그 문제의 기록, 없으면 방의 최근 기록 전체
app.get("/api/qa", async (c) => {
  const u = c.get("user");
  const qid = c.req.query("qid");
  const stmt = qid
    ? c.env.DB.prepare("SELECT qa.*, us.name FROM qa JOIN users us ON us.id=qa.user_id WHERE qa.room_code=? AND qa.qid=? ORDER BY qa.created_at").bind(u.room_code, qid)
    : c.env.DB.prepare("SELECT qa.*, us.name FROM qa JOIN users us ON us.id=qa.user_id WHERE qa.room_code=? ORDER BY qa.created_at DESC LIMIT 300").bind(u.room_code);
  const { results } = await stmt.all<QA>();
  return c.json({ items: results });
});

app.delete("/api/qa/:id", async (c) => {
  const u = c.get("user");
  await c.env.DB.prepare("DELETE FROM qa WHERE id=? AND room_code=?").bind(Number(c.req.param("id")), u.room_code).run();
  return c.json({ ok: true });
});

/* ---------- 강의·문제 목록 (git 이 아니라 R2 content/content.json, 입장 토큰이 있어야 받음) ---------- */
app.get("/api/content", async (c) => {
  const obj = await c.env.BUCKET.get("content/content.json", { onlyIf: c.req.raw.headers });
  if (!obj) return c.json({ error: "콘텐츠가 아직 올라가지 않았어요 (node scripts/content.mjs)" }, 404);
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-cache", ETag: obj.httpEtag });
  if (!("body" in obj)) return new Response(null, { status: 304, headers });
  return new Response(obj.body, { headers });
});

app.get("/api/practical", async (c) => {
  const obj = await c.env.BUCKET.get("content/practical.json", { onlyIf: c.req.raw.headers });
  if (!obj) return c.json({ error: "실습 문제가 아직 준비되지 않았어요." }, 404);
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-cache", ETag: obj.httpEtag });
  if (!("body" in obj)) return new Response(null, { status: 304, headers });
  return new Response(obj.body, { headers });
});

/* ---------- 학습 모드 진도 (사람마다, 기기 사이 자동 동기화) ---------- */
type LearnRow = { user_id: string; state: string; updated_at: number };

// 내 진도 + 같은 방 짝의 진도(읽기 전용). ?rev= 가 내 버전과 같고 짝도 그 뒤로 안 바뀌었으면 304
app.get("/api/learn", async (c) => {
  const u = c.get("user");
  const { results } = await c.env.DB.prepare(
    "SELECT lp.user_id, lp.state, lp.updated_at FROM learn_progress lp JOIN users us ON us.id = lp.user_id WHERE us.room_code = ?",
  ).bind(u.room_code).all<LearnRow>();
  const mine = results.find((r) => r.user_id === u.id);
  const rev = mine?.updated_at ?? 0;
  const latest = Math.max(0, ...results.map((r) => r.updated_at));
  if (rev && c.req.query("rev") === String(rev) && c.req.query("seen") === String(latest)) return c.body(null, 304);
  return c.json({
    state: mine ? normalize(JSON.parse(mine.state)) : blank(),
    rev,
    seen: latest,
    partners: results.filter((r) => r.user_id !== u.id).map((r) => ({ userId: r.user_id, state: normalize(JSON.parse(r.state)) })),
  });
});

// 받은 진도를 저장된 진도와 합친다(기록마다 최신 변경이 이김). 바뀐 게 없으면 쓰지 않는다.
app.put("/api/learn", async (c) => {
  const u = c.get("user");
  const body = await c.req.json<{ state?: unknown }>().catch(() => ({ state: undefined }));
  if (!body.state) throw new HTTPError(400, "state required");
  if (JSON.stringify(body.state).length > 1_500_000) throw new HTTPError(413, "too large");
  const row = await c.env.DB.prepare("SELECT state, updated_at FROM learn_progress WHERE user_id = ?").bind(u.id).first<LearnRow>();
  const merged = merge(row ? JSON.parse(row.state) : blank(), body.state);
  const json = JSON.stringify(merged);
  if (row && json === row.state) return c.json({ state: merged, rev: row.updated_at });
  const rev = Math.max(now(), (row?.updated_at ?? 0) + 1);
  await c.env.DB.prepare(
    "INSERT INTO learn_progress (user_id, state, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET state = ?2, updated_at = ?3",
  ).bind(u.id, json, rev).run();
  return c.json({ state: merged, rev });
});

export default app;
