# 도로(traffic) 레이어 스타일 재설계 (Phase 2)

> Phase 1(도로 벡터 데이터 파이프라인 + 도로/장소 토글)은 이미 구현·병합됨.
> `tools/traffic-style-builder`, `data/traffic-layers.json`, `lib/vworld/traffic-layers.ts`,
> `lib/map/map-overlays.ts`, `hooks/use-map-overlays.ts`, `BasemapSwitcher` 토글 UI 전부 동작 중.
> 이 계획은 **그 결과물의 스타일 품질 문제**를 고치는 후속 작업이다. 데이터 채집(`harvest.cjs`,
> 39개 source-layer 목록, `s_level`/속성 채집 방식)은 그대로 두고, **`translate.ts`가 그 데이터를
> MapLibre 레이어로 "찍어내는" 방식**만 다시 설계한다.

## Context

실제로 지도에 얹어보니 사용자가 6가지 문제를 지적했다:
1. 줌을 바꾸면 도로가 깜빡이듯 나타났다 사라진다.
2. 도로명 라벨이 잘 안 보인다(흰 글씨+도로색과 비슷한 갈색 halo, 글자도 작음) — 줌을 올리면 사라지는 문제와도 연결됨.
3. 어떤 분기로 어떤 도로가 보이는지 지도만 봐서는 알 수 없다 → **브이월드 원본 분기를 기계적으로 그대로 옮기지 말고, 일반적인 지도 서비스처럼 자연스럽게 재설계**해야 한다.
4. MapLibre는 무한 확대가 가능한데 브이월드의 최대 줌(19)에서 도로가 끊긴다 — 더 확대해도 계속 보여야 한다.
5. 지하철 노선 선이 너무 얇다.
6. 지금 뭐가 표시되는지(도로 등급/철도/지하철/공항시설이 각각 어디 있는지) 지도만 봐서는 확인할 방법이 없다.

사용자가 명시적으로 확인해준 전제: **브이월드가 주는 데이터(도로 존재 여부·형상·등급 구분·도로명·지하철 노선명/색)에 우리가 매여 있는 게 아니다.** 폰트 크기·표시 방식·굵기·줌 구간은 우리가 직접 판단해서 더 깔끔하게 다시 그려도 된다는 뜻이다. 단, **road network 데이터 자체(어떤 도로가 어디 있는지)는 계속 브이월드 채집 데이터를 쓴다** — 버리는 건 "브이월드 OpenLayers 코드가 정한 픽셀 값·줌 분기"뿐이다.

## 원인 진단 (조사로 확인)

