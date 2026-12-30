# 내 건강 정보

덱스콤 G7 연속 혈당측정기(CGM)의 기록, Apple 건강(HealthKit) 기록, 식사·약/영양제·체중·혈압 기록을 한곳에서 본다.
Next.js(App Router, TypeScript)와 Supabase로 만든다.
혈당과 식사의 연관성을 식후 2시간 혈당 상승폭으로 보여준다.

화면의 색, 글꼴, 컴포넌트 규칙은 `DESIGN.md`에 있다.

## 화면

| 주소 | 화면 | 내용 |
| --- | --- | --- |
| `/` | 대시보드 | Clarity CSV와 HealthExport JSON을 올린다. 일별 혈당 추이는 고른 날짜의 혈당, 식사 시각, 식사별 상승폭을 보여준다. 처음에는 오늘이고, "오늘" 버튼으로 돌아온다. 오늘을 고르면 가장 최근 센서로 바뀐다. 화살표로 고른 센서의 기간을 벗어나면 보기 구간도 그 날짜의 센서로 바뀐다. 북마크한 식사는 다른 색이다. 달리기와 수면은 시작부터 종료까지 띠로 표시한다. 수면은 그날 깬 잠 중 가장 긴 것이다. HealthExport의 달리기 속도를 측정한 구간을 쓴다. 일별 요약에 체중 열이 있다. 날짜별 BMI와 측정한 혈압을 보여준다. 직접 입력한 기록 전체를 CSV나 JSON으로 내려받는다. JSON 백업에서 지금 없는 기록만 복원한다. |
| `/log` | 기록 | 식사, 약/영양제, 체중, 혈압을 적는다. 식사마다 식후 2시간 혈당 상승폭을 보여준다. 시각은 분 단위다. 휴대폰에서 쓰기 쉽게 만들었다. |
| `/insights` | 연관성 | 식후 2시간 혈당 상승폭 기준으로 음식 순위를 보여준다. 1회만 먹은 음식은 뒤에 둔다. 함께 먹은 음식도 보여준다. 식사 태그별 상승폭과 날짜 태그별 평균 혈당도 보여준다. 차(설탕과 우유 없는 것), 아메리카노, G7 커피(블랙), 물만 마신 기록은 다른 식사와의 겹침으로 보지 않는다. 기간은 최근 90일 또는 덱스콤 G7 센서별이다. |
| `/settings` | 설정 | 예외 음식 목록을 관리한다. 목록은 연관성 화면의 "혈당을 많이 올린 음식"용과 "혈당을 거의 올리지 않은 음식"용 두 개다. 목록에 있는 음식은 해당 카드에 나오지 않는다. 이름이 똑같아야 한다. 다른 계산은 바뀌지 않는다. 맨 아래 버튼으로 이 기기에서 로그아웃한다. |

최근 90일 기록만 불러온다.

## 배포와 보호

배포 주소: https://myhealthdata-beta.vercel.app

- Vercel에 배포한다. `main` 브랜치에 푸시하면 production이 자동으로 다시 배포된다.
- 배포할 때 테스트를 먼저 실행한다. 테스트가 실패하면 배포하지 않는다. 이 설정은 `vercel.json`에 있다.
- 보호가 두 겹이다.
  1. Vercel Deployment Protection. 사이트를 열려면 Vercel 계정으로 로그인한다.
  2. 앱 로그인. 이메일로 받은 숫자 코드로 로그인한다.
- 계정은 하나만 쓴다. 회원가입은 막혀 있다.
- 모든 테이블에 행 수준 보안(RLS)이 켜져 있다. 로그인한 본인의 행만 읽고 쓴다.
- `data/`와 `.env*` 파일은 업로드하지 않는다. 이 설정은 `.vercelignore`에 있다.

## Supabase 설정

1. 데이터베이스를 만든다.
   1. `npx supabase login`
   2. `npx supabase link --project-ref <프로젝트 id>`
   3. `npx supabase db push --remote`
   4. `--remote`는 실행 전에 확인을 묻는다. 내용을 보고 승인한다.
