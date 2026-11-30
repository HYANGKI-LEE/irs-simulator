<#
작업 스케줄러에 'IRS_Simulator_DailyUpdate' 등록 (다시 실행하면 덮어씀).
  - 평일 08:00 + 윈도우 로그온 5분 뒤 (PC가 늦게 켜진 날 대응, 성공하면 그날은 다시 안 돎)
  - 절전 깨우기, 실패 시 10분 간격 최대 12회 재시도 (daily_update.py 안에서)
  - 조건: 윈도우·인포맥스 로그인
#>
$repo = Split-Path -Parent $PSScriptRoot
$py = "C:\Python314\python.exe"
$a = New-ScheduledTaskAction -Execute $py -Argument "-X utf8 `"$repo\scripts\daily_update.py`" --max-attempts 12 --retry-minutes 10" -WorkingDirectory $repo
$t1 = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Monday, Tuesday, Wednesday, Thursday, Friday -At 08:00
$t2 = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
$t2.Delay = "PT5M"
$s = New-ScheduledTaskSettingsSet -WakeToRun -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
     -ExecutionTimeLimit (New-TimeSpan -Hours 4) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName "IRS_Simulator_DailyUpdate" -Action $a -Trigger $t1, $t2 -Settings $s -Force | Out-Null
Get-ScheduledTask -TaskName "IRS_Simulator_DailyUpdate" | Select-Object TaskName, State
