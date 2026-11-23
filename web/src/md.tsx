import { Fragment, type ReactNode } from "react";

/* 꼬리 질문 답변용 아주 작은 마크다운 (oracle 과 동일): 문단, "- "/"1. " 목록, `코드`, **굵게**, ``` 블록, "|" 표 */

export function Inline({ text }: { text: string }) {
  const out: ReactNode[] = [];
  // 굵게 안의 `코드`도 살린다
  const re = /(`[^`]+`|\*\*(?:[^*]|\*(?!\*))+\*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith("`")) out.push(<code key={i++}>{t.slice(1, -1)}</code>);
    else out.push(<b key={i++}><Inline text={t.slice(2, -2)} /></b>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out.map((x, k) => <Fragment key={k}>{x}</Fragment>)}</>;
}

export function Md({ src }: { src: string }) {
  const blocks: ReactNode[] = [];
  // ```sql 처럼 붙은 언어 이름은 버린다
  const parts = src.split(/```[\w+-]*\n?([\s\S]*?)```/g);
  parts.forEach((part, pi) => {
    if (pi % 2 === 1) {
      blocks.push(<pre key={`c${pi}`}>{part.replace(/\n$/, "")}</pre>);
      return;
    }
    part.split(/\n{2,}/).forEach((para, bi) => {
      const lines = para.split("\n").filter((l) => l.trim() !== "");
      if (!lines.length) return;
      const key = `${pi}-${bi}`;
      if (lines.every((l) => l.trim().startsWith("|"))) {
        const rows = lines
          .filter((l) => !/^\|\s*-/.test(l.trim()))
          .map((l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
        const [head, ...body] = rows;
        blocks.push(
          <div className="tw" key={key}>
            <table>
              <thead><tr>{head.map((c, i) => <th key={i}><Inline text={c} /></th>)}</tr></thead>
              <tbody>{body.map((r, ri) => <tr key={ri}>{r.map((c, i) => <td key={i}><Inline text={c} /></td>)}</tr>)}</tbody>
            </table>
          </div>,
        );
      } else {
        // 글 줄과 목록 줄이 섞여 있으면 연속된 묶음별로 나눈다. 들여쓴 줄은 앞 항목의 이어지는 줄.
        type Seg = { list: false; lines: string[] } | { list: true; ordered: boolean; items: string[][] };
        const segs: Seg[] = [];
        for (const l of lines) {
          const li = /^(- |\d+\. )/.test(l);
          const cont = /^\s{2,}\S/.test(l);
          const top = segs[segs.length - 1];
          if (li) {
            if (top?.list) top.items.push([l.replace(/^(- |\d+\. )/, "")]);
            else segs.push({ list: true, ordered: /^\d+\. /.test(l), items: [[l.replace(/^(- |\d+\. )/, "")]] });
          } else if (cont && top?.list) top.items[top.items.length - 1].push(l.trim());
          else if (top && !top.list) top.lines.push(l);
          else segs.push({ list: false, lines: [l] });
        }
        segs.forEach((s, si) => {
          const k = `${key}-${si}`;
          if (s.list) {
            const items = s.items.map((it, i) => (
              <li key={i}>{it.map((t, j) => <Fragment key={j}>{j > 0 && <br />}<Inline text={t} /></Fragment>)}</li>
            ));
            blocks.push(s.ordered ? <ol key={k}>{items}</ol> : <ul key={k}>{items}</ul>);
          } else {
            blocks.push(
              <p key={k}>{s.lines.map((l, i) => <Fragment key={i}>{i > 0 && <br />}<Inline text={l} /></Fragment>)}</p>,
            );
          }
        });
      }
    });
  });
  return <div className="md">{blocks}</div>;
}
