// 스프레드 포지션 진입 페이지: history.json을 처음 열 때 받아서 SpreadCalc로 계산·표 그리기
(function () {
  const S = window.SpreadCalc;
  const $ = id => document.getElementById(id);
  let H = null, loading = false;

  const cls = v => (v == null ? "" : v < 0 ? "neg" : v > 0 ? "pos" : "");
  const f = (v, n) => (v == null || isNaN(v) ? "-" : v.toLocaleString("ko-KR", { minimumFractionDigits: n, maximumFractionDigits: n }));
  const bp = v => (v == null ? "-" : String(Math.round(v * 100) / 100));
  const td = (v, n, color = true) => `<td class="${color ? cls(v) : ""}">${f(v, n)}</td>`;
  const md = s => (s ? s.slice(2).replace(/-/g, ".") : "-");   // 2026-11-25 → 26.11.25

  // ---------- 설정 표 (사이클 · 포지션) ----------
  function drawCycles(list) {
    $("spCycles").innerHTML = `<thead><tr><th>사이클</th><th>첫 인상일</th><th>첫 인하일</th><th></th></tr></thead><tbody>` +
      list.map((c, i) => `<tr><td><input type="text" class="in cy-n" value="${c.name}" style="width:70px;text-align:center"></td>
        <td><input type="date" class="in cy-h" value="${c.hike}"></td>
        <td><input type="date" class="in cy-c" value="${c.cut || ""}"></td>
        <td><button type="button" class="x" data-i="${i}">✕</button></td></tr>`).join("") + `</tbody>`;
    $("spCycles").querySelectorAll("input").forEach(el => el.addEventListener("input", recalc));
    $("spCycles").querySelectorAll("button.x").forEach(b => (b.onclick = () => { const l = readCycles(); l.splice(+b.dataset.i, 1); drawCycles(l); recalc(); }));
  }
  function readCycles() {
    return [...$("spCycles").tBodies[0].rows].map(tr => ({
      name: tr.querySelector(".cy-n").value, hike: tr.querySelector(".cy-h").value, cut: tr.querySelector(".cy-c").value,
    }));
  }
  function tenorSel(cls_, val) {
    return `<select class="in ${cls_}" style="width:80px">${S.TENORS.map(t => `<option${t === val ? " selected" : ""}>${t}</option>`).join("")}</select>`;
  }
  function drawPos(list) {
    $("spPos").innerHTML = `<thead><tr><th>장기 (receive)</th><th>단기 (pay)</th><th></th></tr></thead><tbody>` +
      list.map(([l, s], i) => `<tr><td>${tenorSel("ps-l", l)}</td><td>${tenorSel("ps-s", s)}</td>
        <td><button type="button" class="x" data-i="${i}">✕</button></td></tr>`).join("") + `</tbody>`;
    $("spPos").querySelectorAll("select").forEach(el => el.addEventListener("input", recalc));
    $("spPos").querySelectorAll("button.x").forEach(b => (b.onclick = () => { const l = readPos(); l.splice(+b.dataset.i, 1); drawPos(l); recalc(); }));
  }
  function readPos() {
    return [...$("spPos").tBodies[0].rows].map(tr => [tr.querySelector(".ps-l").value, tr.querySelector(".ps-s").value])
      .filter(([l, s]) => S.TENOR_YEARS[l] > S.TENOR_YEARS[s]);
  }

  // ---------- 계산 ----------
  function compute() {
    const N = parseFloat($("spNotional").value) || 0;
    const th = parseFloat($("spThresh").value) || 0;
    const out = [];
    for (const cy of readCycles()) {
      if (!cy.hike) continue;
      for (const [l, s] of readPos()) {
        const sp = S.spreadSeries(H, l, s);
        const e = S.findEntry(H, sp, cy.hike, cy.cut || null, th);
        const rows = e ? S.monthly(H, e.date, l, s) : [];
        out.push({
          cy, pos: `${l}-${s}`, l, s, sp, e, rows,
          p: rows.length ? S.pnlEok(rows, N) : null,
          bp: e ? S.spreadPnl(H, sp, e) : null,
          chk: e ? S.entryCheck(H, sp, e, cy.hike) : null,
        });
      }
    }
    return out;
  }

  // ---------- 그리기 ----------
  const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);

  function renderNow(res) {
    const live = res.filter(r => !r.cy.cut);
    const last = H.d[H.d.length - 1];
    if (!live.length) {
      $("spNow").innerHTML = "";
      $("spNowNote").textContent = "진행 중인 사이클(첫 인하일이 빈 사이클)이 없어요. 아래 사이클 표에 추가하면 현재 진입 신호를 볼 수 있어요.";
      return;
    }
    const done = res.filter(r => r.cy.cut && r.p && r.rows.length === 12);
    const head = `<tr><th class="rh">사이클 · 포지션</th><th>진입일</th><th>진입 스프레드</th><th>현재 스프레드</th><th>진입 후 스프레드 손익</th>
      <th>연속 역전(평일)</th><th>5일 연속 확인일</th><th>과거 12M 평균 (억)</th><th>과거 이익 횟수</th></tr>`;
    const body = live.map(r => {
      const nowSp = r.sp[r.sp.length - 1];
      const past = done.filter(d => d.pos === r.pos);
      const avg = past.length ? past.reduce((a, d) => a + d.p.cumEok[11], 0) / past.length : null;
      const win = past.filter(d => d.p.cumEok[11] > 0).length;
      if (!r.e) return `<tr><th class="rh">${r.cy.name} ${r.pos}</th><td colspan="2" class="hint">진입 신호 없음</td><td>${bp(nowSp)}</td><td>-</td><td>-</td><td>-</td>${td(avg, 2)}<td>${past.length ? `${win}/${past.length}` : "-"}</td></tr>`;
      return `<tr><th class="rh">${r.cy.name} ${r.pos}</th><td>${md(r.e.date)}</td><td>${bp(r.e.spread)}</td><td>${bp(nowSp)}</td>
        <td class="${cls(r.e.spread - nowSp)}">${bp(r.e.spread - nowSp)}</td><td>${r.chk.run}일</td><td>${md(r.chk.confirm)}</td>
        ${td(avg, 2)}<td>${past.length ? `${win}/${past.length}` : "-"}</td></tr>`;
    }).join("");
    $("spNow").innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
    $("spNowNote").textContent = `데이터 기준일 ${last}. 진입 후 스프레드 손익(bp) = 진입 스프레드 − 현재 스프레드 (캐리·롤다운 제외). 과거 12M 평균·이익 횟수는 끝난 사이클의 같은 포지션 기준.`;
  }

  function renderCum(res) {
    const head = `<tr><th class="rh">사이클</th><th>포지션</th><th>진입일</th><th>진입 스프레드(bp)</th><th>장기 receive(억)</th><th>단기 pay(억)</th><th>1bp 손익(만원)</th>${MONTHS.map(m => `<th>${m}M</th>`).join("")}</tr>`;
    const N = parseFloat($("spNotional").value) || 0;
    const body = res.map(r => {
      const lead = `<th class="rh">${r.cy.name}</th><td style="text-align:left">${r.pos}</td>`;
      if (!r.e) return `<tr>${lead}<td colspan="${5 + 12}" class="hint" style="text-align:left">역전 없음</td></tr>`;
      if (!r.p) return `<tr>${lead}<td>${md(r.e.date)}</td><td>${bp(r.e.spread)}</td><td colspan="${3 + 12}" class="hint" style="text-align:left">진입 후 1개월 미경과</td></tr>`;
      return `<tr>${lead}<td>${md(r.e.date)}</td><td>${bp(r.e.spread)}</td><td>${f(N, 0)}</td><td>${f(r.p.shortNotional, 1)}</td><td>${f(r.p.bp1, 1)}</td>` +
        MONTHS.map(m => (m <= r.p.cumEok.length ? td(r.p.cumEok[m - 1], 2) : "<td>-</td>")).join("") + `</tr>`;
    }).join("");
    $("spCum").innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
  }

  function renderDecomp(res) {
    const head = `<tr><th class="rh">사이클</th><th>포지션</th><th>진입일</th><th>스프레드 변화</th><th>캐리</th><th>캐리 receive</th><th>캐리 pay</th><th>롤다운</th><th>합계</th><th>월말 최고</th><th>월말 최저</th><th>기간</th></tr>`;
    const body = res.map(r => {
      const lead = `<th class="rh">${r.cy.name}</th><td style="text-align:left">${r.pos}</td>`;
      if (!r.p) return `<tr>${lead}<td>${r.e ? md(r.e.date) : "역전 없음"}</td><td colspan="9">-</td></tr>`;
      const p = r.p;
      return `<tr>${lead}<td>${md(r.e.date)}</td>${td(p.spread, 2)}${td(p.carry, 2)}${td(p.carryR, 2)}${td(p.carryP, 2)}${td(p.roll, 2)}` +
        `<td class="${cls(p.total)}"><b>${f(p.total, 2)}</b></td>${td(p.max, 2)}${td(p.min, 2)}<td>${r.rows.length}M</td></tr>`;
    }).join("");
    $("spDecomp").innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
  }

  function renderBp(res) {
    const head = `<tr><th class="rh">사이클</th><th>포지션</th><th>진입일</th><th>진입 스프레드</th>${MONTHS.map(m => `<th>${m}</th>`).join("")}<th>첫 인상일</th><th>첫 인하일</th></tr>`;
    const body = res.map(r => {
      const tail = `<td>${md(r.cy.hike)}</td><td>${md(r.cy.cut)}</td>`;
      const lead = `<th class="rh">${r.cy.name}</th><td style="text-align:left">${r.pos}</td>`;
      if (!r.e) return `<tr>${lead}<td>역전 없음</td><td>-</td>${MONTHS.map(() => "<td>-</td>").join("")}${tail}</tr>`;
      return `<tr>${lead}<td>${md(r.e.date)}</td><td>${bp(r.e.spread)}</td>${r.bp.map(v => `<td class="${cls(v)}">${bp(v)}</td>`).join("")}${tail}</tr>`;
    }).join("");
    $("spBp").innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
  }

  function renderCheck(res) {
    const head = `<tr><th class="rh">사이클</th><th>포지션</th><th>직전 평일 스프레드</th><th>진입일</th><th>진입일 스프레드</th><th>연속 역전(평일)</th><th>직전 역전일(이전 사이클)</th><th>5일 연속 확인일</th></tr>`;
    const body = res.map(r => {
      const lead = `<th class="rh">${r.cy.name}</th><td style="text-align:left">${r.pos}</td>`;
      if (!r.e) return `<tr>${lead}<td>-</td><td>역전 없음</td><td colspan="4">-</td></tr>`;
      const c = r.chk;
      return `<tr>${lead}<td>${bp(c.prevSpread)}</td><td>${md(r.e.date)}</td><td>${bp(r.e.spread)}</td><td>${c.run}</td><td>${md(c.prevNeg)}</td><td>${md(c.confirm)}</td></tr>`;
    }).join("");
    $("spCheck").innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
  }

  function renderDetail(res) {
    const sel = $("spDetailSel"), keep = sel.value;
    const opts = res.filter(r => r.rows.length);
    sel.innerHTML = opts.map((r, i) => `<option value="${r.cy.name}|${r.pos}">${r.cy.name} · ${r.pos}</option>`).join("");
    if (opts.some(r => `${r.cy.name}|${r.pos}` === keep)) sel.value = keep;
    const r = opts.find(x => `${x.cy.name}|${x.pos}` === sel.value);
    if (!r) { $("spDetail").innerHTML = ""; return; }
    const lp = S.prevTenor(r.l), spv = S.prevTenor(r.s);
    const cols = [
      ["월", x => `<td>${x.m}</td>`], ["시작일", x => `<td>${md(x.start)}</td>`], ["종료일", x => `<td>${md(x.end)}</td>`],
      [`${r.l} (시작)`, x => td(x.F, 4, false)], [`${r.s} (시작)`, x => td(x.G, 4, false)], ["CD 91일 (시작)", x => td(x.H, 2, false)],
      [`${r.l} (종료)`, x => td(x.I, 4, false)], [`${lp} (종료)`, x => td(x.J, 4, false)], [`${r.s} (종료)`, x => td(x.K, 4, false)], [`${spv} (종료)`, x => td(x.L, 4, false)],
      ["장기 잔존금리", x => td(x.M, 4, false)], ["단기 잔존금리", x => td(x.N, 4, false)],
      ["장기 DV01", x => td(x.O, 4, false)], ["단기 DV01", x => td(x.P, 4, false)], ["장기 잔존 DV01", x => td(x.Q, 4, false)], ["단기 잔존 DV01", x => td(x.R, 4, false)],
      ["총손익", x => td(x.S, 2)], ["스프레드 변화", x => td(x.T, 2)], ["캐리", x => td(x.U, 2)], ["롤다운", x => td(x.V, 2)], ["누적 손익", x => `<td class="${cls(x.W)}"><b>${f(x.W, 2)}</b></td>`],
    ];
    $("spDetail").innerHTML = `<thead><tr>${cols.map(c => `<th>${c[0]}</th>`).join("")}</tr></thead><tbody>` +
      r.rows.map(x => `<tr>${cols.map(c => c[1](x)).join("")}</tr>`).join("") + `</tbody>`;
  }

  let RES = [];
  function recalc() {
    if (!H) return;
    RES = compute();
    renderNow(RES); renderCum(RES); renderDecomp(RES); renderBp(RES); renderCheck(RES); renderDetail(RES);
  }

  // ---------- 시작 ----------
  function load() {
    if (H || loading) return;
    loading = true;
    fetch("data/history.json", { cache: "no-cache" })
      .then(r => r.json())
      .then(d => { H = d; $("spLoading").style.display = "none"; recalc(); })
      .catch(() => { loading = false; $("spLoading").textContent = "데이터를 불러오지 못했어요. 새로고침 해주세요."; });
  }
  drawCycles(S.DEFAULT_CYCLES);
  drawPos(S.DEFAULT_POSITIONS);
  ["spNotional", "spThresh"].forEach(id => $(id).addEventListener("input", recalc));
  $("spDetailSel").addEventListener("input", () => renderDetail(RES));
  $("spAddCycle").onclick = () => { const l = readCycles(); l.push({ name: "새 사이클", hike: "", cut: "" }); drawCycles(l); };
  $("spResetCycle").onclick = () => { drawCycles(S.DEFAULT_CYCLES); recalc(); };
  $("spAddPos").onclick = () => { const l = readPos(); l.push(["5Y", "1Y"]); drawPos(l); recalc(); };
  $("spResetPos").onclick = () => { drawPos(S.DEFAULT_POSITIONS); recalc(); };
  document.addEventListener("pageshow-spread", load);
  if ($("page-spread").classList.contains("active")) load();
})();
