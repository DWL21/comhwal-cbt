export type Subject = "excel" | "access";
export type Table = { name: string; columns: string[]; rows: (string | number)[][] };
export type Field = { label: string; kind: "text" | "select" | "expression" | "code"; answers: string[]; explain: string; options?: string[] };
export type Task = { id: string; title: string; prompt: string; table: number; fields: Field[]; result?: Table };
export type Unit = { id: string; subject: Subject; title: string; points: number; topics: string; tasks: Task[] };
export type PracticalContent = { version: 1; tables: Record<Subject, Table[]>; units: Unit[] };

function normalize(field: Field, value: string) {
  const text = value.trim();
  if (field.kind === "code" || field.kind === "expression") {
    // 문자열 리터럴과 인용된 식별자 안의 공백·대소문자는 보존한다.
    const tokens = text.replace(/;$/, "").match(/"(?:[^"]|"")*"|'(?:[^']|'')*'|\[[^\]]*\]|[\p{L}\p{N}_$]+|[^\s]/gu) ?? [];
    return tokens.map((token) => /^["'\[]/.test(token) ? token : token.toUpperCase()).join("\u001f");
  }
  return text.normalize("NFC").replace(/\s+/g, " ").toLocaleLowerCase("ko-KR");
}

export const gradeField = (field: Field, input: string) =>
  Boolean(input.trim()) && field.answers.some((answer) => normalize(field, answer) === normalize(field, input));
