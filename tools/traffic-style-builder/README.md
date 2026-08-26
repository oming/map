# Traffic Style Builder — V-World 도로 스타일 채집기

V-World의 도로(traffic) 벡터 타일 스타일을 MapLibre `line`/`fill`/`symbol` 레이어 JSON으로 **자동 채집·변환**하는 도구입니다. `tools/style-builder`(POI)와 같은 목적, 다른 방식입니다.

## 왜 style-builder와 다른 방식인가

V-World의 POI 스타일(`vectorStylePoi`)은 실행하면 `cl_id`별 정의를 담은 순수 JSON 객체(`StyleJson()`)를 돌려주는 함수라 그 결과를 그대로 옮기면 된다.

도로 스타일(`vectorStyleTraffic`)은 다르다 — **결과 객체가 아니라 함수**다. OpenLayers 6용 명령형 스타일 함수 `fnKaisStyle(feature, resolution)` 하나가 2,500줄 넘는 `switch`문으로 되어 있고, 매 피처마다 `(source-layer 이름, 현재 줌, s_level 등 속성값)`을 보고 스타일을 그때그때 계산한다. 정적으로 파싱하기엔 너무 깨지기 쉬워서, 이 도구는 **실제로 그 함수를 실행**한다:

1. OpenLayers API(`ol.style.Style/Stroke/Fill/Text`, `map2d`)를 최소한으로 흉내 내는 스텁을 심는다 — 생성자에 넘어온 옵션 객체를 그대로 캡처만 하고 렌더링은 하지 않는다.
2. `source-layer 이름 × 줌(6~20) × 그 case가 분기에 쓰는 속성값 후보`를 총당해서 `fnKaisStyle`을 직접 호출하고, `null`이 아닌 반환값을 전부 기록한다.
3. 채집 결과를 MapLibre `LayerSpecification[]`로 변환한다.

실제 코드를 그대로 실행하는 방식이라, 코드를 손으로 옮겨적을 때 생기는 실수가 없다 — 예를 들어 `vl_rlroad_ctln_1118`의 `RRC001` 분기는 원본에 `stroke` 키가 두 번 있는 버그(JS 객체 리터럴은 나중 키가 이긴다 → 실제로는 흰 점선만 렌더됨)인데, 실행 기반 채집은 이런 것도 원본과 동일하게 재현한다.

## 사용법

```bash
# 프로젝트 루트에서
pnpm build:traffic-style-builder

# 또는 직접 실행
cd tools/traffic-style-builder
tsx build.ts
```

### 파이프라인 흐름

```
V-World API (vectorStyleTraffic.js — OpenLayers 명령형 스타일 함수)
    │  tools/shared/download-style.ts (styleName="vectorStyleTraffic")
    ├─→ lib/harvest.cjs  →  OL 스텁 심고 fnKaisStyle 전수 호출  →  harvest.json (원시 채집 결과)
    │   (lib/harvest.ts는 이 cjs를 자식 프로세스로 실행하는 TS 래퍼)
    │
    └─→ lib/translate.ts  →  harvest 결과를 MapLibre 레이어로 변환 + 정적 오버라이드 병합
        └─→ lib/write.ts  →  data/traffic-layers.json
```

### 출력 파일

| 경로 | 설명 |
|------|------|
| `data/traffic-layers.json` | **최종 출력물** — MapLibre `line`/`fill`/`symbol` 레이어 배열 (도로/철도/지하철/공항 시설, 라벨 포함) |

### 필요 환경 변수

- `NEXT_PUBLIC_VWORLD_API_KEY` — V-World API 키 (`.env.local`에서 자동 읽기)

## 변환 로직 상세

### 1. 채집 (`lib/harvest.cjs`)

