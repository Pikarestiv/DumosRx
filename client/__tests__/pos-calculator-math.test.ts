import { describe, expect, it } from "vitest";
import {
  EMPTY_CALC,
  DIVIDE_BY_ZERO_MESSAGE,
  TOO_LARGE_MESSAGE,
  expressionLine,
  insertValue,
  liveAnswer,
  pressKey,
  type CalcHistoryEntry,
  type CalcKey,
  type CalcState,
} from "@/lib/pos/calculator/calculator-input";
import { plainFromAmount } from "@/lib/pos/calculator/calculator-math";

function run(keys: CalcKey[], from: CalcState = EMPTY_CALC) {
  let state = from;
  const saved: CalcHistoryEntry[] = [];
  for (const key of keys) {
    const result = pressKey(state, key);
    state = result.state;
    if (result.saved) saved.push(result.saved);
  }
  return { state, saved, answer: liveAnswer(state) };
}

describe("POS calculator arithmetic", () => {
  it.each<[string, CalcKey[], string]>([
    ["subtracts a percent of the running total", ["7", "2", "5", "0", "-", "1", "0", "%"], "6,525"],
    ["adds a fractional percent of the running total", ["7", "2", "5", "0", "+", "7", ".", "5", "%"], "7,793.75"],
    ["applies multiplication before addition", ["2", "+", "3", "×", "4"], "14"],
    ["adds 0.1 and 0.2 without float drift", ["0", ".", "1", "+", "0", ".", "2"], "0.3"],
    ["treats a percent factor as a fraction in multiplication", ["5", "0", "%", "×", "8"], "4"],
    ["inserts a multiply when a digit follows a percent", ["9", "%", "5"], "0.45"],
    ["appends 00 and 0 to the current number", ["2", "5", "00", "0", "+", "5"], "25,005"],
    ["replaces a repeated operator with the latest one", ["5", "+", "-", "2"], "3"],
    ["ignores a trailing operator in the live answer", ["1", "2", "×"], "12"],
    ["keeps exact kobo precision on large naira sums", ["9", "9", "9", "9", "9", "9", "9", "9", "9", ".", "9", "9", "+", "0", ".", "0", "1"], "1,000,000,000"],
    ["rounds a repeating division to 12 significant digits", ["1", "0", "÷", "3"], "3.33333333333"],
    ["shows a negative result", ["3", "-", "1", "0"], "-7"],
  ])("%s", (_label, keys, expected) => {
    const { answer } = run(keys);
    expect(answer).toMatchObject({ text: expected, error: false });
  });

  it("continues from the answer when an operator follows equals", () => {
    const { answer, saved } = run(["5", "+", "1", "=", "+", "4"]);
    expect(answer.text).toBe("10");
    expect(saved).toEqual([{ expression: "5 + 1", result: "6" }]);
  });

  it("starts a new calculation when a digit follows equals", () => {
    const { state, answer } = run(["5", "+", "1", "=", "9"]);
    expect(answer.text).toBe("9");
    expect(expressionLine(state)).toBe("9");
  });

  it("reports division by zero safely and keeps it out of history", () => {
    const { answer, saved, state } = run(["1", "0", "÷", "0", "="]);
    expect(answer).toEqual({ text: DIVIDE_BY_ZERO_MESSAGE, error: true, plain: null });
    expect(saved).toEqual([]);
    expect(run(["7"], state).answer.text).toBe("7");
  });

  it("shows the divide-by-zero message live before equals", () => {
    expect(run(["8", "÷", "0"]).answer).toMatchObject({ text: DIVIDE_BY_ZERO_MESSAGE, error: true });
  });

  it("refuses a result too large to show instead of printing an exponent", () => {
    const twelveNines: CalcKey[] = Array(12).fill("9");
    const { answer } = run([...twelveNines, "×", ...twelveNines]);
    expect(answer).toMatchObject({ text: TOO_LARGE_MESSAGE, error: true, plain: null });
  });

  it("shows 0 and saves nothing for an empty calculation", () => {
    const { answer, saved } = run(["="]);
    expect(answer).toEqual({ text: "0", error: false, plain: null });
    expect(saved).toEqual([]);
  });
});

describe("POS calculator input rules", () => {
  it("caps each number at 12 digits", () => {
    const { state } = run(Array<CalcKey>(15).fill("7"));
    expect(expressionLine(state)).toBe("777,777,777,777");
  });

  it("allows only one decimal point per number", () => {
    expect(expressionLine(run(["1", ".", "5", "."]).state)).toBe("1.5");
  });

  it("drops leading zeros", () => {
    expect(expressionLine(run(["0", "0", "00", "7"]).state)).toBe("7");
  });

  it("starts a bare decimal point at 0.", () => {
    expect(expressionLine(run([".", "5"]).state)).toBe("0.5");
  });

  it("backspace removes a percent, then digits, then operators", () => {
    expect(expressionLine(run(["1", "2", "+", "5", "%", "⌫"]).state)).toBe("12 + 5");
    expect(expressionLine(run(["1", "2", "+", "⌫", "⌫"]).state)).toBe("1");
  });

  it("AC clears everything", () => {
    expect(run(["4", "+", "4", "AC"]).state).toEqual(EMPTY_CALC);
  });

  it("insertValue appends after an operator and replaces otherwise", () => {
    expect(liveAnswer(insertValue(run(["1", "0", "0", "+"]).state, "7250")).text).toBe("7,350");
    expect(liveAnswer(insertValue(run(["1", "0", "0"]).state, "7250")).text).toBe("7,250");
    expect(liveAnswer(insertValue(run(["1", "÷", "0", "="]).state, "7250")).text).toBe("7,250");
  });
});

describe("POS calculator values from outside the keypad", () => {
  it.each<[number, string]>([
    [7250, "7250"],
    [7250.5, "7250.5"],
    [0.1 + 0.2, "0.3"],
    [0, "0"],
    [Number.NaN, "0"],
    [Number.POSITIVE_INFINITY, "0"],
    [1e21, "0"],
  ])("turns the cart total %s into %s", (amount, plain) => {
    expect(plainFromAmount(amount)).toBe(plain);
  });

  it.each(["", "1e21", "₦7,250", "12abc", "NaN"])("refuses to insert %j", (text) => {
    const before = run(["4", "+"]).state;
    expect(insertValue(before, text)).toBe(before);
  });
});
