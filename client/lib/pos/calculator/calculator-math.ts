export type CalcOperator = "+" | "-" | "×" | "÷";

export type CalcToken =
  | { kind: "num"; text: string; percent: boolean }
  | { kind: "op"; op: CalcOperator };

export type CalcOutcome =
  | { kind: "empty" }
  | { kind: "value"; plain: string }
  | { kind: "divide-by-zero" }
  | { kind: "too-large" };

interface Rational {
  n: bigint;
  d: bigint;
}

const SIGNIFICANT_DIGITS = 12;
const FRACTION_SCALE = 30;
const MAX_INTEGER_DIGITS = 18;
const ZERO = BigInt(0);
const ONE = BigInt(1);
const HUNDRED: Rational = { n: BigInt(100), d: ONE };

function pow10(exponent: number): bigint {
  return BigInt(`1${"0".repeat(exponent)}`);
}

class DivideByZero extends Error {}

function abs(v: bigint): bigint {
  return v < ZERO ? -v : v;
}

function gcd(a: bigint, b: bigint): bigint {
  let x = abs(a);
  let y = abs(b);
  while (y !== ZERO) [x, y] = [y, x % y];
  return x === ZERO ? ONE : x;
}

function make(n: bigint, d: bigint): Rational {
  if (d === ZERO) throw new DivideByZero();
  const sign = d < ZERO ? -ONE : ONE;
  const g = gcd(n, d);
  return { n: (sign * n) / g, d: (sign * d) / g };
}

const add = (a: Rational, b: Rational) => make(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a: Rational, b: Rational) => make(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a: Rational, b: Rational) => make(a.n * b.n, a.d * b.d);
const div = (a: Rational, b: Rational) => make(a.n * b.d, a.d * b.n);

function parseDecimal(text: string): Rational {
  const negative = text.startsWith("-");
  const [whole, fraction = ""] = (negative ? text.slice(1) : text).split(".");
  const digits = `${whole || "0"}${fraction}`;
  const n = BigInt(digits) * (negative ? -ONE : ONE);
  return make(n, pow10(fraction.length));
}

function factorValue(token: Extract<CalcToken, { kind: "num" }>): Rational {
  const value = parseDecimal(token.text);
  return token.percent ? div(value, HUNDRED) : value;
}

function evaluateTerm(tokens: CalcToken[]): Rational {
  let value = factorValue(tokens[0] as Extract<CalcToken, { kind: "num" }>);
  for (let i = 1; i + 1 < tokens.length; i += 2) {
    const op = (tokens[i] as Extract<CalcToken, { kind: "op" }>).op;
    const right = factorValue(tokens[i + 1] as Extract<CalcToken, { kind: "num" }>);
    value = op === "×" ? mul(value, right) : div(value, right);
  }
  return value;
}

function splitTerms(tokens: CalcToken[]): { sign: "+" | "-"; tokens: CalcToken[] }[] {
  const terms: { sign: "+" | "-"; tokens: CalcToken[] }[] = [{ sign: "+", tokens: [] }];
  for (const token of tokens) {
    if (token.kind === "op" && (token.op === "+" || token.op === "-")) {
      terms.push({ sign: token.op, tokens: [] });
    } else {
      terms[terms.length - 1].tokens.push(token);
    }
  }
  return terms;
}

function evaluateRational(tokens: CalcToken[]): Rational {
  let total: Rational | null = null;
  for (const term of splitTerms(tokens)) {
    const only = term.tokens[0];
    let value: Rational;
    if (total !== null && term.tokens.length === 1 && only.kind === "num" && only.percent) {
      value = mul(total, factorValue(only));
    } else {
      value = evaluateTerm(term.tokens);
    }
    total = total === null ? value : term.sign === "+" ? add(total, value) : sub(total, value);
  }
  return total ?? make(ZERO, ONE);
}

function toPlain(value: Rational): string {
  const negative = value.n < ZERO;
  const scaled = (abs(value.n) * pow10(FRACTION_SCALE)) / value.d;
  const digits = scaled.toString().padStart(FRACTION_SCALE + 1, "0");
  const firstSignificant = digits.search(/[1-9]/);
  if (firstSignificant === -1) return "0";
  const cut = firstSignificant + SIGNIFICANT_DIGITS;
  let rounded = BigInt(digits.slice(0, Math.min(cut, digits.length)).padEnd(digits.length, "0"));
  if (cut < digits.length && Number(digits[cut]) >= 5) rounded += pow10(digits.length - cut);
  const text = rounded.toString().padStart(FRACTION_SCALE + 1, "0");
  const whole = text.slice(0, -FRACTION_SCALE).replace(/^0+(?=\d)/, "");
  const fraction = text.slice(-FRACTION_SCALE).replace(/0+$/, "");
  const plain = fraction ? `${whole}.${fraction}` : whole;
  return negative && plain !== "0" ? `-${plain}` : plain;
}

export function evaluateTokens(tokens: CalcToken[]): CalcOutcome {
  const trimmed = tokens[tokens.length - 1]?.kind === "op" ? tokens.slice(0, -1) : tokens;
  if (trimmed.length === 0) return { kind: "empty" };
  try {
    const plain = toPlain(evaluateRational(trimmed));
    if (plain.replace("-", "").split(".")[0].length > MAX_INTEGER_DIGITS) return { kind: "too-large" };
    return { kind: "value", plain };
  } catch (error) {
    if (error instanceof DivideByZero) return { kind: "divide-by-zero" };
    throw error;
  }
}

export function groupThousands(plain: string): string {
  const negative = plain.startsWith("-");
  const [whole, fraction] = (negative ? plain.slice(1) : plain).split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "-" : ""}${grouped}${fraction !== undefined ? `.${fraction}` : ""}`;
}

export function formatTokens(tokens: CalcToken[]): string {
  return tokens
    .map((t) => (t.kind === "op" ? (t.op === "-" ? "−" : t.op) : `${groupThousands(t.text)}${t.percent ? "%" : ""}`))
    .join(" ");
}

export function plainFromAmount(amount: number): string {
  if (!Number.isFinite(amount) || Math.abs(amount) >= 1e18) return "0";
  return amount.toFixed(2).replace(/\.?0+$/, "");
}