- `source-layer` 이름은 39개를 하드코딩된 목록으로 갖고 있다(V-World가 새 도로 종류를 추가하면 이 목록도 갱신해야 한다). **명명 규칙**: `vl_[ex_]<피처>_<geom>[_nm]_<줌범위>` — `_l`=선, `_a`=면, `_ctln`=중심선, `_bndry`=경계, `_nm`=라벨. 4자리 접미사(예: `_0612`)는 **브이월드 타일 줌 범위**이고, 실제 렌더 줌은 그보다 +1이다(`_0612` → 타일 z6~12 → 렌더 z7~13). 아래 카테고리 표의 "원래 줌 범위"는 이 접미사에서 읽은 값이다(우리 레이어는 이제 대부분 상한을 없앴다 — 2절 참고).
- 각 source-layer가 분기에 쓰는 속성 차원(`dimension`)을 미리 분류해뒀다: `none`(줌만), `s_level`(도로 일반화 단계), `name`/`line_name`(지하철 노선명), `arrfckd_se`(공항 시설 코드).
- **`vl_ex_nrail_l_1116`, `vl_rlroad_ctln_1118`은 채집 대상에서 제외한다** — 두 case 모두 `offsetGeometry(f, ±1.17*r)`로 만드는 복선(선로 해치) 표현이 `geometry: function(...)` 콜백으로 걸려 있어, 값을 캡처할 수 없는 함수라 JSON으로 못 옮긴다. `lib/translate.ts`의 `staticOverrides()`에 원본 값을 그대로 옮겨 하드코딩했다.

### 2. 변환 (`lib/translate.ts`) — Phase 2 재설계

> 처음 버전은 `source-layer × zoom` 조합마다 레이어 하나씩(총 308개), 각각 `minzoom=z, maxzoom=z+1`로 정확히 그 줌 1칸에서만 존재하게 만들었다. 브이월드 원본(OpenLayers) 분기를 기계적으로 그대로 옮긴 결과였는데, 실제로 지도에 올려보니 줌을 바꿀 때마다 레이어가 통째로 사라졌다 나타나며 깜빡였고, 굵기도 계단식으로 끊겼고, 브이월드의 최대 줌(19) 너머로는 아예 안 그려졌다. 지금 버전(46개 레이어)은 이 문제를 구조적으로 고친 것이다.

