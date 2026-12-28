# 대한민국 실시간 관제

전국 대기질 지도에서 대구로 진입하는 3D 관제 화면 (Vite + React + R3F + drei).

    npm install
    npm run dev

## 인증키
`.env.example`을 `.env`로 복사해 채우고 서버를 재시작합니다. 키는 서버 프록시(`/api/*`)에서만 사용합니다.

| 변수 | 신청처 | 없을 때 |
|---|---|---|
| `DATA_GO_KR_KEY` | 공공데이터포털: 에어코리아 대기오염정보, 측정소정보 | Open-Meteo(CAMS 모델) 추정값 |
| `ITS_KEY` | 국가교통정보센터 CCTV (월 100건) | CCTV 없음 |

### CCTV 호출 절약
- CCTV 버튼을 누를 때만 목록을 읽습니다. 브라우저(`localStorage`의 `korea-control:cctv`)와 서버(`.cache/its-cctv.json`)가 하루 동안 보관하므로 하루 최대 2건(고속도로, 국도)입니다.
- 영상이 재생되지 않을 때만 그 종류의 목록을 1건 다시 부릅니다. 받은 지 30분이 안 된 목록이면 부르지 않습니다.
- 서버가 이번 달 호출 수를 세어 95건에서 멈춥니다. `npm run cctv`는 별도로 2건을 쓰며, 만들어지는 `daegu-cctv.json`은 현재 화면에서 쓰지 않습니다.

## 대기질 갱신
- 시도 판과 막대는 미세먼지(PM10) 시도 평균으로 칠합니다: 좋음 ~30, 보통 ~80, 주의 ~150, 나쁨 151~. 대구 판은 항상 분홍색이고 등급은 막대 색으로 봅니다.
- 화면은 10분마다 새로 받습니다. 서버는 공공데이터포털이 6초 안에 답하지 않으면 최대 3번 다시 요청합니다.
- 마지막 실측값은 `localStorage`의 `korea-control:air`에 저장합니다. 실패하면 이 값을 유지하며(이유는 `/api/air` 응답의 `error`에서 확인), 저장된 값이 없으면 Open-Meteo 추정값을 씁니다.

## 대구 상세 지형
- 군위군을 포함한 대구 전체를 시 경계대로 보여 줍니다. 이동 범위는 `src/regions.js`의 `CITY_BOX`입니다.
- 오른쪽 위 **구 영역**을 켜면 구마다 노란 경계선과 어두운 덮개가 나타나고 약 3초 주기로 점멸합니다. 구를 클릭하면 1~2.5km까지 다가가 정보 패널을 엽니다.
- **CCTV**를 켜면 카메라가 20km 더 위로 올라가 대구 전체와 CCTV 위치를 보여 주고, 끄면 켜기 전 시점으로 돌아갑니다. 카메라 아이콘을 클릭하면 화면 가운데에서 실시간 영상을 재생합니다.
- 높이는 과장하지 않습니다. 건물은 층수 × 3m 블록이며 구마다 하나의 지오메트리로 합쳐 그립니다.
- 숲, 하천, 도로는 세로 4096픽셀 텍스처 한 장에 그립니다(1픽셀 약 20m). 가까이에서 흐려지지 않게 도로는 같은 폭의 띠를 그 위에 한 겹 더 얹습니다.
- 왼쪽 드래그 이동, 오른쪽 드래그 회전, 휠은 마우스 위치로 확대·축소합니다.

## 데이터 (public/data)
`npm run data`로 다시 만듭니다. 원본은 `.cache`에 남고, `npm run data -- --fresh`는 새로 받습니다.

| 파일 | 내용 | 출처 |
|---|---|---|
| korea-boundary.geojson, korea-provinces.geojson | 국가(대한민국 관점판), 시도 경계 | Natural Earth |
| daegu-districts.geojson | 시, 구·군 경계 | OSM |
| daegu-map.geojson | 대구 도로·숲·하천 | OSM |
| daegu-wide-map.geojson | 주변 광역 도로·숲·하천 (현재 화면에서는 쓰지 않음) | OSM |
| daegu-buildings.geojson | 건물 바닥·층수 (`est: 1`은 추정 층수) | OSM |
| daegu-terrain.png | 고도(m) = R×256 + G + B/256 − 32768, 범위는 `src/regions.js`의 `WIDE_BBOX` | AWS Terrain Tiles |
| daegu-population.json | 구·군 연도별 인구. **현재는 예시 값**이며 `dummy`를 `false`로 바꾸면 화면의 예시 표시가 사라집니다 | 직접 작성 |
| daegu-cctv.json | CCTV 목록 | ITS 또는 OSM |

## 배포
`/api/*`는 `vite dev`와 `vite preview`에서만 동작합니다. 정적 호스팅에 올리려면 `server/sources.js`를 쓰는 서버(또는 서버리스 함수)가 필요합니다.
