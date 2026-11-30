"""data/irs_data.xlsx → data/rates.json (웹 시뮬레이터가 읽는 가벼운 파일).

사용법:  python scripts/build_data.py
irs_data.xlsx를 새로 받으면 이 스크립트만 다시 돌리면 된다.

담는 것:
- cd: 금투협 최종호가 CD(91일물) 일별 (전일 CD 금리 자동 채우기)
- irs: 원화 IRS MID 종가 — 최신 커브 1개 (IRS금리 기본값용)
- spread_stats: CD-기준금리 평균
그리고 data/history.json: 평일 일별 CD91·기준금리·IRS(6M~10Y) — 스프레드 포지션 진입 페이지용
    · 최근 3년: 기준일(데이터 마지막 날) 36개월 전 이후
    · 장기평균: 2013~2021 + 2023-03-21 이후 (레고랜드 기간 제외)
    · CD는 'CD 4사평균 AAA' 열을 쓴다.

시트 헤더 주의: 2행 라벨이 한 칸 왼쪽(A열)에서 시작한다. 예) Infomax_IRS A2='6개월'이지만
실제 6개월 값은 B열. Infomax_단기금리도 A2='CD 4사평균'이 B열.
"""
from __future__ import annotations

import json
from datetime import date, datetime
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "irs_data.xlsx"
OUT = ROOT / "data" / "rates.json"
HIST = ROOT / "data" / "history.json"
START = date(2010, 1, 1)


def _d(v):
    if isinstance(v, datetime):
        return v.date()
    if isinstance(v, date):
        return v
    return None


def _num(v):
    return float(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else None


def read_series(ws, col_idx: int, first_row: int = 4) -> dict[date, float]:
    out = {}
    for r in ws.iter_rows(min_row=first_row, values_only=True):
        d = _d(r[0])
        if d is None or d < START or col_idx >= len(r):
            continue
        v = _num(r[col_idx])
        if v is not None:
            out[d] = v
    return out


def edate_back(d: date, months: int) -> date:
    import calendar
    m = d.month - 1 - months
    y = d.year + m // 12
    m = m % 12 + 1
    return date(y, m, min(d.day, calendar.monthrange(y, m)[1]))


def main():
    wb = openpyxl.load_workbook(SRC, read_only=True, data_only=True)

    cd = read_series(wb["Infomax_단기금리"], 2)      # C열: 금투협 최종호가 CD(91일물)
    cd4 = read_series(wb["Infomax_단기금리"], 1)     # B열: CD 4사평균 AAA (sp추정 E열)
    base = read_series(wb["Info_기준금리"], 1)

    ws_irs = wb["Infomax_IRS"]
    rows = list(ws_irs.iter_rows(min_row=1, max_row=3, values_only=True))
    names = rows[1]
    tenors = {}
    for i, n in enumerate(names):
        if not n:
            continue
        label = str(n).replace("원화 IRS 종합코드 ", "").strip()
        tenors[label] = max(i, 1)   # A2 라벨은 B열 값
    irs = {label: read_series(ws_irs, idx) for label, idx in tenors.items()}

    # CD - 기준금리, 두 값이 모두 있는 날만
    last = max(cd)
    three_y = edate_back(last, 36)
    sp_recent, sp_long = [], []
    for d, c in cd4.items():
        b = base.get(d)
        if b is None:
            continue
        s = c - b
        if d > three_y:
            sp_recent.append(s)
        if (date(2013, 1, 1) <= d < date(2022, 1, 1)) or d > date(2023, 3, 21):
            sp_long.append(s)

    def to_pairs(series):
        ks = sorted(series)
        return {"d": [k.isoformat() for k in ks], "v": [round(series[k], 4) for k in ks]}

    out = {
        "as_of": last.isoformat(),
        "cd": to_pairs(cd),
        "irs": {k: {"date": max(v).isoformat(), "value": v[max(v)]} for k, v in irs.items() if v},
        "spread_stats": {
            "recent3y": round(sum(sp_recent) / len(sp_recent), 4) if sp_recent else None,
            "recent3y_from": three_y.isoformat(),
            "longrun": round(sum(sp_long) / len(sp_long), 4) if sp_long else None,
        },
    }
    wb.close()   # 안 닫으면 윈도우에서 파일 교체가 막힘
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}  ({OUT.stat().st_size/1024:.0f} KB)  as_of={last}")

    # 스프레드 포지션 진입 페이지용 일별 히스토리 (평일만, 1년물 IRS가 있는 날)
    hist_tenors = {"6M": "6개월", "9M": "9개월", "1Y": "1년", "18M": "18개월", "2Y": "2년", "3Y": "3년",
                   "4Y": "4년", "5Y": "5년", "6Y": "6년", "7Y": "7년", "8Y": "8년", "9Y": "9년", "10Y": "10년"}
    days = sorted(d for d in irs["1년"] if d.weekday() < 5)
    hist = {
        "as_of": days[-1].isoformat(),
        "d": [d.isoformat() for d in days],
        "cd": [cd.get(d) for d in days],
        "base": [base.get(d) for d in days],
        "irs": {k: [irs[v].get(d) for d in days] for k, v in hist_tenors.items() if v in irs},
    }
    HIST.write_text(json.dumps(hist, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {HIST.relative_to(ROOT)}  ({HIST.stat().st_size/1024:.0f} KB)  {days[0]}~{days[-1]}, {len(days)}일")
    print("spread_stats", out["spread_stats"])
    print("irs", {k: v["value"] for k, v in out["irs"].items()})


if __name__ == "__main__":
    main()