- **레이어 통합**: `source-layer` × 하위 스타일(케이싱/필 쌍이면 2개) 당 레이어를 **1개**만 만든다. 채집된 모든 줌의 값을 한 레이어 안에 모아 `minzoom`만 지정하고 **`maxzoom`은 원칙적으로 지정하지 않는다** — 확대할수록 도로가 사라지지 않고 계속 넓어져야 한다는 요구사항 때문이다. `vworldTraffic` 소스 자체가 `maxzoom:19`라 그 이상 줌은 MapLibre가 z19 타일을 자동으로 확대 재사용한다(overzoom) — 레이어에서 막지만 않으면 된다.
- **굵기/글자 크기**: `["interpolate", ["linear"], ["zoom"], ...]`로 줌에 따라 연속적으로 커지게 한다. stop 값은 채집된 브이월드 원본 굵기 곡선의 **모양(줌이 오를수록 굵어지는 상대적 위계)은 유지**하되, 전체적으로 배율을 곱하고(`LINE_WIDTH_SCALE`/`ROAD_TEXT_SIZE_SCALE` 등, `translate.ts` 상단 상수) 하한선을 둔다 — 브이월드 원본 픽셀 값은 OpenLayers 캔버스 기준이라 MapLibre에서 보면 얇고 작다.
- **`s_level` 필터**: 도로 일반화 단계(같은 도로를 줌마다 다른 정밀도로 그린 버전)를 가려내는 필터는 레이어를 쪼개는 대신 **표현식 하나**로 처리한다. MapLibre는 `filter` 안의 `["zoom"]`을 벡터 타일이 파싱되는 시점에 그 타일의 정수 줌으로 한 번만 평가한다(연속 프레임마다 재평가하지 않음 — MapLibre 6.0.0 `feature_filter/index.ts` 기준 실측 확인). 그래서 레이어 하나로도 줌마다 다른 일반화 단계를 안정적으로 골라낼 수 있다. 채집 결과 어떤 source-layer가 **모든** 줌에서 `s_level`과 무관하게 항상 같은 스타일이면(예: `vl_ex_snrd_l_1316`) 필터를 아예 안 붙인다.

  **Phase 3 수정** — 처음엔 이 필터를 `["==", ..., ["-", ["floor","zoom"], 1]]`(항상 `s_level == 렌더줌 - 1`)이라는 전역 공식 하나로 뒀는데, 실사용 중 특정 줌에서 특정 도로 등급이 통째로 사라지는 버그가 있었다. 원인: 굵기/글자크기 interpolate에 쓸 "이 줌의 대표 스타일"을 고르는 `pickHitForZoom()`이 `s_level == zoom-1`인 채집 결과를 우선 찾고, 없으면 조용히 다른 값으로 폴백하고 있었다(이 폴백이 필요하다는 사실 자체가 "zoom-1" 공식이 소스레이어마다 항상 성립하진 않는다는 증거다 — 예: `vl_ex_hwrdcenl_l_nm_0818`은 z9~13까지는 `s_level == zoom-1`이지만 z14부터는 `s_level`이 12에서 그대로 멈춘다, 이름 접미사 `_0818`이 뜻하는 원래 구간의 경계). 그런데 필터는 이 폴백과 무관하게 항상 "s_level == zoom-1"을 강제해서, 폴백이 발동한 줌(위 예의 z14 이상)에서는 실제 타일에 그 조건을 만족하는 피처가 없어 아무것도 안 그려졌다. 지금은 별도 공식 없이, 대표 스타일 선택에 이미 쓴 `pickHitForZoom()` 결과(줌별 실제 `s_level`)를 `buildSLevelFilter()`가 그대로 `["match", ["floor","zoom"], ...]` 룩업 테이블로 굽는다 — "이 줌엔 이 스타일"과 "이 줌엔 이 s_level만 그려라"가 항상 같은 근거에서 나오므로 폴백/불일치라는 개념 자체가 사라진다. harvest 최대 줌 이후(오버줌)에도 테이블의 마지막 값을 계속 요구한다(굵기 interpolate가 마지막 stop에서 유지되는 것과 같은 원칙).
