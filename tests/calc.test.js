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

test("전일 값 찾기", () => {
  const s = { d: ["2026-11-27", "2026-11-28", "2026-11-29"], v: [3.39, 3.4, 3.41] };
  assert.strictEqual(C.valueBefore(s, C.ymd("2026-11-30")).value, 3.41);
  assert.strictEqual(C.valueBefore(s, C.ymd("2026-11-29")).value, 3.4);
});
