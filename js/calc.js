// IRS 예상 현금흐름 계산 (CD 91일물 3개월 리셋, ACT/365)
//
// - 지급일: 시작일에서 3개월씩 이어 붙임 (직전 지급일 + 3개월 → 11/30 시작이면 2/28, 5/28, …).
//   만기일(시작일 + 만기×12개월) 이하만. 휴일 조정 없음.
// - Fixed = IRS금리 × 일수/365 × 명목
// - Float = 1구간은 '전일 CD 금리', 2구간부터 (직전 지급일 기준 예상 기준금리 + CD-기준금리) × 일수/365 × 명목
// - 예상 기준금리 = 그 날짜 이전(포함) 가장 최근 금통위 금리
// - Receive: Inflow=Fixed, Outflow=Float / Pay: 반대.  Total = Inflow − Outflow
// 날짜는 모두 UTC 자정 Date로 다룬다(시간대 오차 방지).

(function (root) {
  const EOK = 100000000;
  const DAY = 86400000;

  function ymd(s) {             // "2026-11-30" → Date(UTC)
    const [y, m, d] = s.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  function iso(d) { return d.toISOString().slice(0, 10); }

  function edate(d, months) {
    const y = d.getUTCFullYear(), m = d.getUTCMonth() + months, day = d.getUTCDate();
    const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m, Math.min(day, last)));
  }

  function daysBetween(a, b) { return Math.round((b - a) / DAY); }

  function policyRateOn(d, meetings) {
    const ms = meetings.slice().sort((a, b) => a.date - b.date);
    if (!ms.length) throw new Error("금통위 일정이 비어 있어요.");
    let r = ms[0].rate;
    for (const m of ms) { if (m.date <= d) r = m.rate; else break; }
    return r;
  }

  function paymentDates(start, tenorYears) {
    const maturity = edate(start, Math.round(tenorYears * 12));
    const out = [];
    let d = start;
    for (;;) {
      d = edate(d, 3);
      if (d > maturity) break;
      out.push(d);
    }
    return out;
  }

  // k = 1부터
  function spreadFor(inp, k) {
    return inp.spreadMode === "Constant" ? inp.spread : inp.spreadBase + (inp.spreadStepBp / 100) * k;
  }

  function cashflows(inp, meetings) {
    const notional = inp.notionalEok * EOK;
    const rows = [];
    let prev = inp.start;
    paymentDates(inp.start, inp.tenorYears).forEach((pay, i) => {
      const k = i + 1;
      const days = daysBetween(prev, pay);
      const sp = spreadFor(inp, k);
      const base = k === 1 ? null : policyRateOn(prev, meetings);
      const floatRate = k === 1 ? inp.lastCd : base + sp;
      const fixed = (inp.fixedRate / 100) * days / 365 * notional;
      const flt = (floatRate / 100) * days / 365 * notional;
      const pay_ = inp.side === "Pay";
      const inflow = pay_ ? flt : fixed, outflow = pay_ ? fixed : flt;
      rows.push({ k, start: prev, pay, days, base, spreadCalc: inp.spreadBase + (inp.spreadStepBp / 100) * k,
                  spread: k === 1 ? null : sp, floatRate, fixed, float: flt, inflow, outflow, net: inflow - outflow });
      prev = pay;
    });
    return rows;
  }

  function summary(inp, rows) {
    const total = rows.reduce((s, r) => s + r.net, 0);
    const notional = inp.notionalEok * EOK;
    return { total, ret: notional ? total / notional : 0 };
  }

  // 정렬된 일별 시계열 {d:[iso], v:[num]}에서 date '전날까지' 가장 최근 값
  function valueBefore(series, d) {
    const key = iso(d);
    let lo = 0, hi = series.d.length - 1, ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (series.d[mid] < key) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans < 0 ? null : { date: series.d[ans], value: series.v[ans] };
  }
  function valueOnOrBefore(series, d) {
    return valueBefore(series, new Date(d.getTime() + DAY));
  }

  // 손익분기 IRS 금리: Total Flow는 IRS금리에 정비례(1차식)하므로 두 점으로 0이 되는 금리를 구한다.
  // Receive면 이 금리보다 높게, Pay면 낮게 진입해야 이익. bp1 = IRS금리 1bp당 Total 변화(원, Receive 기준 +).
  function breakeven(inp, meetings) {
    const t = f => { const x = Object.assign({}, inp, { fixedRate: f }); return summary(x, cashflows(x, meetings)).total; };
    const t0 = t(0), slope = t(1) - t0;
    if (!slope) return { rate: null, bp1: 0 };
    return { rate: -t0 / slope, bp1: Math.abs(slope) / 100 };
  }

  // 기준금리 시나리오 × CD-기준금리 표. mode: "breakeven" | "total"
  // scenarios: [{name, meetings:[{date, rate}]}]
  function rateScenarioTable(inp, scenarios, spreads, mode) {
    return scenarios.map(sc => spreads.map(sp => {
      const x = Object.assign({}, inp, { spreadMode: "Constant", spread: sp });
      if (!sc.meetings.length) return null;
      return mode === "total" ? summary(x, cashflows(x, sc.meetings)).total : breakeven(x, sc.meetings).rate;
    }));
  }

  // 기본 기준금리 시나리오. 지난 회의는 실제 기준금리(모든 시나리오 공통), 이후는 시나리오별.
  const MEETINGS = [
    ["2026-04-10", 2.5], ["2026-05-28", 2.5], ["2026-07-16", 2.75], ["2026-08-27", 3.0],
    ["2026-10-22", 3.0], ["2026-11-26", 3.25], ["2027-01-28"], ["2027-02-25"],
    ["2027-04-22"], ["2027-05-20"], ["2027-07-29"], ["2027-08-26"],
  ];
  const DEFAULT_SCENARIOS = {
    names: ["동결", "1월 인상", "1·4월 인상"],
    dates: MEETINGS.map(m => m[0]),
    rates: MEETINGS.map(([d, r]) => {
      if (r !== undefined) return [r, r, r];
      const jan = d >= "2027-01-28" ? 3.5 : 3.25;
      const janApr = d >= "2027-04-22" ? 3.75 : jan;
      return [3.25, jan, janApr];
    }),
  };

  const api = { EOK, ymd, iso, edate, policyRateOn, paymentDates, cashflows, summary,
                breakeven, rateScenarioTable, valueBefore, valueOnOrBefore, DEFAULT_SCENARIOS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.IRSCalc = api;
})(this);
