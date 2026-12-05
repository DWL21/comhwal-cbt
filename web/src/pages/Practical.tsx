import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, ChevronLeft, CircleAlert, Database, ExternalLink, Lightbulb, Loader2, Table2 } from "lucide-react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api";
import { startLearnSync, update, useLearn } from "../learn/store";
import { gradeField, type PracticalContent, type Subject, type Table, type Task, type Unit } from "../practical/model";
import "../practical/practical.css";

const SOURCES = {
  example: "https://license.korcham.net/co/examguide02Sub.do?cd=0103&mm=21&num=2941771",
  criteria: "https://license.korcham.net/co/examguide04Sub.do?cd=0103&mm=21db&no=319940&pg=1",
};
const SUBJECTS = [
  { id: "excel", name: "Excel", label: "스프레드시트 실무", icon: Table2 },
  { id: "access", name: "Access", label: "데이터베이스 실무", icon: Database },
] as const;

export default function Practical() {
  const { unitId } = useParams();
  const [content, setContent] = useState<PracticalContent | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { startLearnSync(); }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    setError("");
    api<PracticalContent>("/api/practical", { signal: ctrl.signal })
      .then((data) => {
        if (ctrl.signal.aborted) return;
        if (data.version !== 1 || !data.units?.length) throw new Error("실습 문제를 불러오지 못했어요.");
        setContent(data);
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : "실습 문제를 불러오지 못했어요.");
      });
    return () => ctrl.abort();
  }, [attempt]);

  const unit = content?.units.find((item) => item.id === unitId);
  return (
    <main className="page practical">
      <Link className="practical-back" to={unitId ? "/practical" : "/"}><ChevronLeft size={16} />{unitId ? "실기 단원" : "CBT 홈"}</Link>
      {error ? <div className="practical-message" role="alert"><p>{error}</p><button className="btn" onClick={() => setAttempt(attempt + 1)}>다시 불러오기</button></div>
        : !content ? <p className="practical-status" role="status"><Loader2 size={18} className="spin" /> 실습 문제를 불러오는 중…</p>
        : !unitId ? <Overview content={content} />
        : unit ? <UnitPractice key={unit.id} unit={unit} tables={content.tables[unit.subject]} />
        : <p className="practical-message">해당 실습 단원을 찾을 수 없어요.</p>}
    </main>
  );
}

