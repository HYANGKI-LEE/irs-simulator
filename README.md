# IRS 시뮬레이터

https://hyangki-lee.github.io/irs-simulator/

IRS 시뮬레이터 (정적 웹 페이지). 노란 칸을 바꾸면 바로 다시 계산된다.

- 💸 현금흐름 시뮬레이터: 기준금리 시나리오 × CD-기준금리별 손익분기 IRS 금리, 구간별 현금흐름
- 📐 스프레드 포지션 진입: 인상 사이클에서 스프레드 역전 시 플래트너(장기 receive + 단기 pay, DV01 중립) 진입 백테스트, 현재 진입 신호

## 구조

- `index.html`, `css/`, `js/app.js` — 화면
- `js/calc.js`, `js/spread.js` — 계산 로직 (규칙은 각 파일 맨 위 주석), `js/spread_app.js` — 스프레드 페이지 화면
- `tests/` — 회귀 테스트 (`node --test tests/calc.test.js tests/spread.test.js`)
- `data/irs_data.xlsx` — 인포맥스 원본 (CD·CP, 금융채, IRS, 기준금리, FRA 일별). GitHub에 있는 건 최초 업로드본이고, PC에서 매일 갱신
- `data/rates.json` — 현금흐름 페이지용 (전일 CD, 최신 IRS 커브, CD-기준금리 평균)
- `data/history.json` — 스프레드 페이지용 평일 일별 CD·기준금리·IRS 6M~10Y
- `scripts/build_data.py` — xlsx → rates.json · history.json 변환

## 데이터 자동 갱신 (매일)

작업 스케줄러 `IRS_Simulator_DailyUpdate` (평일 08:00 + 윈도우 로그온 5분 뒤, 실패 시 10분 간격 12회 재시도)
→ `scripts/daily_update.py`: 인포맥스로 `irs_data.xlsx` 재조회(`refresh_excel.ps1`) → 전 영업일 값 확인 → json 재생성 → json만 커밋·push.

- 조건: 윈도우·인포맥스 로그인. `irs_data.xlsx`(7MB)는 PC에서만 갱신하고 GitHub에는 올리지 않는다.
- 로그: `scripts/logs/daily_YYYYMMDD.log`. 스케줄러 재등록: `scripts/register_task.ps1`
- 의존성: `C:\Python314\python.exe -m pip install --target scripts/vendor openpyxl` (스케줄러는 사용자 site-packages를 못 볼 수 있음)
- 수동 갱신: `python -X utf8 scripts/daily_update.py --force` (엑셀 없이 json만: `--skip-excel`)

## 로컬 실행

```
python -m http.server 8511
```
→ http://localhost:8511
