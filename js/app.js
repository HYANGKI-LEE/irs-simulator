// 화면 연결: 입력 → IRSCalc 계산 → 표 그리기
(function () {
  const C = window.IRSCalc;
  const $ = id => document.getElementById(id);
  let DATA = null;

  // ---------- 포맷 ----------
  const won = v => Math.round(v).toLocaleString("ko-KR");
  const fix = (v, n) => (v == null ? "" : v.toFixed(n));
  const cls = v => (v < 0 ? "neg" : v > 0 ? "pos" : "");
  const shortDate = d => C.iso(d).replace(/-/g, ".");

  function tenorLabel(y) {
    const m = Math.round(y * 12);
    if (m % 12 === 0) return `${m / 12}년`;
    return `${m}개월`;
  }
  function curvePoint(y) {
    if (!DATA) return null;
    return DATA.irs[tenorLabel(y)] || null;
  }

  // ---------- 금통위 × 기준금리 시나리오 표 ----------
  // 상태는 화면(입력칸)에 있고, 행/열을 더하거나 뺄 때만 읽어서 다시 그린다.
  function readScenState() {
    const names = [...document.querySelectorAll("#scenTbl .sn")].map(i => i.value);
    const rows = [...$("scenTbl").tBodies[0].rows];
    return {
      names,
      dates: rows.map(tr => tr.querySelector(".md").value),
      rates: rows.map(tr => [...tr.querySelectorAll(".sr")].map(i => i.value === "" ? "" : parseFloat(i.value))),
    };
  }
  function drawScen(st) {
    const keep = $("cfScen").value;
    const head = `<tr><th>금통위</th>${st.names.map((n, j) =>
      `<th><input type="text" class="in sn" value="${n.replace(/"/g, "&quot;")}"><button type="button" class="x" data-col="${j}" title="시나리오 삭제">✕</button></th>`).join("")}<th></th></tr>`;
    const body = st.dates.map((d, i) => `<tr><td><input type="date" class="in md" value="${d}"></td>${
      st.names.map((_, j) => `<td><input type="number" class="in sr" step="0.25" value="${st.rates[i][j] ?? ""}"></td>`).join("")
    }<td><button type="button" class="x" data-row="${i}" title="회의 삭제">✕</button></td></tr>`).join("");
    $("scenTbl").innerHTML = `<thead>${head}</thead><tbody>${body}</tbody>`;
    $("scenTbl").querySelectorAll("input").forEach(el => el.addEventListener("input", () => { if (el.classList.contains("sn")) syncCfScen(); recalc(); }));
    $("scenTbl").querySelectorAll("button[data-col]").forEach(btn => (btn.onclick = () => {
      const s2 = readScenState(), j = +btn.dataset.col;
      if (s2.names.length <= 1) return;
      s2.names.splice(j, 1); s2.rates.forEach(r => r.splice(j, 1));
      drawScen(s2); recalc();
    }));
    $("scenTbl").querySelectorAll("button[data-row]").forEach(btn => (btn.onclick = () => {
      const s2 = readScenState(), i = +btn.dataset.row;
      s2.dates.splice(i, 1); s2.rates.splice(i, 1);
      drawScen(s2); recalc();
    }));
    syncCfScen(keep);
  }
  function syncCfScen(keep) {
    const sel = $("cfScen"), prev = keep ?? sel.value;
    const names = [...document.querySelectorAll("#scenTbl .sn")].map(i => i.value);
    const idx = sel.selectedIndex;
    sel.innerHTML = names.map((n, j) => `<option value="${j}">${n || `시나리오 ${j + 1}`}</option>`).join("");
    if (prev !== undefined && prev !== "" && +prev < names.length) sel.value = prev;
    else sel.value = String(idx >= 0 && idx < names.length ? idx : 0);
  }
  function readScenarios() {
    const st = readScenState();
    return st.names.map((name, j) => ({
      name: name || `시나리오 ${j + 1}`,
      meetings: st.dates.map((d, i) => (d && typeof st.rates[i][j] === "number" && !isNaN(st.rates[i][j]))
        ? { date: C.ymd(d), rate: st.rates[i][j] } : null).filter(Boolean),
    }));
  }
  function defaultScen() {
    const D = C.DEFAULT_SCENARIOS;
    return { names: D.names.slice(), dates: D.dates.slice(), rates: D.rates.map(r => r.slice()) };
  }

  // ---------- 입력 ----------
  function num(id) { return parseFloat($(id).value); }
  function parseList(s) { return s.split(/[,\s]+/).map(Number).filter(v => !isNaN(v) && s !== ""); }

  function updateAutoFields() {
    // 전일 CD: 시작일 전날까지 가장 최근 값
    if (DATA && $("lastCdAuto").checked && $("start").value) {
      const hit = C.valueBefore(DATA.cd, C.ymd($("start").value));
      if (hit) { $("lastCd").value = hit.value; $("lastCdSrc").textContent = `(${hit.date.slice(5).replace("-", "/")} CD91)`; }
      else $("lastCdSrc").textContent = "(데이터 없음)";
    } else $("lastCdSrc").textContent = "";
    $("lastCd").disabled = $("lastCdAuto").checked && !!DATA;

    const cp = curvePoint(num("tenor"));
    $("fixedMid").textContent = cp ? `← IRS ${tenorLabel(num("tenor"))} MID ${cp.value} (${cp.date.slice(5).replace("-", "/")})` : "";
    $("fixedMid").onclick = cp ? () => { $("fixed").value = cp.value; recalc(); } : null;

    const manual = $("spMode").value === "직접입력";
    document.querySelectorAll(".mode-const").forEach(e => (e.style.display = manual ? "none" : ""));
    document.querySelectorAll(".mode-manual").forEach(e => (e.style.display = manual ? "" : "none"));
  }

  function readInput() {
    return {
      start: C.ymd($("start").value), tenorYears: num("tenor"), fixedRate: num("fixed"),
      side: $("side").value, notionalEok: num("notional"), lastCd: num("lastCd"),
      spreadMode: $("spMode").value === "직접입력" ? "직접입력" : "Constant",
      spread: num("spread"), spreadBase: num("spBase"), spreadStepBp: num("spStep") || 0,
    };
  }

  // ---------- 그리기 ----------
  function renderCf(rows, inp) {
    const head = `<tr><th class="rh">구간</th>${rows.map(r => `<th>${r.k}</th>`).join("")}</tr>`;
    const line = (label, f, extra = "") =>
      `<tr class="${extra}"><th class="rh">${label}</th>${rows.map(r => f(r)).join("")}</tr>`;
    const money = key => r => `<td class="${key === "net" ? cls(r[key]) : ""}">${won(r[key])}</td>`;
    const manual = inp.spreadMode === "직접입력";
    $("cfTbl").innerHTML = `<thead>${head}</thead><tbody>` +
      line("지급날짜", r => `<td>${shortDate(r.pay)}</td>`) +
      line("일수", r => `<td>${r.days}</td>`) +
      line("Fixed", money("fixed"), "sep") +
      line(`CD-기준금리${manual ? " (직접입력)" : ""}`, r => `<td>${r.spread == null ? "-" : fix(r.spread, 3)}</td>`) +
      line("적용 기준금리", r => `<td>${r.base == null ? "전일 CD" : fix(r.base, 2)}</td>`) +
      line("Float 금리", r => `<td>${fix(r.floatRate, 3)}</td>`) +
      line("Float", money("float")) +
      line("Inflow", money("inflow"), "sep") +
      line("Outflow", money("outflow")) +
      line("Total", money("net"), "total") +
      `</tbody>`;
  }

  function renderSummary(rows, s) {
    $("totWon").innerHTML = `<span class="${cls(s.total)}">${won(s.total)}</span>`;
    $("totEok").innerHTML = `<span class="${cls(s.total)}">${(s.total / C.EOK).toFixed(3)}</span>`;
    $("ret").innerHTML = `<span class="${cls(s.ret)}">${(s.ret * 100).toFixed(4)}%</span> <span class="hint">(${(s.ret * 1e4).toFixed(2)}bp)</span>`;
    $("nPay").textContent = rows.length ? `${rows.length}회 (마지막 ${shortDate(rows[rows.length - 1].pay)})` : "0회";
  }

  function renderGrid(inp, scenarios) {
    const spreads = parseList($("spreads").value);
    const mode = $("scenMode").value;
    document.querySelectorAll(".unit-only").forEach(e => (e.style.display = mode === "total" ? "" : "none"));
    if (!spreads.length) { $("gridTbl").innerHTML = ""; return; }
    const g = C.rateScenarioTable(inp, scenarios, spreads, mode);
    const be = C.breakeven(inp, scenarios[0].meetings);
    $("bp1").textContent = `IRS금리 1bp당 손익 ≈ ${won(be.bp1)}원 (만기 ${tenorLabel(inp.tenorYears)}, ${inp.notionalEok}억)`;
    let fmt, color;
    if (mode === "total") {
      const unit = $("unit").value;
      const div = { "원": 1, "백만원": 1e6, "억원": C.EOK }[unit];
      const nd = unit === "억원" ? 3 : 2;
      fmt = v => (unit === "원" ? won(v) : (v / div).toLocaleString("ko-KR", { minimumFractionDigits: nd, maximumFractionDigits: nd }));
      color = v => cls(v);
      $("gridNote").textContent = `IRS ${inp.fixedRate}% ${inp.side} 기준 Total Flow. 파랑 = 이익, 빨강 = 손실.`;
    } else {
      fmt = v => v.toFixed(3);
      // 입력한 IRS금리로 진입했을 때 이익이면 파랑, 손실이면 빨강
      color = v => cls(inp.side === "Pay" ? v - inp.fixedRate : inp.fixedRate - v);
      $("gridNote").textContent = `${inp.side === "Pay" ? "Pay는 이 금리보다 낮게" : "Receive는 이 금리보다 높게"} 진입하면 이익. 색은 입력한 IRS금리 ${inp.fixedRate}%로 진입할 때 기준 (파랑 = 이익, 빨강 = 손실).`;
    }
    $("gridTbl").innerHTML =
      `<thead><tr><th class="rh">기준금리 시나리오 ↓ · CD-기준 →</th>${spreads.map(sp => `<th>${sp}</th>`).join("")}</tr></thead><tbody>` +
      scenarios.map((sc, i) => `<tr><th class="rh">${sc.name}</th>${g[i].map(v => v == null ? "<td>-</td>" : `<td class="${color(v)}">${fmt(v)}</td>`).join("")}</tr>`).join("") +
      `</tbody>`;
  }

  function recalc() {
    updateAutoFields();
    const inp = readInput();
    const scenarios = readScenarios();
    const meetings = (scenarios[+$("cfScen").value] || scenarios[0] || { meetings: [] }).meetings;
    const bad = [inp.tenorYears, inp.fixedRate, inp.notionalEok, inp.lastCd].some(v => isNaN(v)) || !$("start").value;
    if (bad || !meetings.length) {
      $("cfTbl").innerHTML = `<tr><td class="hint">${!meetings.length ? "금통위 일정을 한 줄 이상 넣어주세요." : "빈 칸을 채워주세요."}</td></tr>`;
      return;
    }
    const rows = C.cashflows(inp, meetings);
    renderCf(rows, inp);
    renderSummary(rows, C.summary(inp, rows));
    renderGrid(inp, scenarios);
  }

  // ---------- 사이드바·탭 (트레이딩 대시보드와 같은 방식) ----------
  function showPage(id) {
    document.querySelectorAll(".page").forEach(el => el.classList.remove("active"));
    document.querySelectorAll("#sidebar a").forEach(el => el.classList.remove("active"));
    const page = document.getElementById("page-" + id);
    if (!page) return;
    page.classList.add("active");
    document.getElementById("nav-" + id).classList.add("active");
    $("sidebar").classList.remove("open");
    history.replaceState(null, "", "#" + id);
    document.dispatchEvent(new CustomEvent("pageshow-" + id));
  }
  function initNav() {
    document.querySelectorAll("#sidebar a").forEach(a => (a.onclick = e => { e.preventDefault(); showPage(a.dataset.page); }));
    document.querySelectorAll(".tabgroup").forEach(g => {
      const btns = g.querySelectorAll(":scope > .tab-bar > .tab-btn");
      const panels = g.querySelectorAll(":scope > .tab-panel");
      btns.forEach((b, i) => (b.onclick = () => {
        btns.forEach((x, j) => x.classList.toggle("active", i === j));
        panels.forEach((p, j) => p.classList.toggle("active", i === j));
      }));
    });
    $("menuBtn").onclick = () => $("sidebar").classList.toggle("open");
    const hash = location.hash.replace("#", "");
    showPage(document.getElementById("page-" + hash) ? hash : "cashflow");
  }

  // ---------- 시작 ----------
  function init() {
    initNav();
    const today = new Date();
    $("start").value = C.iso(new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())));
    $("fixed").value = 3.65;   // 데이터를 불러오면 만기에 맞는 최신 IRS MID로 바뀜
    $("lastCd").value = 3.4;
    drawScen(defaultScen());

    document.querySelectorAll("input.in, select.in").forEach(el => el.addEventListener("input", recalc));
    $("lastCdAuto").addEventListener("change", recalc);
    $("addMeet").onclick = () => {
      const st = readScenState();
      const last = st.dates.filter(Boolean).sort().pop();
      st.dates.push(last ? C.iso(C.edate(C.ymd(last), 2)) : $("start").value);
      st.rates.push(st.rates.length ? st.rates[st.rates.length - 1].slice() : st.names.map(() => 3.0));
      drawScen(st); recalc();
    };
    $("addScen").onclick = () => {
      const st = readScenState();
      st.names.push(`시나리오 ${st.names.length + 1}`);
      st.rates.forEach(r => r.push(r.length ? r[r.length - 1] : ""));
      drawScen(st); recalc();
    };
    $("resetScen").onclick = () => {
      drawScen(defaultScen());
      recalc();
    };

    fetch("data/rates.json", { cache: "no-cache" })
      .then(r => r.json())
      .then(d => {
        DATA = d;
        $("asof").textContent = d.as_of;
        const cp = curvePoint(num("tenor"));
        if (cp) $("fixed").value = cp.value;
        const s = d.spread_stats;
        const ref = $("spRef");
        ref.innerHTML = `참고: <button type="button" class="link" data-v="${s.recent3y}">최근 3년 평균 ${s.recent3y.toFixed(3)}</button>
          · <button type="button" class="link" data-v="${s.longrun}">장기평균 ${s.longrun.toFixed(3)}</button>`;
        ref.querySelectorAll("button").forEach(b => (b.onclick = () => { $("spread").value = (+b.dataset.v).toFixed(3); recalc(); }));
        recalc();
      })
      .catch(() => {
        $("asof").textContent = "불러오기 실패 (전일 CD는 직접 입력해주세요)";
        $("lastCdAuto").checked = false;
        recalc();
      });
    recalc();
  }
  init();
})();
