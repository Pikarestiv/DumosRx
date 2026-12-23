import { evaluateTokens, formatTokens, groupThousands, type CalcOperator, type CalcOutcome, type CalcToken } from "./calculator-math";

export type CalcKey =
  | "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "00"
  | "." | "%" | "=" | "AC" | "⌫" | CalcOperator;

export interface CalcHistoryEntry {
  expression: string;
  result: string;
}

export interface CalcState {
  tokens: CalcToken[];
  evaluatedExpression: string | null;
  error: string | null;
}

export const EMPTY_CALC: CalcState = { tokens: [], evaluatedExpression: null, error: null };

const MAX_DIGITS_PER_NUMBER = 12;
const OPERATORS: ReadonlySet<string> = new Set(["+", "-", "×", "÷"]);

export const DIVIDE_BY_ZERO_MESSAGE = "Can't divide by 0";
export const TOO_LARGE_MESSAGE = "Number too large";

function outcomeError(outcome: CalcOutcome): string | null {
  if (outcome.kind === "divide-by-zero") return DIVIDE_BY_ZERO_MESSAGE;
  if (outcome.kind === "too-large") return TOO_LARGE_MESSAGE;
  return null;
}

function digitCount(text: string): number {
  return text.replace(/[^0-9]/g, "").length;
}

function appendDigits(text: string, digits: string): string {
  let next = text;
  for (const digit of digits) {
    if (next === "0") next = digit;
    else if (next === "-0") next = `-${digit}`;
    else if (digitCount(next) < MAX_DIGITS_PER_NUMBER) next += digit;
  }
  return next;
}

function withLastNumber(tokens: CalcToken[], text: string): CalcToken[] {
  return [...tokens.slice(0, -1), { kind: "num", text, percent: false }];
}

function pressDigits(tokens: CalcToken[], digits: string): CalcToken[] {
  const last = tokens[tokens.length - 1];
  if (last?.kind === "num" && last.percent) {
    return [...tokens, { kind: "op", op: "×" }, { kind: "num", text: appendDigits("0", digits), percent: false }];
  }
  if (last?.kind === "num") return withLastNumber(tokens, appendDigits(last.text, digits));
  return [...tokens, { kind: "num", text: appendDigits("0", digits), percent: false }];
}

function pressDecimal(tokens: CalcToken[]): CalcToken[] {
  const last = tokens[tokens.length - 1];
  if (last?.kind === "num" && last.percent) return [...tokens, { kind: "op", op: "×" }, { kind: "num", text: "0.", percent: false }];
  if (last?.kind === "num") return last.text.includes(".") ? tokens : withLastNumber(tokens, `${last.text}.`);
  return [...tokens, { kind: "num", text: "0.", percent: false }];
}

function pressOperator(tokens: CalcToken[], op: CalcOperator): CalcToken[] {
  const last = tokens[tokens.length - 1];
  if (!last) return [{ kind: "num", text: "0", percent: false }, { kind: "op", op }];
  if (last.kind === "op") return [...tokens.slice(0, -1), { kind: "op", op }];
  return [...tokens, { kind: "op", op }];
}

function pressPercent(tokens: CalcToken[]): CalcToken[] {
  const last = tokens[tokens.length - 1];
  if (last?.kind !== "num" || last.percent) return tokens;
  return [...tokens.slice(0, -1), { ...last, percent: true }];
}

function pressBackspace(tokens: CalcToken[]): CalcToken[] {
  const last = tokens[tokens.length - 1];
  if (!last) return tokens;
  if (last.kind === "op") return tokens.slice(0, -1);
  if (last.percent) return [...tokens.slice(0, -1), { ...last, percent: false }];
  const text = last.text.slice(0, -1);
  return text === "" || text === "-" ? tokens.slice(0, -1) : withLastNumber(tokens, text);
}

export function pressKey(state: CalcState, key: CalcKey): { state: CalcState; saved?: CalcHistoryEntry } {
  if (key === "AC") return { state: EMPTY_CALC };
  const startsFresh = state.error !== null || (state.evaluatedExpression !== null && !OPERATORS.has(key) && key !== "%" && key !== "⌫");
  const tokens = startsFresh ? [] : state.tokens;

  if (key === "=") {
    const outcome = evaluateTokens(tokens);
    if (outcome.kind === "empty") return { state };
    const error = outcomeError(outcome);
    if (error) return { state: { tokens: [], evaluatedExpression: `${formatTokens(tokens)} =`, error } };
    if (outcome.kind !== "value") return { state };
    const expression = formatTokens(tokens.at(-1)?.kind === "op" ? tokens.slice(0, -1) : tokens);
    return {
      state: { tokens: [{ kind: "num", text: outcome.plain, percent: false }], evaluatedExpression: `${expression} =`, error: null },
      saved: { expression, result: outcome.plain },
    };
  }

  const next =
    key === "." ? pressDecimal(tokens)
    : key === "%" ? pressPercent(tokens)
    : key === "⌫" ? pressBackspace(tokens)
    : OPERATORS.has(key) ? pressOperator(tokens, key as CalcOperator)
    : pressDigits(tokens, key);
  return { state: { tokens: next, evaluatedExpression: null, error: null } };
}

const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

export function insertValue(state: CalcState, plain: string): CalcState {
  if (!PLAIN_NUMBER.test(plain)) return state;
  const last = state.tokens[state.tokens.length - 1];
  const value: CalcToken = { kind: "num", text: plain, percent: false };
  if (state.error === null && state.evaluatedExpression === null && last?.kind === "op") {
    return { ...state, tokens: [...state.tokens, value] };
  }
  return { tokens: [value], evaluatedExpression: null, error: null };
}

export function liveAnswer(state: CalcState): { text: string; error: boolean; plain: string | null } {
  if (state.error) return { text: state.error, error: true, plain: null };
  const outcome = evaluateTokens(state.tokens);
  if (outcome.kind === "value") return { text: groupThousands(outcome.plain), error: false, plain: outcome.plain };
  if (outcome.kind === "empty") return { text: "0", error: false, plain: null };
  return { text: outcomeError(outcome) ?? "0", error: true, plain: null };
}

export function expressionLine(state: CalcState): string {
  return state.evaluatedExpression ?? formatTokens(state.tokens);
}
