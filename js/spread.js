// 스프레드 포지션 진입 (플래트너: 장기 receive + 단기 pay, DV01 중립) 백테스트 계산.
//
// 데이터 H = data/history.json  {d:[평일 iso], cd:[], base:[], irs:{"1Y":[], "3Y":[], …}}
// 날짜 조회는 "그 날짜 이전(포함) 가장 최근 평일 값" (휴일이면 직전 거래일).
//
// 진입일: 첫 인상일 이후 스프레드(장기−단기, bp)가 처음 기준값(기본 0bp) 미만으로 마감한 날.
//         첫 인하일이 있고 그 이후라면 '역전 없음'.
// 월별 재평가 (매월 DV01 1:1로 다시 맞춤, bp/장기 DV01 1단위):
//   F,G,H = 시작일 장기·단기 금리, CD / I,K = 종료일 같은 만기 금리 / J,L = 종료일 한 단계 짧은 만기 금리
//   M,N = 1개월 줄어든 잔존만기 금리 (두 만기 사이 직선 보간)
//   O,P = 장기·단기 DV01(연금계수, 분기복리) / Q,R = 잔존만기 DV01
//   총손익 S = 100·((F−M)·Q/O − (G−N)·R/P) + 100/12·((F−H)/O − (G−H)/P)
//   스프레드 변화 T = 100·((F−I) − (G−K)),  캐리 U = 100/12·((F−H)/O − (G−H)/P),  롤다운 V = S − T − U
// 억원 환산: 1bp 손익(만원) = 장기 명목(억) × 진입월 장기 DV01, 단기 pay 명목 = 장기 명목 × O₁/P₁
(function (root) {
  const C = (typeof module !== "undefined" && module.exports) ? require("./calc.js") : root.IRSCalc;

  const TENOR_YEARS = { "6M": 0.5, "9M": 0.75, "1Y": 1, "18M": 1.5, "2Y": 2, "3Y": 3, "4Y": 4, "5Y": 5,
                        "6Y": 6, "7Y": 7, "8Y": 8, "9Y": 9, "10Y": 10 };
  const TENORS = Object.keys(TENOR_YEARS);

  function prevTenor(t) {
    const y = TENOR_YEARS[t];
    let best = null;
    for (const k of TENORS) if (TENOR_YEARS[k] < y && (!best || TENOR_YEARS[k] > TENOR_YEARS[best])) best = k;
    return best;
  }

  // 정렬된 iso 배열에서 key 이하 마지막 인덱스 (없으면 -1)
  function idxLE(dates, key) {
    let lo = 0, hi = dates.length - 1, ans = -1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (dates[m] <= key) { ans = m; lo = m + 1; } else hi = m - 1; }
    return ans;
  }
  function valLE(H, arr, key) {
    for (let i = idxLE(H.d, key); i >= 0; i--) if (arr[i] != null) return arr[i];
    return null;
  }
  const r4 = x => Math.round(x * 1e4) / 1e4;

  function spreadSeries(H, long, short) {
    const L = H.irs[long], S = H.irs[short];
    return H.d.map((_, i) => (L[i] == null || S[i] == null ? null : r4((L[i] - S[i]) * 100)));
  }

  function ann(r, x) { return (1 - Math.pow(1 + r / 400, -4 * x)) / (r / 100); }

  // 진입일 찾기 → {idx, date, spread} 또는 null(역전 없음)
  function findEntry(H, sp, hike, cut, thresholdBp = 0) {
    for (let i = 0; i < H.d.length; i++) {
      if (H.d[i] < hike || sp[i] == null) continue;
      if (sp[i] < thresholdBp) {
        if (cut && H.d[i] >= cut) return null;
        return { idx: i, date: H.d[i], spread: sp[i] };
      }
    }
    return null;
  }

  // 월별 재평가 (최대 months개월, 데이터 마지막 날을 넘는 달은 생략)
  function monthly(H, entry, long, short, months = 12) {
    const X = TENOR_YEARS[long], Z = TENOR_YEARS[short];
    const lp = prevTenor(long), sp = prevTenor(short);
    const Y = 1 - (1 / 12) / (X - TENOR_YEARS[lp]);
    const AA = 1 - (1 / 12) / (Z - TENOR_YEARS[sp]);
    const e0 = C.ymd(entry), last = H.d[H.d.length - 1];
    const rows = [];
    let cum = 0;
    for (let m = 1; m <= months; m++) {
      const D = C.iso(C.edate(e0, m - 1)), E = C.iso(C.edate(e0, m));
      if (E > last) break;
      const g = (t, k) => valLE(H, H.irs[t], k);
      const F = g(long, D), G = g(short, D), Hc = valLE(H, H.cd, D);
      const I = g(long, E), J = g(lp, E), K = g(short, E), Ls = g(sp, E);
      const M = Y * I + (1 - Y) * J, N = AA * K + (1 - AA) * Ls;
      const O = ann(F, X), P = ann(G, Z), Q = ann(M, X - 1 / 12), R = ann(N, Z - 1 / 12);
      const carryR = 100 / 12 * (F - Hc) / O, carryP = 100 / 12 * (Hc - G) / P;
      const S = 100 * ((F - M) * Q / O - (G - N) * R / P) + carryR + carryP;
      const T = 100 * ((F - I) - (G - K));
      const U = carryR + carryP;
      cum += S;
      rows.push({ m, start: D, end: E, F, G, H: Hc, I, J, K, L: Ls, M, N, O, P, Q, R, S, T, U, V: S - T - U, W: cum, carryR, carryP });
    }
    return rows;
  }

  // 스프레드만의 월별 누적 손익 (bp): 진입 스프레드 − N개월 뒤 스프레드
  function spreadPnl(H, sp, entry, months = 12) {
    const e0 = C.ymd(entry.date), last = H.d[H.d.length - 1], out = [];
    for (let k = 1; k <= months; k++) {
      const key = C.iso(C.edate(e0, k));
      if (key > last) { out.push(null); continue; }
      const i = idxLE(H.d, key);
      out.push(r4(entry.spread - sp[i]));
    }
    return out;
  }

  // 억원 환산 결과
  function pnlEok(rows, notionalEok) {
    if (!rows.length) return null;
    const bp1 = notionalEok * rows[0].O;           // 만원
    const k = bp1 / 10000;                          // bp → 억원
    const sum = f => rows.reduce((s, r) => s + f(r), 0) * k;
    const cumEok = rows.map(r => r.W * k);
    return {
      shortNotional: notionalEok * rows[0].O / rows[0].P,
      bp1,
      cumEok,
      spread: sum(r => r.T), carry: sum(r => r.U), carryR: sum(r => r.carryR), carryP: sum(r => r.carryP),
      roll: sum(r => r.V), total: sum(r => r.S),
      max: Math.max(...cumEok), min: Math.min(...cumEok),
    };
  }

  // 진입일 확인: 직전 평일 스프레드, 연속 역전 일수, 직전 역전일, 5일 연속 확인일
  function entryCheck(H, sp, entry, hike, runDays = 5) {
    const i = entry.idx;
    let run = 0;
    for (let j = i; j < sp.length && sp[j] != null && sp[j] < 0; j++) run++;
    let prevNeg = null;
    for (let j = i - 1; j >= 0; j--) if (sp[j] != null && sp[j] < 0) { prevNeg = H.d[j]; break; }
    let confirm = null, c = 0;
    for (let j = 0; j < sp.length; j++) {
      c = sp[j] != null && sp[j] < 0 ? c + 1 : 0;
      if (H.d[j] >= hike && c >= runDays) { confirm = H.d[j]; break; }
    }
    return { prevSpread: i > 0 ? sp[i - 1] : null, run, prevNeg, confirm };
  }

  const DEFAULT_CYCLES = [
    { name: "2010", hike: "2010-07-09", cut: "2012-07-12" },
    { name: "2017", hike: "2017-11-30", cut: "2019-07-18" },
    { name: "2021", hike: "2021-08-26", cut: "2024-10-11" },
    { name: "2026", hike: "2026-07-16", cut: "" },
  ];
  const DEFAULT_POSITIONS = [["3Y", "1Y"], ["2Y", "1Y"], ["3Y", "2Y"], ["10Y", "3Y"]];

  const api = { TENOR_YEARS, TENORS, prevTenor, idxLE, valLE, spreadSeries, ann, findEntry, monthly,
                spreadPnl, pnlEok, entryCheck, DEFAULT_CYCLES, DEFAULT_POSITIONS };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SpreadCalc = api;
})(this);