- **깜빡임(#1)의 구조적 원인**: 현재 `translate.ts`는 `(source-layer, 정확한 정수 줌)` 조합마다 **별도의 MapLibre 레이어**를 만들고 각각 `minzoom: z, maxzoom: z+1`로 정확히 그 줌 1칸에서만 존재하게 했다(`pushDrafts`/`translateNameKeyed`/`staticOverrides` 전부 동일 패턴, 예외 없음). 굵기도 줌마다 별도 고정값이라 줌 경계를 넘을 때마다 **레이어 자체가 사라졌다 새로 생기고, 굵기가 계단식으로 뚝뚝 끊긴다.** 반면 이 저장소의 OSM 베이스맵(`data/osm-style.json`, VersaTiles 원본)은 도로 등급당 레이어 **1개**만 두고 `line-width`/`line-opacity`를 `interpolate`(구 문법 `stops`)로 연속 변화시키며, `minzoom`/`maxzoom` 자체를 아예 안 둔다. 이게 "일반적인 지도"가 하는 방식이고, 이번 재설계의 기준으로 삼는다.
- **라벨 문제(#2)**: 도로명 라벨 3종(`vl_ex_hwrdcenl_l_nm_0818` 등) 전부 `text-color:#ffffff` + `text-halo-color:#a76e33`(갈색) + halo 폭 1 + 크기 9~12px — 브이월드 원본 값을 그대로 복사한 것. OSM 스타일은 진한 남색(`rgb(51,51,68)`) 글씨 + 흰 반투명 halo(폭 2, blur 1)로 어디서나 잘 읽힌다. 라벨도 같은 줌-버킷 구조라 상단 줌(18~20)에서 지오메트리와 함께 사라진다.
- **무한 확대 끊김(#4)**: 308개 레이어 전부 `maxzoom` 상한이 있고(최대 20), 그 이상 줌에서는 아무것도 안 그려진다. `vworldTraffic` **소스**는 이미 `maxzoom:19`로 선언돼 있어 그 이상은 MapLibre가 자동으로 z19 타일을 확대해서 재사용(overzoom)한다 — **레이어에서 `maxzoom`을 안 주기만 하면** 이 소스 자체의 능력을 그대로 쓸 수 있다.
- **지하철 굵기(#5)**: 현재 2px/2.25px 고정. 철도 해치(`nrail`/`rlroad_ctln`)는 폭 4~4.5인 것과 비교해도 얇다.
- **`filter`에 `["zoom"]` 사용 가능 여부 확인(설계 근거)**: MapLibre 6.0.0 기준(`node_modules/maplibre-gl`) `filter`는 `["zoom"]`을 합법적으로 쓸 수 있고, **벡터 타일 파싱 시점에 그 타일의 정수 줌 한 번만 평가**된다(연속적인 프레임마다 재평가 안 됨 — `feature_filter/index.ts`, worker의 `WorkerTile.zoom`). 즉 `s_level == zoom - 1`이라는 브이월드 자체 불변식을, 줌마다 레이어를 쪼개지 않고 **필터 표현식 하나**로 처리할 수 있다:
  ```js
  ["==", ["to-number", ["get", "s_level"]], ["-", ["floor", ["zoom"]], 1]]
  ```
  이 필터는 각 타일이 파싱될 때 그 타일의 줌 기준으로 고정 평가되므로, 연속 줌 중에도 안정적이다(도구 배지: 실측 확인된 MapLibre 동작).

## 설계 방향

`tools/traffic-style-builder/lib/translate.ts`의 **레이어 생성 전략을 "줌마다 레이어 1개"에서 "카테고리(도로 등급/철도/지하철/공항)당 레이어 1~2개, 전체 줌 구간을 `interpolate`로 연속 표현"으로 바꾼다.** `harvest.cjs`(채집 로직·39개 source-layer 목록·`s_level`/속성 후보)는 그대로 둔다 — 바뀌는 건 채집된 데이터를 레이어로 "찍어내는" 방식뿐이다.

### 1) 줌 버킷 통합 — `pushDrafts` 계열 재작성

`(sourceLayer, dimension)`별로 harvest 결과를 줌 전체에 걸쳐 한 번에 모아, **레이어 1개**를 만든다:
- **`s_level` 차원**(도로 중심선/라벨 대부분): 위 필터 표현식 하나로 대체. `line-width`/`text-size`는 harvest로 채집된 `(줌 → 값)` 쌍들을 정렬해 `interpolate` stop으로 변환한다 — **브이월드가 의도한 상대적 굵기 위계(줌이 오를수록 굵어지는 곡선 모양)는 그대로 살리되**, 전체적으로 스케일업(가독성 문제 해결을 위해 배율 적용, 정확한 배율은 구현 중 시각 확인하며 조정)한다.
- **`none` 차원**: 필터 없이 harvest된 최저~최고 줌을 span으로 잡고 굵기/투명도를 interpolate.
- **`arrfckd_se`(공항시설)**: 기존처럼 시그니처로 클러스터링하되, 줌별로 반복하지 않고 클러스터당 레이어 1개(전체 줌 span)로.
- **`name`/`line_name`(지하철)**: 기존 `match` 표현식 유지(35개 노선 색 — 이건 이미 잘 설계돼 있음), 다만 줄 수를 줄여 **레이어 1개**(현재는 줌마다 반복)로, 굵기도 interpolate.

모든 케이스에서 **`maxzoom`을 지정하지 않는다** — `minzoom`만 harvest 최저 줌으로 두고, 그 이상은 interpolate의 마지막 stop이 자연히 유지되며 무한 확대까지 그려진다(문제 #4 해결).

### 2) 도로 폴리곤(면) 표현 제거 검토

현재 고줌(z14~20)에서 도로를 "선"이 아니라 "면"(`vl_ex_*rda_a_*`, `vl_rodway_bndry_1518`, `vl_ex_ln*_a_*` 등, 약 34개 레이어)으로 바꿔 그리는데, 이게 선 스타일과 별도로 튜닝해야 해서 불연속의 또 다른 원인이 된다. OSM 스타일은 도로 면 표현을 아예 안 쓰고 **선 굵기를 고줌에서 계속 키우는 것만으로 "면처럼 넓은 도로"를 표현**한다(고속도로 z18에서 36px, z20에서 80px). 이 저장소도 같은 방식을 따라 **폴리곤 도로 표현을 드롭하고, 해당 도로 등급의 선 굵기 interpolate를 고줌까지 계속 키우는 것으로 대체**한다. (자문자답: 이건 "브이월드 데이터를 버리는 것"이 아니라 "같은 도로를 면 대신 선으로, 더 두껍게 그리는 것" — 어떤 도로가 어디 있는지는 여전히 브이월드 채집 데이터 그대로 씀.)

### 3) 도로/지하철 라벨 재설계

- 도로명 라벨: `text-color`/`text-halo-color`를 OSM 스타일 관례(진한 색 글씨 + 두껍고 흐린 흰 halo, `text-halo-width`↑, `text-halo-blur` 추가)로 교체해 가독성을 높인다. 위성사진 위에서도 읽혀야 하므로 실측 확인 필요(브라우저로 직접 확인하며 조정 — 필요하면 `lib/map/sea-labels.ts`의 `SeaLabelVariant("light"|"satellite")` 패턴처럼 베이스맵별 색 분기를 검토하되, 우선은 단일 배색으로 시도 후 부족하면 그 패턴을 가져온다).
- `text-size`: 현재 9~12px 고정 대신 `interpolate`로 줌에 따라 자연스럽게 커지게 하고, 최소 크기 자체를 키운다.
- 지하철 라벨도 같은 방식으로 줌 span 통합 + 폰트 크기 확대. 노선색 halo(`match` 표현식)는 이미 실측 확인상 가독성이 괜찮았으므로 유지하되 halo 폭을 키운다.
- 모든 라벨 레이어도 `maxzoom` 제거.

### 4) 지하철 선 굵기

`vl_ex_subwln_l_1214`/`vl_ex_ssubwln_l_1518`의 폭을 현재 2/2.25px에서 눈에 띄게 키운다(정확한 값은 구현 중 브라우저로 확인). `staticOverrides()`(철도 복선 해치: `vl_ex_nrail_l_1116`, `vl_rlroad_ctln_1118`)도 줌마다 반복 생성하던 것을 **레이어 3~6개로 통합**(폭 자체는 줌에 안 따라 변하므로 interpolate 불필요, 그냥 줌 구간 하나로 합치고 `maxzoom` 제거).

### 5) "뭐가 표시되는지 알기 어렵다" — 문서로 해결 (UI 추가 없음)

`tools/traffic-style-builder/README.md`에 사용자가 **지도에서 직접 찾아 확인**할 수 있는 표를 추가한다: 카테고리(고속도로/도시고속도로/국도/지방도/주요도로/일반도로/도로명 라벨/철도/지하철/지하철 라벨/공항시설) | 대표 source-layer | 색상 | **어느 줌·어느 실제 장소에서 확인 가능한지**(예: "고속도로 — 노란 굵은 선, z8 근처에서 경부고속도로 서울~수원 구간에서 확인 가능"). `harvest.cjs` 상단에도 39개 source-layer 이름의 명명 규칙(접미사 `_0612`=타일 줌 6~12/렌더 줄 7~13 등, 지금은 문서화가 없음)을 코드 주석으로 보강한다.

## 건드릴 파일

- `tools/traffic-style-builder/lib/translate.ts` — 핵심. `pushDrafts`/`translateNoneOrSLevel`/`translateArrfckd`/`translateNameKeyed`/`staticOverrides`를 "줌당 레이어" → "카테고리당 레이어 + interpolate + zoom-filter" 구조로 재작성.
- `tools/traffic-style-builder/lib/harvest.cjs` — 로직 변경 없음, 명명 규칙 설명 주석만 추가.
- `tools/traffic-style-builder/README.md` — 카테고리/색상/확인 방법 표 추가, 기존 "줌마다 레이어" 설명을 새 구조에 맞게 갱신.
- `data/traffic-layers.json` — `pnpm build:traffic-style-builder` 재실행으로 재생성(레이어 수가 308개에서 크게(대략 수십 개 규모로) 줄어들 것으로 예상).
- `AGENTS.md` — traffic 파이프라인 설명 문장 중 "레이어 수/구조" 관련 서술이 있다면 갱신.

## 하지 않는 것

- `harvest.cjs`의 채집 로직·39개 source-layer 목록·확률 범위는 안 건드린다(데이터 자체는 그대로).
- 인앱 범례 UI는 추가하지 않는다(사용자가 "문서만"으로 확답).
- POI(`data/poi-layers.json`) 쪽은 이번 범위 밖.

## 검증

1. `pnpm build:traffic-style-builder` 재실행 — 콘솔에 레이어 수 로그(현재 308개 → 대폭 감소 확인).
2. `pnpm lint && pnpm build` 통과.
3. `pnpm dev` + Claude-in-Chrome으로 실제 확인:
   - 위성 모드에서 z7→z20까지 한 단계씩 올리며 도로 굵기가 **끊기지 않고 연속으로** 커지는지, 사라지는 구간이 없는지.
   - z20을 넘어 계속 확대해도 도로가 유지되는지(overzoom).
   - 도로명 라벨이 위성/브이월드/OSM 각각에서 눈에 띄게 읽히는지.
   - 지하철 노선이 이전보다 확실히 두꺼워졌는지, 노선색 구분이 유지되는지.
   - 철도 해치(복선 표현), 공항 시설(인천공항 등)이 README에 적힌 줌·장소에서 실제로 확인되는지.
   - 콘솔의 `Unimplemented type: 4`는 기존 이슈이므로 무시.
