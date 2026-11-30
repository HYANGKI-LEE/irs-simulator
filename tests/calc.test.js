// 엑셀 Main(Simulator) 캐시값(2026-11-30 기준)과 같은지 확인.  실행: node --test tests/
const test = require("node:test");
const assert = require("node:assert");
const C = require("../js/calc.js");

const meetings = C.DEFAULT_MEETINGS.map(([d, r]) => ({ date: C.ymd(d), rate: r }));
const base = (o = {}) => Object.assign({
  start: C.ymd("2026-11-30"), tenorYears: 1, fixedRate: 3.69, side: "Receive", notionalEok: 100,
  lastCd: 3.4, spreadMode: "Constant", spread: 0.14, spreadBase: 0.35, spreadStepBp: 0,
}, o);
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-4, `${a} != ${b}`);

test("지급일이 엑셀 EDATE 체인과 같음", () => {
  assert.deepStrictEqual(C.paymentDates(C.ymd("2026-11-30"), 1).map(C.iso),
    ["2027-02-28", "2027-05-28", "2027-08-28", "2027-11-28"]);
});

test("1Y Receive 3.69 / 100억 — 엑셀 값과 일치", () => {
  const rows = C.cashflows(base(), meetings);
  [90986301.36986302, 89975342.46575342, 93008219.1780822, 93008219.1780822].forEach((v, i) => close(rows[i].fixed, v));
  [83835616.43835616, 88756164.38356166, 98049315.06849314, 98049315.06849314].forEach((v, i) => close(rows[i].float, v));
  const s = C.summary(base(), rows);
  close(s.total, -1712328.767123267);
  close(s.ret, -0.0001712328767123267);
});

test("Pay는 부호만 반대", () => {
  const r = C.summary(base(), C.cashflows(base(), meetings)).total;
  const p = C.summary(base({ side: "Pay" }), C.cashflows(base({ side: "Pay" }), meetings)).total;
  close(p, -r);
});

test("만기 5년이면 20구간 모두 계산", () => {
  assert.strictEqual(C.cashflows(base({ tenorYears: 5 }), meetings).length, 20);
});

test("손익분기 금리에서 Total = 0, 1bp 손익 = 명목×연수×1bp", () => {
  const be = C.breakeven(base(), meetings);
  const at = C.summary(base({ fixedRate: be.rate }), C.cashflows(base({ fixedRate: be.rate }), meetings)).total;
  close(at, 0);
  // 3.69에서 -1,712,329원 → 손익분기는 3.69보다 높아야 함
  assert.ok(be.rate > 3.69);
  close(be.bp1 * (be.rate - 3.69) * 100, 1712328.767123267);
  const beP = C.breakeven(base({ side: "Pay" }), meetings);
  close(beP.rate, be.rate);
});

test("기본 시나리오: 엑셀 경로 열은 엑셀 기본값과 같음", () => {
  const S = C.DEFAULT_SCENARIOS;
  S.rates.forEach((row, i) => assert.strictEqual(row[3], C.DEFAULT_MEETINGS[i][1]));
  const iJan = S.dates.indexOf("2027-01-28"), iApr = S.dates.indexOf("2027-04-22");
  assert.deepStrictEqual(S.rates[iJan], [3.25, 3.5, 3.5, 3.25]);
  assert.deepStrictEqual(S.rates[iApr], [3.25, 3.5, 3.75, 3.5]);
});

test("시나리오 표: 인상할수록 Receive 손익분기 금리 상승", () => {
  const S = C.DEFAULT_SCENARIOS;
  const scen = S.names.map((n, j) => ({ name: n, meetings: S.dates.map((d, i) => ({ date: C.ymd(d), rate: S.rates[i][j] })) }));
  const t = C.rateScenarioTable(base(), scen, [0.12, 0.2], "breakeven");
  assert.ok(t[0][0] < t[1][0] && t[1][0] < t[2][0]);   // 동결 < 1월 < 1·4월
  assert.ok(t[0][0] < t[0][1]);                         // 스프레드 클수록 상승
  const tot = C.rateScenarioTable(base(), scen, [0.14], "total");
  close(tot[3][0], -1712328.767123267);                 // 엑셀 경로 + 0.14 = 엑셀 결과
});

test("전일 값 찾기", () => {
  const s = { d: ["2026-11-27", "2026-11-28", "2026-11-29"], v: [3.39, 3.4, 3.41] };
  assert.strictEqual(C.valueBefore(s, C.ymd("2026-11-30")).value, 3.41);
  assert.strictEqual(C.valueBefore(s, C.ymd("2026-11-29")).value, 3.4);
});
