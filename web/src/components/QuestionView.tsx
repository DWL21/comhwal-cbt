import { Check, Flag, Minus, X } from "lucide-react";
import { useState } from "react";
import { api } from "../api";
import FollowUp from "./FollowUp";
import { CIRCLED, imgUrl } from "../api";
import type { Question, Table } from "../types";

export function RichText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>))}
    </>
  );
}

function colName(i: number) {
  let s = "";
  i += 1;
  while (i > 0) {
    const m = (i - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    i = Math.floor((i - 1) / 26);
  }
  return s;
}

export function SheetTable({ t }: { t: Table }) {
  const cols = Math.max(t.header.length, ...t.rows.map((r) => r.length));
  if (t.excelGrid) {
    return (
      <div className="sheet-wrap">
        <table className="xl">
          {t.caption && <caption>{t.caption}</caption>}
          <thead>
            <tr>
              <th className="hdr" />
              {Array.from({ length: cols }, (_, i) => <th key={i} className="hdr">{colName(i)}</th>)}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="hdr">1</td>
              {Array.from({ length: cols }, (_, i) => <td key={i} className="colhead">{t.header[i] ?? ""}</td>)}
            </tr>
            {t.rows.map((r, ri) => (
              <tr key={ri}>
                <td className="hdr">{ri + 2}</td>
                {Array.from({ length: cols }, (_, i) => <td key={i}>{r[i] ?? ""}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="sheet-wrap">
      <table className="xl">
        {t.caption && <caption>{t.caption}</caption>}
        <thead>
          <tr>{t.header.map((h, i) => <th key={i} className="colhead">{h}</th>)}</tr>
        </thead>
        <tbody>
          {t.rows.map((r, ri) => <tr key={ri}>{Array.from({ length: cols }, (_, i) => <td key={i}>{r[i] ?? ""}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

type Props = {
  q: Question;
  no: number;
  choice: number | null;
  onChoose?: (n: number) => void;
  reveal?: boolean;                // 정답·해설 표시
  partnerChoice?: { name: string; choice: number | null } | null;
  showMeta?: boolean;
  id?: string;
};

export function sourceLabel(q: Question) {
  if (q.source === "syn") return "예상 문제";
  const m = q.source.match(/^(\d{4})-(\d+)$/);
  if (m) return `${m[1]}년 상시 ${m[2].padStart(2, "0")} · ${q.sourceNo}번`;
  const t: Record<string, string> = { "topic-01": "필수 함수", "topic-02": "필수 계산", "topic-03": "필수 코드", "topic-04": "잘못된 문장 찾기", "topic-05": "키워드 찾기", "topic-06": "종류·순서" };
  return t[q.source] ?? q.source;
}

export default function QuestionView({ q, no, choice, onChoose, reveal, partnerChoice, showMeta, id }: Props) {
  const short = !q.optionsFigure && q.options.every((o) => o.length <= 18 && !o.includes("\n"));
  const answered = choice != null;
  return (
    <article className="q" id={id} aria-label={`${no}번 문제`}>
      <div className="q-head">
        <span className="q-no">{no}.</span>
        <div className="q-stem">{q.stem}</div>
      </div>
      {showMeta && (
        <div className="q-meta">
          <span className="chip">{sourceLabel(q)}</span>
          {q.topic && <span className="chip">{q.topic}</span>}
        </div>
      )}
      <div className="q-body">
        {q.figures.map((f) => <img key={f} className="q-fig" src={imgUrl(f)} alt={`${no}번 문제 그림`} loading="lazy" />)}
        {q.table && <SheetTable t={q.table} />}
        {q.code && <pre className="q-code">{q.code}</pre>}
        {q.optionsFigure && <img className="q-fig" src={imgUrl(q.optionsFigure)} alt={`${no}번 보기 그림`} loading="lazy" />}
        <div className={`opts ${short ? "grid4" : ""}`} role="radiogroup" aria-label={`${no}번 보기`}>
          {q.options.map((o, i) => {
            const n = i + 1;
            const isSel = choice === n;
            let cls = "opt";
            if (reveal) {
              if (n === q.answer) cls += " is-correct";
              else if (isSel) cls += " is-wrong";
            } else if (isSel) cls += " sel";
            const p = partnerChoice && partnerChoice.choice === n;
            return (
              <button
                key={i}
                type="button"
                className={cls}
                role="radio"
                aria-checked={isSel}
                disabled={!onChoose}
                onClick={() => onChoose?.(n)}
              >
                <span className={`bub ${p ? "p" : ""}`} title={p ? `${partnerChoice!.name}의 선택` : undefined}>{n}</span>
                <span className="opt-text">
                  {o || (q.optionsFigure ? `${CIRCLED[i]} (그림 참고)` : "")}
                  {reveal && (isSel || p) && (
                    <span className="opt-tags">
                      {isSel && <span className="chip accent">나</span>}
                      {p && <span className="chip partner">{partnerChoice!.name}</span>}
                    </span>
                  )}
                  {reveal && q.optionNotes?.[i] && (
                    <span className={`opt-note ${n === q.answer ? "ok" : ""}`}>
                      {n === q.answer ? <Check size={13} /> : <Minus size={13} />}
                      <span><RichText text={q.optionNotes[i]} /></span>
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
        {reveal && (
          <div className="explain">
            <div className={`explain-head ${!answered ? "" : choice === q.answer ? "ok" : "no"}`}>
              {!answered ? null : choice === q.answer ? <Check size={16} /> : <X size={16} />}
              {!answered ? "미응답" : choice === q.answer ? "정답" : "오답"} · 정답 {CIRCLED[q.answer - 1]}
            </div>
            <p>{q.explanation ? <RichText text={q.explanation} /> : "해설이 아직 없어요."}</p>
            <ReportButton qid={q.id} />
          </div>
        )}
        {reveal && (
          <FollowUp qid={q.id} title={`${sourceLabel(q)} · ${q.stem.split("\n")[0].slice(0, 80)}`} choice={choice} />
        )}
      </div>
    </article>
  );
}

function ReportButton({ qid }: { qid: string }) {
  const [state, setState] = useState<"idle" | "done" | "error">("idle");
  const report = async () => {
    const reason = prompt("어떤 점이 이상한가요? (정답이 틀림, 보기 중복, 해설 오류 등)");
    if (reason === null) return;
    try {
      await api("/api/reports", { method: "POST", json: { qid, reason } });
      setState("done");
    } catch {
      setState("error");
    }
  };
  return (
    <button type="button" className="text-link report-link" onClick={report} disabled={state === "done"}>
      <Flag size={13} /> {state === "done" ? "신고했어요 · 랜덤 출제에서 빠져요" : state === "error" ? "신고 실패 · 다시 시도" : "문제 오류 신고"}
    </button>
  );
}
