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

  // ---------- 금통위 표 ----------
  function meetRow(date, rate) {
    const tr = document.createElement("tr");
    tr.innerHTML = `<td><input type="date" class="in md" value="${date}"></td>
      <td><input type="number" class="in mr" step="0.25" value="${rate}"></td>
      <td><button type="button" title="삭제">✕</button></td>`;
    tr.querySelector("button").onclick = () => { tr.remove(); recalc(); };
    tr.querySelectorAll("input").forEach(i => i.addEventListener("input", recalc));
    return tr;
  }
  function setMeetings(list) {
    const tb = $("meetTbl").tBodies[0];
    tb.innerHTML = "";
    list.forEach(([d, r]) => tb.appendChild(meetRow(d, r)));
  }
  function readMeetings() {
    return [...$("meetTbl").tBodies[0].rows].map(tr => {
      const d = tr.querySelector(".md").value, r = parseFloat(tr.querySelector(".mr").value);
      return d && !isNaN(r) ? { date: C.ymd(d), rate: r } : null;
    }).filter(Boolean);
  }

  // ---------- 입력 ----------
  function num(id) { return parseFloat($(id).value); }
  function parseList(s) { return s.split(/[,\s]+/).map(Number).filter(v => !isNaN(v) && s !== ""); }

  function updateAutoFields() {
    // 전일 CD: 시작일 전날까지 가장 최근 값 (엑셀 Main!C12)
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

  function renderGrid(inp, meetings) {
    const levels = parseList($("levels").value), spreads = parseList($("spreads").value);
    if (!levels.length || !spreads.length) { $("gridTbl").innerHTML = ""; return; }
    const g = C.scenarioGrid(inp, meetings, levels, spreads);
    const unit = $("unit").value;
    const div = { "원": 1, "백만원": 1e6, "억원": C.EOK }[unit];
    const fmt = v => (unit === "원" ? won(v) : (v / div).toLocaleString("ko-KR", { minimumFractionDigits: unit === "억원" ? 3 : 2, maximumFractionDigits: unit === "억원" ? 3 : 2 }));
    $("gridTbl").innerHTML =
      `<thead><tr><th class="rh">CD-기준 \\ IRS</th>${levels.map(l => `<th>${l}</th>`).join("")}</tr></thead><tbody>` +
      spreads.map((sp, i) => `<tr><th class="rh">${sp}</th>${g[i].map(v => `<td class="${cls(v)}">${fmt(v)}</td>`).join("")}</tr>`).join("") +
      `</tbody>`;
  }

  function recalc() {
    updateAutoFields();
    const inp = readInput();
    const meetings = readMeetings();
    const bad = [inp.tenorYears, inp.fixedRate, inp.notionalEok, inp.lastCd].some(v => isNaN(v)) || !$("start").value;
    if (bad || !meetings.length) {
      $("cfTbl").innerHTML = `<tr><td class="hint">${!meetings.length ? "금통위 일정을 한 줄 이상 넣어주세요." : "빈 칸을 채워주세요."}</td></tr>`;
      return;
    }
    const rows = C.cashflows(inp, meetings);
    renderCf(rows, inp);
    renderSummary(rows, C.summary(inp, rows));
    renderGrid(inp, meetings);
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
    $("fixed").value = 3.69;
    $("lastCd").value = 3.4;
    setMeetings(C.DEFAULT_MEETINGS);

    document.querySelectorAll("input.in, select.in").forEach(el => el.addEventListener("input", recalc));
    $("lastCdAuto").addEventListener("change", recalc);
    $("addMeet").onclick = () => {
      const rows = readMeetings();
      const last = rows.length ? rows.sort((a, b) => a.date - b.date)[rows.length - 1] : null;
      const d = last ? C.iso(C.edate(last.date, 2)) : $("start").value;
      $("meetTbl").tBodies[0].appendChild(meetRow(d, last ? last.rate : 3.0));
      recalc();
    };
    $("resetMeet").onclick = () => { setMeetings(C.DEFAULT_MEETINGS); recalc(); };

    fetch("data/rates.json", { cache: "no-cache" })
      .then(r => r.json())
      .then(d => {
        DATA = d;
        $("asof").textContent = d.as_of;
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