- **도로 등급별 최소 줌(`ROAD_CATEGORY_MINZOOM`)**: "몇 줌부터 이 도로 등급을 보여줄지"를 harvest가 우연히 채집한 최초 줌에 맡기지 않고, 표준 웹지도 관례(고속도로가 가장 먼저, 등급이 낮을수록 늦게 등장)에 맞춰 소스레이어 이름 패턴별로 명시 상수를 뒀다. `minzoom = max(harvest 실측 최초 줌, 이 표의 값)`로 적용되므로 harvest가 보장하는 것보다 더 이르게 당겨서 보여줄 수는 없다 — 아래 3절 표의 minzoom이 실제 적용값이다.
- **도로 폴리곤(면) 표현 드롭**: 브이월드는 고줌(z14~)에서 도로를 "면"(`vl_ex_*rda_a_*`, `vl_rodway_bndry_1518`, `vl_ex_ln*_a_*` 등, `translate.ts`의 `DROPPED_SOURCE_LAYERS`)으로 다시 그리는데, 이걸 유지하면 선 스타일과 별도로 튜닝해야 해서 불연속의 원인이 된다. 이 저장소의 OSM 베이스맵(`data/osm-style.json`, VersaTiles)도 도로 면 표현을 안 쓰고 선 굵기를 고줌까지 계속 키우는 것만으로 넓은 도로를 표현한다 — 같은 방식을 따라 폴리곤 표현을 드롭하고, 해당 도로 등급의 선(centerline) 레이어가 `maxzoom` 없이 계속 넓어지며 그 공백을 대신 채우게 했다. **브이월드 도로망 데이터 자체를 버리는 게 아니라, 면 대신 선으로 더 두껍게 그리는 것뿐이다.**
- **지하철 노선명(`name`/`line_name`) 레이어**: 35개 노선마다 색만 다르고 나머지(폭, 폰트 크기 등)는 항상 같다는 걸 원본을 전수 확인해서 알고 있으므로, 노선마다 레이어를 만드는 대신 `match` 표현식 하나로 합친다. 지하철은 같은 실제 노선을 줌 구간을 나눠 두 번(또는 세 번) 채집한 source-layer 체인이 있다(예: `vl_ex_subwln_l_1214`(z13~) → `vl_ex_ssubwln_l_1518`(z16~)) — 앞 구간에까지 `maxzoom`을 생략하면 뒤 구간과 겹쳐 그려지므로, `NAME_KEYED_CHAIN_NEXT_MINZOOM` 표로 체인의 마지막 source-layer만 `maxzoom`을 생략하고 나머지는 다음 구간이 시작하는 줌에서 끊는다.
- **라벨 배색**: 도로명 라벨은 브이월드 원본 배색(흰 글씨 + 도로색과 비슷한 갈색 halo, 대비가 약함)을 버리고 이 저장소 OSM 라벨 관례(진한 색 글씨 + 두껍고 흐린 흰 halo)를 따른다(`ROAD_LABEL_PAINT`). 지하철 노선명 라벨은 흰 글씨 + 노선색 halo를 유지하되 halo를 더 두껍게 키웠다.
- **`line-dasharray` 단위 변환**: OpenLayers의 `lineDash`는 픽셀 단위, MapLibre의 `line-dasharray`는 선 굵기의 배수 단위다 — `dasharrayFromLineDash()`가 이 변환을 한다.
- **스트로크의 `opacity` 키는 무시한다** — 실제 OpenLayers `ol.style.Stroke`에는 `opacity` 옵션이 없어서(원본 코드도 사실상 무시됨), 살리면 브이월드 실제 화면보다 흐리게 나온다. 유효한 알파는 `rgba()` 색상 안에 이미 들어있는 값뿐이다.
- **정렬**: 원본 `zIndex`(OpenLayers 스타일이 명시)를 오름차순으로 정렬해 최종 배열 순서로 삼는다 — MapLibre는 z-index가 없고 배열 순서가 곧 그리기 순서다.

## 카테고리별 확인 가이드

지도(위성 모드 추천 — `#base=satellite`)에서 "지금 뭐가 보이는 건지" 직접 찾아 확인할 때 쓰는 표. 색상은 `translate.ts`에 있는 실제 값(굵기/글자 크기는 줌에 따라 `interpolate`로 커짐 — 아래는 대표값).

