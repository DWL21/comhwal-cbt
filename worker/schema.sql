CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,          -- '2025-1' | 'topic-04' | 'syn'
  source_no INTEGER,
  subject INTEGER NOT NULL,
  topic TEXT,
  stem TEXT NOT NULL,
  table_json TEXT,
  code TEXT,
  options_json TEXT NOT NULL,
  answer INTEGER NOT NULL,
  explanation TEXT,
  figures_json TEXT,
  options_figure TEXT,
  difficulty INTEGER,
  option_notes TEXT
);
CREATE INDEX IF NOT EXISTS idx_q_subject_topic ON questions(subject, topic);

CREATE TABLE IF NOT EXISTS sets (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,            -- past | mock | topic
  title TEXT NOT NULL,
  subtitle TEXT,
  ord INTEGER NOT NULL,
  question_ids TEXT NOT NULL     -- JSON array
);

CREATE TABLE IF NOT EXISTS rooms (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  name TEXT NOT NULL,
  token TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_seen INTEGER
);
CREATE INDEX IF NOT EXISTS idx_users_room ON users(room_code);

CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  room_code TEXT NOT NULL,
  set_id TEXT NOT NULL,
  mode TEXT NOT NULL,            -- exam | practice
  match_id TEXT,
  question_ids TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  submitted_at INTEGER,
  current_no INTEGER DEFAULT 1,
  score_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_attempts_user ON attempts(user_id, started_at);
CREATE INDEX IF NOT EXISTS idx_attempts_room ON attempts(room_code, started_at);
CREATE INDEX IF NOT EXISTS idx_attempts_match ON attempts(match_id);

CREATE TABLE IF NOT EXISTS answers (
  attempt_id TEXT NOT NULL,
  qid TEXT NOT NULL,
  choice INTEGER,
  flagged INTEGER DEFAULT 0,
  correct INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (attempt_id, qid)
);

CREATE TABLE IF NOT EXISTS matches (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  set_id TEXT NOT NULL,
  host_id TEXT NOT NULL,
  status TEXT NOT NULL,          -- waiting | live | done
  created_at INTEGER NOT NULL,
  started_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_matches_room ON matches(room_code, created_at);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY,
  room_code TEXT NOT NULL,
  qid TEXT NOT NULL,
  user_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comments_q ON comments(room_code, qid);

CREATE TABLE IF NOT EXISTS bookmarks (
  user_id TEXT NOT NULL,
  qid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, qid)
);

CREATE TABLE IF NOT EXISTS reports (
  qid TEXT NOT NULL,
  user_id TEXT NOT NULL,
  reason TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (qid, user_id)
);

-- 꼬리 질문 기록 (방 단위로 두 사람이 함께 본다)
CREATE TABLE IF NOT EXISTS qa (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room_code TEXT NOT NULL,
  user_id TEXT NOT NULL,
  qid TEXT NOT NULL,
  title TEXT NOT NULL,
  question TEXT NOT NULL,
  answer TEXT NOT NULL,
  ms INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_qa_room_q ON qa(room_code, qid, created_at);

-- 학습 모드 진도 (사람마다 JSON 한 덩어리, web/src/learn/merge.ts 로 합침)
CREATE TABLE IF NOT EXISTS learn_progress (
  user_id TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- 꼬리 질문 취소 표시 (하루 지나면 지움)
CREATE TABLE IF NOT EXISTS ask_cancel (
  key TEXT PRIMARY KEY,
  created_at INTEGER NOT NULL
);
