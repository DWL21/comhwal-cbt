export type Table = { caption: string | null; header: string[]; rows: string[][]; excelGrid: boolean };
export type Question = {
  id: string; source: string; sourceNo: number | null; subject: 1 | 2 | 3; topic: string | null;
  stem: string; table: Table | null; code: string | null; options: string[]; answer: number;
  explanation: string | null; figures: string[]; optionsFigure: string | null; difficulty: number | null;
  optionNotes: string[] | null;
};
export type SetMeta = { id: string; kind: "past" | "mock" | "topic"; title: string; subtitle: string | null; ord: number; count: number };
export type SetPayload = { id: string; kind: string; title: string; subtitle: string | null; questions: Question[] };
export type SubjectScore = { name: string; correct: number; total: number; score: number };
export type Score = { subjects: Record<string, SubjectScore>; correct: number; total: number; average: number; pass: boolean; durationSec: number };
export type AnswerRow = { qid: string; choice: number | null; flagged?: number; correct?: number | null };
export type Attempt = {
  id: string; user_id: string; room_code: string; set_id: string; mode: "exam" | "practice"; match_id: string | null;
  question_ids: string[]; started_at: number; submitted_at: number | null; current_no: number; score: Score | null;
  answers: AnswerRow[]; matchStartedAt: number | null;
};
export type Member = { id: string; name: string; last_seen: number | null };
export type Me = { user: { id: string; room_code: string; name: string }; room: { code: string; name: string }; members: Member[] };
export type FeedAttempt = {
  id: string; user_id: string; user_name: string; set_id: string; mode: string; match_id: string | null;
  started_at: number; submitted_at: number | null; score: Score | null; total: number; answered: number;
};
export type MatchRow = { id: string; room_code: string; set_id: string; host_id: string; host_name: string; status: "waiting" | "live" | "done"; created_at: number; started_at: number | null };
export type Participant = { attempt_id: string; user_id: string; name: string; submitted_at: number | null; score: Score | null; current_no: number; total: number; answered: number; last_seen: number };
export type MatchDetail = MatchRow & { participants: Participant[]; serverNow: number };
export type Comment = { id: string; qid: string; body: string; created_at: number; user_id: string; name: string };
export type Partner = { attemptId: string; userId: string; name: string; submitted: boolean; score: Score | null; answers: AnswerRow[] };