function Overview({ content }: { content: PracticalContent }) {
  const { practical } = useLearn();
  const [tab, setTab] = useState<Subject>("excel");
  const units = content.units.filter((unit) => unit.subject === tab);
  const total = units.reduce((n, unit) => n + unit.tasks.length, 0);
  const complete = units.reduce((n, unit) => n + unit.tasks.filter((task) => practical[task.id]).length, 0);
  return (
    <>
      <header className="practical-heading">
        <h1>컴활 1급 실기</h1>
        <p className="muted">공개 예제 유형을 바탕으로 만든 브라우저 실습입니다. 수식·SQL·VBA는 입력한 답안을 비교해 채점합니다.</p>
      </header>
      <div className="practical-subjects" role="group" aria-label="실기 과목">
        {SUBJECTS.map(({ id, name, label, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={id === tab} className="practical-subject" onClick={() => setTab(id)}>
            <Icon size={21} aria-hidden="true" /><span><b>{name}</b><small>{label}</small></span>
          </button>
        ))}
      </div>
      <section className="practical-catalog" aria-label="실기 단원 목록">
        <div className="practical-section-title"><h2>단원별 실습</h2><span className="num">{complete} / {total} 과제 완료</span></div>
        <div className="practical-units">
          {units.map((unit) => {
            const done = unit.tasks.filter((task) => practical[task.id]).length;
            return (
              <Link key={unit.id} className="practical-unit" to={`/practical/${unit.id}`}>
                <div className="practical-unit-head"><strong>{unit.title}</strong><span>{unit.points}점 영역</span></div>
                <p>{unit.topics}</p>
                <div className="practical-unit-foot"><span className="num">{done} / {unit.tasks.length} 완료</span><ArrowRight size={17} aria-hidden="true" /></div>
              </Link>
            );
          })}
        </div>
      </section>
      <footer className="practical-sources">
        <a href={SOURCES.example} target="_blank" rel="noreferrer">대한상공회의소 공개 예제 <ExternalLink size={13} /></a>
        <a href={SOURCES.criteria} target="_blank" rel="noreferrer">2024–2026 출제기준 <ExternalLink size={13} /></a>
      </footer>
    </>
  );
}

function UnitPractice({ unit, tables }: { unit: Unit; tables: Table[] }) {
  const [active, setActive] = useState(0);
  const { practical } = useLearn();
  const task = unit.tasks[active];
  return (
    <>
      <header className="practical-heading"><p className="practical-subtitle">{unit.subject === "excel" ? "Excel" : "Access"}</p><h1>{unit.title}</h1></header>
      <nav className="practical-tasks" aria-label="단원 과제">
        {unit.tasks.map((item, i) => (
          <button key={item.id} type="button" aria-pressed={active === i} onClick={() => setActive(i)}>
            {practical[item.id] && <CheckCircle2 size={15} aria-label="완료" />}{item.title}
          </button>
        ))}
      </nav>
      <TaskPractice key={task.id} task={task} tables={tables} excel={unit.subject === "excel"} onNext={active + 1 < unit.tasks.length ? () => setActive(active + 1) : undefined} />
    </>
  );
}

function DataTable({ table, excel }: { table: Table; excel?: boolean }) {
  return (
    <div className="practical-grid" tabIndex={0} role="region" aria-label={table.name}>
      <table>
        <caption>{table.name}</caption>
        <thead>
          {excel && <tr aria-hidden="true"><th />{table.columns.map((col, i) => <th key={col}>{String.fromCharCode(65 + i)}</th>)}</tr>}
          <tr>{excel && <th scope="row">1</th>}{table.columns.map((col) => <th key={col} scope="col">{col}</th>)}</tr>
        </thead>
        <tbody>{table.rows.map((row, i) => <tr key={i}>{excel && <th scope="row">{i + 2}</th>}{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function TaskPractice({ task, tables, excel, onNext }: { task: Task; tables: Table[]; excel: boolean; onNext?: () => void }) {
  const [values, setValues] = useState(task.fields.map(() => ""));
  const [results, setResults] = useState<boolean[] | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const [table, setTable] = useState(task.table);

  function submit() {
    const grades = task.fields.map((field, i) => gradeField(field, values[i]));
    const score = grades.filter(Boolean).length;
    setResults(grades);
    setShowAnswer(false);
    if (score === task.fields.length) update((s) => { s.practical[task.id] = true; });
  }

  const score = results?.filter(Boolean).length ?? 0;
  return (
    <div className="practical-workspace">
      <section className="practical-data" aria-label="실습 자료">
        <div className="practical-section-title"><h2>실습 자료</h2></div>
        <div className="practical-tasks" role="group" aria-label={excel ? "워크시트" : "테이블"}>
          {tables.map((source, i) => <button key={source.name} type="button" aria-pressed={i === table} onClick={() => setTable(i)}>{source.name}</button>)}
        </div>
        <DataTable table={tables[table]} excel={excel} />
        {task.result && results && (score === task.fields.length || showAnswer) && <DataTable table={task.result} />}
      </section>
      <section className="practical-task" aria-label="답안 작성">
        <header><h2>{task.title}</h2><p>{task.prompt}</p></header>
        <form onSubmit={(e) => { e.preventDefault(); submit(); }}>
          {task.fields.map((field, i) => {
            const value = values[i];
            const inputId = `${task.id}-${i}`;
            const change = (text: string) => {
              setValues((previous) => previous.map((input, j) => i === j ? text : input));
              setResults(null);
              setShowAnswer(false);
            };
            return (
              <div className="practical-field" key={inputId}>
                <label htmlFor={inputId}>{field.label}</label>
                {field.kind === "select" ? (
                  <select id={inputId} value={value} onChange={(e) => change(e.currentTarget.value)}>
                    <option value="">선택하세요</option>
                    {field.options?.map((option) => <option key={option}>{option}</option>)}
                  </select>
                ) : field.kind === "code" ? (
                  <textarea id={inputId} rows={3} spellCheck={false} maxLength={900} value={value} onChange={(e) => change(e.currentTarget.value)} />
                ) : (
                  <input id={inputId} className={field.kind === "expression" ? "practical-expression" : ""} autoComplete="off" spellCheck={false} maxLength={300} value={value} onChange={(e) => change(e.currentTarget.value)} />
                )}
                {results && <span className={results[i] ? "practical-correct" : "practical-incorrect"}>{results[i] ? "맞았어요" : value.trim() ? "다시 확인해 주세요" : "입력하지 않았어요"}</span>}
                {showAnswer && <div className="practical-solution"><code>{field.answers[0]}</code><p>{field.explain}</p></div>}
              </div>
            );
          })}
          {results && <p className="practical-status" role="status">{score === task.fields.length ? <CheckCircle2 size={17} /> : <CircleAlert size={17} />}<strong>{score}/{task.fields.length}개 맞았어요</strong></p>}
          <div className="practical-actions">
            <button className="btn primary" type="submit" disabled={!values.some((value) => value.trim())}>채점하기</button>
            {results && <button type="button" className="btn" aria-pressed={showAnswer} onClick={() => setShowAnswer(!showAnswer)}><Lightbulb size={16} />{showAnswer ? "풀이 닫기" : "모범 답안 보기"}</button>}
            {results && onNext && <button type="button" className="btn" onClick={onNext}>다음 과제 <ArrowRight size={16} /></button>}
          </div>
        </form>
      </section>
    </div>
  );
}
