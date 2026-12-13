# 내 건강 정보

덱스콤 G7 연속 혈당측정기(CGM)의 기록과 Apple 건강(HealthKit) 기록을 한 페이지에서 보여준다.
페이지는 `health.html` 파일 하나다.
서버가 필요 없다.
데이터는 PC 밖으로 나가지 않는다.

## 배포

배포 주소: https://myhealthdata-beta.vercel.app

- Vercel에 배포한다. 빌드 단계는 없다. 저장소의 `health.html`을 그대로 올린다.
- `main` 브랜치에 푸시하면 Vercel이 production에 자동으로 다시 배포한다.
- 기본 주소(`/`)는 `health.html`을 연다. 이 설정은 `vercel.json`에 있다.
- Deployment Protection이 모든 배포에 켜져 있다. 사이트를 열려면 Vercel 계정으로 로그인해야 한다.
- `data/`와 `.env*` 파일은 업로드하지 않는다. 이 설정은 `.vercelignore`에 있다.

## 페이지에 나오는 내용

- 혈당 요약: 평균, GMI, 변동계수(CV), 목표 범위 내 시간(TIR), 센서 착용률
- 아침 혈당: 매일 05:30에 가장 가까운 측정값
- 하루 혈당 패턴(AGP)
- 혈당 기록
- 일별 요약
- 활동과 심폐 체력: 걸음 수, 걷기·달리기 거리, 운동 시간, 햇빛 노출 시간, 걷기 평균 심박수, VO2 max, 1분 심박수 회복

## 계산 규칙

- 센서 교체 후 24시간 동안의 측정값은 통계에서 뺀다. 이 기간은 초기 오차가 크다.
- 아침 혈당은 05:30 앞뒤 10분 안에 측정값이 없으면 그날을 비운다.
- CSV의 시각은 현지 시각으로 다룬다. PC의 시간대 설정은 결과에 영향을 주지 않는다.
- 이름, 생년월일 같은 개인정보는 읽지 않는다. 시각과 혈당 값만 쓴다.

## 사용 방법

1. Dexcom Clarity에서 덱스콤 G7 혈당 기록을 CSV 파일로 내보낸다.
2. Apple 건강 기록을 HealthExport JSON 파일로 내보낸다. 이 파일은 선택 사항이다.
3. 배포 주소 또는 로컬의 `health.html`을 브라우저에서 연다.
4. "새 파일 불러오기"를 누른다. 또는 파일을 첫 화면의 점선 영역에 끌어다 놓는다.
5. CSV 파일과 JSON 파일을 함께 고른다.

"새 파일 불러오기" 버튼에 마우스를 올리면 첨부할 파일을 알려주는 툴팁이 나온다.

불러온 데이터는 브라우저의 IndexedDB에 저장된다.
다음에 페이지를 열면 저장된 데이터가 다시 나온다.
"데이터 삭제"를 누르면 저장된 데이터를 지운다.

## 빌드 방법

Node 22.18 이상이 필요하다.
별도 패키지 설치는 필요 없다.

```sh
node build.ts
```

1. `build.ts`가 `process.ts`에서 타입 정보를 지운다.
2. 그 코드를 `template.html`에 넣어 `health.html`로 저장한다.
3. `data/` 폴더에 파일이 있으면 같은 계산을 실행하고 결과를 콘솔에 출력한다. 이 출력은 점검용이다.

`template.html`이나 `process.ts`를 바꾸면 `node build.ts`를 실행한다.
그 다음 `health.html`도 함께 커밋한다. Vercel은 빌드하지 않고 커밋된 `health.html`을 배포한다.

## 파일 구성

| 파일 | 내용 |
| --- | --- |
| `process.ts` | CSV와 JSON을 읽고 통계를 계산한다. 브라우저와 Node에서 함께 쓴다. |
| `template.html` | 페이지의 틀과 화면 코드 |
| `build.ts` | `health.html`을 만드는 스크립트 |
| `health.html` | 빌드 결과. 이 파일만 열면 된다. |
| `vercel.json` | Vercel 설정. 기본 주소에서 `health.html`을 연다. |
| `.vercelignore` | Vercel 업로드에서 뺄 파일 목록 |
| `data/` | 개인 기록 파일을 두는 폴더. git과 Vercel에 올리지 않는다. |

## 개인정보

- `health.html`에는 건강 데이터가 들어가지 않는다.
- `data/` 폴더는 `.gitignore`와 `.vercelignore`에 들어 있다.
- 불러온 데이터는 각 사용자의 브라우저 안에만 저장된다. 서버로 보내지 않는다.
- 기록 파일을 저장소에 커밋하지 않는다.