2. Authentication → URL Configuration을 설정한다. 로그인 요청의 `emailRedirectTo`가 허용 목록에 있어야 하므로 이 설정은 필수다.
   - Site URL: 배포 주소(production URL)
   - Redirect URLs: `https://myhealthdata-beta.vercel.app/auth/confirm`, `http://localhost:3000/auth/confirm`
3. Authentication → Email Templates에서 "Magic link or OTP" 템플릿을 바꾼다.
   - 본문에 `{{ .Token }}`을 넣는다. 예: `<p>로그인 코드: {{ .Token }}</p>`
   - `{{ .ConfirmationURL }}` 링크는 뺀다. 다른 앱이 링크를 미리 열면 코드도 함께 무효가 된다.
   - 2026-06-03 이후 만든 Free 요금제 프로젝트는 기본 메일 서비스로는 템플릿을 바꿀 수 없다. 먼저 사용자 지정 SMTP를 설정한다.
4. Authentication → Users → Add user로 사용자 한 명을 만든다. 이메일은 `<내 이메일>`로 넣는다.
5. 사용자를 만든 뒤 "Allow new users to sign up"을 끈다.
6. `.env.local`에 `NEXT_PUBLIC_SUPABASE_URL`과 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`를 넣는다.

지난 기록 가져오기는 `data/legacy/meals.csv`와 `data/legacy/days.csv`를 읽는다.
이 작업에는 `.env.local`에 `SUPABASE_SERVICE_ROLE_KEY=<서비스 롤 키>`가 필요하다.
이 키는 서버 전용이다. 저장소에 올리지 않는다.

## Supabase에 저장하는 것

파일은 브라우저에서 읽는다.
파일 전체를 서버로 보내지 않는다.
측정값만 내 계정으로 저장한다.

| 테이블 | 내용 |
| --- | --- |
| `cgm_readings` | 혈당 측정 시각, 혈당 값, 송신기 번호 |
| `health_daily` | Apple 건강의 날짜, 지표 이름, 값. 달리기 시작(`runStart`)과 종료(`runEnd`)는 그날 0시부터 센 분이다. 수면 시작(`sleepStart`)과 종료(`sleepEnd`)는 깬 날 0시부터 센 분이고, 전날 잠들었으면 시작이 음수다 |
| `meals` | 식사와 약/영양제 기록. 먹은 시각, 종류, 메모, 태그, 북마크 여부 |
| `meal_items` | 식사에 포함된 음식 이름과 양 |
| `weights` | 체중 기록. 날짜, 시각, kg, 메모 |
| `blood_pressures` | 혈압 기록. 날짜, 시각, 수축기, 이완기, 맥박, 메모 |
| `day_notes` | 날짜별 메모 |
| `day_tags` | 날짜별 태그 |
| `excluded_foods` | "혈당을 많이 올린 음식"의 예외 음식 이름. 내보내기와 복원에는 넣지 않는다 |
| `excluded_low_foods` | "혈당을 거의 올리지 않은 음식"의 예외 음식 이름. 내보내기와 복원에는 넣지 않는다 |
| `uploads` | 업로드 기록. 종류, 업로드 시각, 행 수, 기간 |

저장하지 않는 것은 다음과 같다.

- 이름
- 생년월일
- 파일 이름

## 계산 규칙

- 센서 교체 후 24시간 동안의 측정값은 통계에서 뺀다. 이 기간은 초기 오차가 크다.
- 아침 혈당은 05:30 앞뒤 10분 안에 측정값이 없으면 그날을 비운다.
- 앞뒤 2시간 안에 다른 식사가 있으면 그 식사의 혈당 상승폭은 계산하지 않는다.
- 시각이 부정확한 식사는 계산하지 않는다. 기록 화면에서 시각을 고치거나 "이 시각이 정확함"을 누르고 저장하면 계산한다.
- 식후 2시간의 혈당이 아직 없으면 "혈당 데이터 대기 중"으로 센다.
- 메인 화면의 보기 구간은 센서별이다. 처음에는 가장 최근 센서다.
- 가장 최근 센서 보기의 BMI, 혈압, 활동은 마지막 혈당 측정일 뒤의 기록도 보여준다.
- CSV의 시각은 현지 시각으로 다룬다. PC의 시간대 설정은 결과에 영향을 주지 않는다.
- 이름, 생년월일 같은 개인정보는 읽지 않는다. 시각과 혈당 값만 쓴다.

## 로컬 실행

Node 22.18 이상이 필요하다.

1. `npm i`를 실행한다.
2. `.env.example`을 `.env.local`로 복사한다.
3. `.env.local`에 `NEXT_PUBLIC_SUPABASE_URL`과 `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`를 채운다.
4. 스크립트를 쓸 때만 `SUPABASE_SERVICE_ROLE_KEY`도 채운다. 이 키는 웹앱에 넣지 않는다.
5. `npx supabase db push`로 스키마를 만든다.
6. `npm run dev`로 개발 서버를 켠다.

## 지난 기록 옮기기

예전 기록 CSV를 Supabase로 옮긴다.

1. CSV 파일을 `data/legacy/`에 둔다. 이 폴더는 git에 올라가지 않는다.
2. `node scripts/import-legacy.ts --dry-run`으로 먼저 확인한다.
3. 문제가 없으면 `node scripts/import-legacy.ts`를 실행한다.

이 스크립트는 한 번만 실행한다.
음식 이름을 합친 뒤에는 다시 실행하지 않는다.
다시 실행하면 합친 이름이 원래대로 덮어써진다.

## Clarity CSV 내려받기

`extensions/clarity-export`는 Dexcom Clarity의 혈당 기록을 CSV로 내려받는 Chrome 확장 프로그램이다.

설치는 한 번만 한다.

1. Chrome에서 `chrome://extensions`를 연다.
2. "개발자 모드"를 켠다.
3. "압축해제된 확장 프로그램을 로드합니다"를 누르고 `extensions/clarity-export` 폴더를 고른다.
4. PowerShell에서 다음 명령으로 저장 폴더를 연결한다.

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\Downloads\Health Data Export" -Target "C:\iCloudDrive\Health Data Export"
```

확장 프로그램은 다운로드 폴더 밖에 저장할 수 없다. 그래서 다운로드 폴더 안의 `Health Data Export`를 iCloud 폴더로 연결한다.
연결이 없으면 Chrome이 다운로드 폴더 안에 보통 폴더를 만들어 저장한다.

사용할 때는 다음 순서로 한다.

1. 확장 프로그램 아이콘을 누른다. Clarity가 새 탭으로 열린다.
2. 로그인 화면이 나오면 직접 로그인한다. 확장 프로그램은 로그인 주소에 권한이 없다.
3. 보고서가 열리면 2026-11-13부터 오늘까지의 CSV를 자동으로 내려받아 `C:\iCloudDrive\Health Data Export`에 저장한다.

Clarity는 한 번에 90일까지만 받는다. 기간이 더 길면 파일 여러 개로 나눠 받는다.
시작 날짜는 `page.js`의 `START`에서 바꾼다.

## 테스트

`npm test`를 실행한다.
RLS 통합 테스트는 환경 변수가 있을 때만 실행된다.
배포할 때는 `npm run test:deploy`를 실행한다. 실제 Supabase에 접속하는 RLS 통합 테스트는 뺀다.

## 작성 중인 기록

기록 화면은 저장하지 않은 입력을 브라우저(localStorage)에 임시 저장한다.
기록을 저장하면 임시 저장을 지운다. 7일이 지난 임시 저장도 지운다.

## 개인정보

- 기록 파일을 저장소에 커밋하지 않는다.
- `data/` 폴더는 `.gitignore`와 `.vercelignore`에 들어 있다.
- 키와 `.env*` 파일을 커밋하지 않는다.
