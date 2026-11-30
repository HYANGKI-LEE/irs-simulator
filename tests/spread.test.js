// 스프레드 포지션 진입 계산 회귀 테스트 (과거 사이클 값은 데이터가 쌓여도 바뀌지 않음).
// 실행: node --test tests/calc.test.js tests/spread.test.js
const test = require("node:test");
const assert = require("node:assert");
const S = require("../js/spread.js");
const H = require("../data/history.json");

const close = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const run = (l, s, hike, cut) => {
  const sp = S.spreadSeries(H, l, s);
  const e = S.findEntry(H, sp, hike, cut);
  return { sp, e, rows: e ? S.monthly(H, e.date, l, s) : [] };
};

test("한 단계 짧은 만기", () => {
  assert.strictEqual(S.prevTenor("3Y"), "2Y");
  assert.strictEqual(S.prevTenor("2Y"), "18M");
  assert.strictEqual(S.prevTenor("1Y"), "9M");
  assert.strictEqual(S.prevTenor("10Y"), "9Y");
});

test("2010 사이클 3Y-1Y: 진입일·DV01·월말 누적·12M 분해", () => {
  const { sp, e, rows } = run("3Y", "1Y", "2010-07-09", "2012-07-12");
  assert.strictEqual(e.date, "2011-08-05");
  assert.strictEqual(e.spread, -1.75);
  const p = S.pnlEok(rows, 200);
  close(p.shortNotional, 578.7957806181214);
  close(p.bp1, 565.6983823547255);
  close(p.cumEok[0], 0.484356495440498);
  close(p.cumEok[11], 1.8543422339058706);
  close(p.spread, 0.650553139707933);
  close(p.carry, 0.22530992340938516);
  close(p.carryR, -0.28667177978090896);
  close(p.carryP, 0.5119817031902939);
  close(p.roll, 0.9784791707885524);
  close(p.min, 0.19537944498532697);
  assert.deepStrictEqual(S.spreadPnl(H, sp, e).slice(0, 3), [7.75, 7.25, 3.5]);
});

test("2021 사이클 10Y-3Y", () => {
  const { e, rows } = run("10Y", "3Y", "2021-08-26", "2024-10-11");
  assert.strictEqual(e.date, "2021-10-28");
  const p = S.pnlEok(rows, 200);
  close(p.cumEok[11], -1.556553838239417);
  close(p.max, 0.9778545227845133);
});

test("2010 사이클 10Y-3Y는 역전 없음", () => {
  assert.strictEqual(run("10Y", "3Y", "2010-07-09", "2012-07-12").e, null);
});

test("손익 = 스프레드 변화 + 캐리 + 롤다운", () => {
  const { rows } = run("2Y", "1Y", "2017-11-30", "2019-07-18");
  const p = S.pnlEok(rows, 200);
  close(p.spread + p.carry + p.roll, p.cumEok[p.cumEok.length - 1]);
});