| 카테고리 | source-layer(대표) | 색상 | 확인 방법 |
|---|---|---|---|
| 고속도로 | `vl_ex_hwrdcenl_l_0612` | 겨자색 케이싱(`#d2b86e`) + 노란 필(`#f1d481`) | z7+ — 경부고속도로(서울 양재IC~한남IC 구간)를 넓게 확대해서 확인 |
| 도시고속도로 | `vl_ex_cityhwrdcenl_l_0712` | 위와 동일 계열 | z9+ — 강변북로/올림픽대로(한강 변) |
| 국도 | `vl_ex_nardcenl_l_0713` | 갈색 케이싱(`#cdba8e`) + 크림 필(`#efe0b3`) | z9+ — 수도권 외곽 국도(예: 47번 국도 등)에서 확인 |
| 지방도 | `vl_ex_localrdcenl_l_0713` | 옅은 카키 케이싱(`#decc96`) + 크림 필(`#efe7cd`) | z9+ |
| 주요도로 | `vl_ex_mainrdcenl_l_0913` | 베이지 케이싱(`#e2d3ad`) + 아이보리 필(`#f0ebd8`) | z10+ |
| 일반도로 | `vl_ex_snrd_l_1316`, `vl_rodway_ctln_1214` | 회백색(`#cfcabe`) 얇은 선 | z14+ — 서울 종로/을지로 일대 좁은 골목까지 확인됨(실측). 브이월드가 제공하는 지역에 한해 표시되며 모든 동네 골목을 담고 있진 않다 |
| 도로명 라벨 | `vl_ex_hwrdcenl_l_nm_0818`(z9+), `vl_ex_cityhwrdcenl_l_nm_0818`(z10+) 등 | 진한 남색 글씨(`#1f2937`) + 두꺼운 흰 halo | 위 도로들 확대 시 도로명 텍스트가 선을 따라 표시 — Phase 3 필터 수정 전에는 z14 이상에서 사라졌으나 지금은 고줌까지 계속 표시된다(실측) |
| 철도(일반) | `vl_ex_nrail_l_1116`, `vl_rlroad_ctln_1118` | 회색 복선 해치(`#b8b8b8`) / 고속철도 흰 점선 | z12+ — 지상 구간이 있는 경부선/경의선 철로 변에서 확인 |
| 지하철 | `vl_ex_subwln_l_1214`(z13+)/`vl_ex_ssubwln_l_1518`(z16+) | 노선별 실제 색(1호선 남색 `#0052a4`, 2호선 초록 `#00a84d` 등 35개 노선) | 종각역·을지로3가역 일대에서 1·2·3·5호선 동시 확인됨(실측). ⚠️ 브이월드 기본 배경에서는 "도로" 토글 기본값이 꺼져 있어 지하철 노선도 함께 숨겨진다 — 지도 우측 상단 베이스맵 전환 팝오버에서 "도로"를 켜야 보인다(별도 이슈, `lib/map/map-overlays.ts` 참고) |
| 지하철 라벨 | `vl_ex_subwln_l_nm_1414`(z15+) 등 | 흰 글씨 + 노선색 halo | 위 지하철 선을 따라 "1호선" 등 텍스트 |
| 지하철 역사(면) | `vl_ex_subwa_a_1518` | 노선색 반투명 필 | z16+ — 대형 환승역 구내(예: 서울역) |
| 공항시설 | `vl_arrfc_1318`, `vl_arwfc_1618` | 회색·베이지 계열 반투명 폴리곤 | z14+/z17+ — 인천국제공항·김포공항 활주로/터미널 주변 |

## 개발 참고

- **공용 모듈**: `.env.local` 로딩, V-World 스타일 다운로드, 프로젝트 루트 탐색은 `tools/shared/`에 있으며 style-builder/sprite-builder와 공유한다. `tools/shared/download-style.ts`는 스타일명을 인자로 받는다(`"vectorStylePoi"` 기본값, 이 도구는 `"vectorStyleTraffic"`을 넘긴다).
- **재실행 안전성**: `harvest.cjs`는 매번 V-World가 반환한 실제 코드를 실행하므로, V-World가 도로 스타일을 업데이트하면 `pnpm build:traffic-style-builder` 재실행만으로 반영된다(단, `source-layer` 목록 자체가 바뀌면 `harvest.cjs`의 `SOURCE_LAYERS` 배열도 손으로 갱신해야 한다).
- **스프라이트 불필요**: 도로 스타일에는 아이콘이 없다(전부 선/면/텍스트) — POI처럼 `public/sprite/`를 참조하지 않는다.

## 관련 도구

- [style-builder](../style-builder/) — POI 스타일 변환기 (같은 소스 다운로드/파싱 인프라를 공유)
- [sprite-builder](../sprite-builder/) — POI 아이콘 스프라이트 생성 (이 도구는 사용하지 않음)
