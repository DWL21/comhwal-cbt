import { X } from "lucide-react";
import { useState } from "react";

const KEYS = ["7", "8", "9", "/", "4", "5", "6", "*", "1", "2", "3", "-", "0", ".", "C", "+"];

function evaluate(expr: string): string {
  if (!/^[\d+\-*/.() ]+$/.test(expr)) return "오류";
  try {
    // 사칙연산만 허용한 식을 계산
    const v = Function(`"use strict"; return (${expr})`)() as number;
    if (!Number.isFinite(v)) return "오류";
    return String(Math.round(v * 1e10) / 1e10);
  } catch {
    return "오류";
  }
}

export default function Calculator({ onClose }: { onClose: () => void }) {
  const [expr, setExpr] = useState("");
  const press = (k: string) => {
    if (k === "C") return setExpr("");
    if (k === "=") return setExpr((e) => (e ? evaluate(e) : e));
    setExpr((e) => (e === "오류" ? k : e + k));
  };
  return (
    <div className="calc" role="dialog" aria-label="계산기">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <strong style={{ fontSize: 13.5 }}>계산기</strong>
        <button className="btn ghost sm icon-btn" onClick={onClose} aria-label="계산기 닫기"><X size={16} /></button>
      </div>
      <div className="calc-screen num" aria-live="polite">{expr || "0"}</div>
      <div className="calc-keys">
        {KEYS.map((k) => (
          <button key={k} className={"/*-+".includes(k) ? "op" : ""} onClick={() => press(k)}>{k === "*" ? "×" : k === "/" ? "÷" : k}</button>
        ))}
        <button onClick={() => setExpr((e) => e.slice(0, -1))} aria-label="지우기">⌫</button>
        <button onClick={() => press("(")}>(</button>
        <button onClick={() => press(")")}>)</button>
        <button className="eq" onClick={() => press("=")}>=</button>
      </div>
    </div>
  );
}
