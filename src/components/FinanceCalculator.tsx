"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

// Every Finance tab gets the calculator — it lives in the root layout so
// whatever's typed in it survives moving between these pages.
const FINANCE_PATHS = ["/expenses", "/day-to-day", "/travel", "/investments", "/savings", "/networth"];

const OPERATORS = ["+", "-", "*", "/"];

// ---- Expression evaluation (a tiny parser — never eval) ----

type Token = { kind: "num"; value: number } | { kind: "op"; value: string };

function tokenize(expr: string): Token[] | null {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (ch === " ") {
      i++;
    } else if (/[\d.]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[\d.]/.test(expr[j])) j++;
      const value = Number(expr.slice(i, j));
      if (!Number.isFinite(value)) return null;
      tokens.push({ kind: "num", value });
      i = j;
    } else if ("+-*/()".includes(ch)) {
      tokens.push({ kind: "op", value: ch });
      i++;
    } else {
      return null;
    }
  }
  return tokens;
}

/** Evaluates + − × ÷ with brackets and unary minus; null if the expression isn't complete or valid. */
function evaluate(expr: string): number | null {
  const parsed = tokenize(expr);
  if (!parsed || parsed.length === 0) return null;
  const tokens: Token[] = parsed;
  let pos = 0;
  const peek = () => tokens[pos];

  function parseExpression(): number | null {
    let left = parseTerm();
    while (left !== null && peek()?.kind === "op" && (peek().value === "+" || peek().value === "-")) {
      const op = tokens[pos++].value;
      const right = parseTerm();
      if (right === null) return null;
      left = op === "+" ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number | null {
    let left = parseFactor();
    while (left !== null && peek()?.kind === "op" && (peek().value === "*" || peek().value === "/")) {
      const op = tokens[pos++].value;
      const right = parseFactor();
      if (right === null) return null;
      left = op === "*" ? left * right : left / right;
    }
    return left;
  }

  function parseFactor(): number | null {
    const token = tokens[pos++];
    if (!token) return null;
    if (token.kind === "num") return token.value;
    if (token.value === "-") {
      const inner = parseFactor();
      return inner === null ? null : -inner;
    }
    if (token.value === "(") {
      const inner = parseExpression();
      if (inner === null || peek()?.value !== ")") return null;
      pos++;
      return inner;
    }
    return null;
  }

  const result = parseExpression();
  if (result === null || pos !== tokens.length || !Number.isFinite(result)) return null;
  return result;
}

// ---- Picking amounts off the page ----

// "AED 4,083", "-AED 87", "+GBP 1,234.50" — a currency code then a number.
const MONEY_PATTERN = /[A-Z]{3}\s*([\d,]+(?:\.\d+)?)/;
// A bare number on its own, e.g. a table cell showing just "4,083".
const BARE_NUMBER_PATTERN = /^[+\-−]?\s*([\d,]+(?:\.\d+)?)$/;

/** The amount shown in whatever was tapped, as a plain positive number, or null if it isn't an amount. */
function amountFromElement(el: Element): number | null {
  const text = (el.textContent ?? "").replace(/ /g, " ").trim();
  if (!text || text.length > 200) return null;
  const match = text.match(MONEY_PATTERN) ?? text.match(BARE_NUMBER_PATTERN);
  if (!match) return null;
  const value = Number(match[1].replace(/,/g, ""));
  return Number.isFinite(value) ? value : null;
}

function formatResult(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

/** Shows the expression with proper × ÷ − signs and thousands commas. */
function prettyExpression(expr: string): string {
  return expr
    .replace(/\d+(\.\d*)?/g, (n) => {
      const [whole, decimal] = n.split(".");
      return Number(whole).toLocaleString("en-US") + (decimal !== undefined ? `.${decimal}` : "");
    })
    .replace(/\*/g, " × ")
    .replace(/\//g, " ÷ ")
    .replace(/\+/g, " + ")
    .replace(/(\d|\))-/g, "$1 − ");
}

export default function FinanceCalculator() {
  const pathname = usePathname();
  const onFinancePage = FINANCE_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));

  const [open, setOpen] = useState(false);
  const [expr, setExpr] = useState("");
  // Right after "=", typing a digit starts fresh; an operator keeps going
  // from the answer.
  const [justEvaluated, setJustEvaluated] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  const press = useCallback(
    (key: string) => {
      setExpr((prev) => {
        if (key === "C") return "";
        if (key === "back") return justEvaluated ? "" : prev.slice(0, -1);
        if (key === "=") {
          const result = evaluate(prev);
          return result === null ? prev : String(Math.round(result * 100) / 100);
        }
        if (OPERATORS.includes(key)) {
          if (prev === "" && key !== "-") return prev;
          // Pressing a different operator straight after one swaps it.
          if (OPERATORS.includes(prev.slice(-1))) return prev.slice(0, -1) + key;
          return prev + key;
        }
        if (justEvaluated && /[\d.(]/.test(key)) return key;
        if (key === ".") {
          const lastNumber = prev.match(/[\d.]*$/)?.[0] ?? "";
          if (lastNumber.includes(".")) return prev;
        }
        return prev + key;
      });
      setJustEvaluated(key === "=");
    },
    [justEvaluated]
  );

  /** Drops a tapped amount in: replaces a number you were in the middle of, otherwise adds it after the operator. */
  const insertAmount = useCallback(
    (value: number) => {
      const text = String(Math.round(value * 100) / 100);
      setExpr((prev) => {
        if (justEvaluated || prev === "") return text;
        if (/[\d.]$/.test(prev)) return prev.replace(/[\d.]+$/, text);
        if (prev.endsWith(")")) return `${prev}*${text}`;
        return prev + text;
      });
      setJustEvaluated(false);
    },
    [justEvaluated]
  );

  // While open, tapping any amount on the page sends it to the calculator
  // instead of doing whatever that tap would normally do.
  useEffect(() => {
    if (!open || !onFinancePage) return;
    function onClick(e: MouseEvent) {
      const target = e.target as Element | null;
      if (!target || !(target instanceof Element)) return;
      if (panelRef.current?.contains(target) || toggleRef.current?.contains(target)) return;
      if (target.closest("input, textarea, select, [contenteditable='true'], button")) return;
      const value = amountFromElement(target);
      if (value === null) return;
      e.preventDefault();
      e.stopPropagation();
      insertAmount(value);
      // Brief yellow flash on what was picked.
      target.animate(
        [{ outline: "2px solid var(--color-post)" }, { outline: "2px solid transparent" }],
        { duration: 600 }
      );
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [open, onFinancePage, insertAmount]);

  // Keyboard typing, unless you're typing into one of the page's own fields.
  useEffect(() => {
    if (!open || !onFinancePage) return;
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as Element | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      const map: Record<string, string> = {
        Enter: "=",
        "=": "=",
        Backspace: "back",
        Escape: "C",
        x: "*",
        X: "*",
      };
      const key = map[e.key] ?? (/^[\d.+\-*/()]$/.test(e.key) ? e.key : null);
      if (!key) return;
      e.preventDefault();
      press(key);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onFinancePage, press]);

  if (!onFinancePage) return null;

  const preview = evaluate(expr);
  const keys: { label: string; key: string; tone?: "op" | "eq" | "fn" }[] = [
    { label: "C", key: "C", tone: "fn" },
    { label: "(", key: "(", tone: "fn" },
    { label: ")", key: ")", tone: "fn" },
    { label: "⌫", key: "back", tone: "fn" },
    { label: "7", key: "7" },
    { label: "8", key: "8" },
    { label: "9", key: "9" },
    { label: "÷", key: "/", tone: "op" },
    { label: "4", key: "4" },
    { label: "5", key: "5" },
    { label: "6", key: "6" },
    { label: "×", key: "*", tone: "op" },
    { label: "1", key: "1" },
    { label: "2", key: "2" },
    { label: "3", key: "3" },
    { label: "−", key: "-", tone: "op" },
    { label: "0", key: "0" },
    { label: ".", key: "." },
    { label: "=", key: "=", tone: "eq" },
    { label: "+", key: "+", tone: "op" },
  ];

  return (
    <>
      {!open && (
        <button
          ref={toggleRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open calculator"
          className="fixed bottom-5 right-5 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-post)] text-black shadow-lg active:scale-95 transition-transform"
        >
          <CalculatorIcon />
        </button>
      )}

      {open && (
        <div
          ref={panelRef}
          className="fixed bottom-4 right-4 z-40 w-[min(18rem,calc(100vw-2rem))] rounded-2xl border border-white/15 bg-[var(--color-surface-2)] p-3 shadow-2xl"
        >
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs text-[var(--color-fg-dim)]">Tap any amount on the page to add it</p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close calculator"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-white/5 border border-white/10 text-sm"
            >
              ✕
            </button>
          </div>

          <div className="rounded-xl bg-black/30 px-3 py-2 mb-2 text-right">
            <p className="min-h-5 text-sm text-[var(--color-fg-dim)] break-all">{prettyExpression(expr) || "0"}</p>
            <p className="font-display text-3xl leading-tight truncate">
              {preview !== null ? formatResult(preview) : expr ? "…" : "0"}
            </p>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {keys.map((k) => (
              <button
                key={k.label}
                type="button"
                onClick={() => press(k.key)}
                className="h-11 rounded-lg text-lg font-medium active:scale-95 transition-transform"
                style={{
                  background:
                    k.tone === "eq"
                      ? "var(--color-post)"
                      : k.tone === "op"
                        ? "rgba(255,216,74,0.15)"
                        : k.tone === "fn"
                          ? "rgba(255,255,255,0.08)"
                          : "rgba(255,255,255,0.04)",
                  color: k.tone === "eq" ? "#000" : k.tone === "op" ? "var(--color-post)" : undefined,
                }}
              >
                {k.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

function CalculatorIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="4" y="2" width="16" height="20" rx="2" />
      <line x1="8" y1="6" x2="16" y2="6" />
      <line x1="8" y1="11" x2="8" y2="11.01" />
      <line x1="12" y1="11" x2="12" y2="11.01" />
      <line x1="16" y1="11" x2="16" y2="11.01" />
      <line x1="8" y1="15" x2="8" y2="15.01" />
      <line x1="12" y1="15" x2="12" y2="15.01" />
      <line x1="16" y1="15" x2="16" y2="15.01" />
      <line x1="8" y1="19" x2="16" y2="19" />
    </svg>
  );
}
