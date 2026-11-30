# IRS 시뮬레이터

엑셀 `01. IRS 예상 현금흐름.xlsx`의 Main(Simulator) 시트를 GitHub Pages(정적 웹)로 옮기는 프로젝트.

## data/

- `irs_data.xlsx` — 인포맥스 시장금리 일별 시계열 (2000~2026-11-30)
  - `Infomax_단기금리`: CD(91일물)·CP(91일물)
  - `Info_금리`: 기타금융채 AA+/AA0 등 만기별 시가평가
  - `Infomax_IRS`: 원화 IRS 6M~12Y MID 종가
  - `Info_기준금리`: 한국 기준금리
  - `Info_FRA금리`: 국고채 3M Forward Rate
