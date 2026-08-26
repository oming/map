# 가독성 리팩터링 — 남은 작업

2026-08-22에 "다른 숙련된 개발자가 읽었을 때 자연스럽게 이해할 수 있는 코드"를 목표로 1차
리팩터링을 진행했다. 이 문서는 **그때 의도적으로 남긴 항목들**과, 이후 작업에 필요한 검증
절차·금지 사항을 담는다. 각 항목은 독립적이라 원하는 것만 골라 실행하면 된다.

착수 전 항상 [§C-1 baseline](#c-1-baseline-변경-전에-반드시-먼저)을 먼저 찍어서 "기존에 있던
문제"와 "이번에 만든 문제"를 구분할 것.

---

## 0. 1차에서 한 일 (요약)

기능·API 호출·데이터 구조·UI는 그대로 두고 구조와 타입만 정리했다.

- **타입 경계 세우기** — 앱에 하나뿐이던 `any`(V-World 검색 응답 파싱) 제거,
  `SearchResultProperties` 도입으로 GeoJSON properties 왕복 캐스팅 제거, 데이터셋 5종에
  properties 인터페이스 도입
- **책임 분리** — `use-search-map-layers.ts` 475→196줄, `use-data-layers.ts`의 225줄짜리
  단일 effect를 "MapLibre 명령"과 "React 상태/상호작용"으로 분리
- **중복 제거** — 바깥 클릭 감지·커서 처리·POI 레이어 캐스팅·`mapWithConcurrency`·
  `Feature` 인터페이스(3중 복제)
- **죽은 코드/의미 없는 주석 제거** — 미사용 export, 미구현 `SourceSpec` 슬롯,
  파일명 헤더 주석 10개, 스캐폴딩 잔재 주석
- **`ReactControl` 타입 우회 수술** — 별도 React 루트 구조는 유지한 채 리플렉션과
  `Record<string, unknown>` 캐스팅만 제거

검증: `pnpm build` 통과, `pnpm lint` 6→3 problems, 재생성한 GeoJSON 5종 + 매니페스트
바이트 동일, 브라우저 수동 확인 전 항목 통과.

### 새로 생긴 파일

| 파일 | 역할 |
|---|---|
| `lib/map/search-layers.ts` | 검색 결과/선택 소스·레이어 스펙, `SearchResultProperties`, GeoJSON 변환, 팝업 DOM, `indexToLabel` |
| `lib/map/data-layer-setup.ts` | `DataLayerDef` → MapLibre 소스/레이어/핀 이미지 + teardown |
| `lib/map/outside-click.ts` | 지도 빈 곳 클릭 감지 (팝업/spiderfy 공용) |
| `lib/map/cursor.ts` | 레이어 위 pointer 커서 (검색/데이터 레이어 공용) |
| `lib/vworld/poi-layers.ts` | `data/poi-layers.json`의 타입 단언을 한 곳으로 (`POI_LAYERS`, `POI_LAYER_IDS`) |

데이터셋 정의(`lib/map/datasets/*.ts`)는 각자 properties 인터페이스와
`satisfies DetailFieldsSchemaFor<XxxProperties>`를 갖는다 — `titleKey`/`overrides`/
`hiddenKeys`/`popupFields`의 키 오타가 컴파일 에러로 잡힌다(전에는 조용히 무시됐다).
**새 데이터셋을 추가할 때도 같은 형태로 쓸 것.**

---

## A. 결정이 필요한 것

### A-1. `build-restaurant.ts`를 레시피 파이프라인으로 전환할지

**현재**: 전환하지 **않았다.** 실제 결함이었던 복붙 중복(`mapWithConcurrency`, `Feature`
인터페이스)만 제거하고 독립 스크립트로 유지했다.

**전환하지 않은 이유** (다시 논의한다면 이 근거부터 검토):

1. `tools/data-builder/lib/markdown-table.ts`는 전부 이 데이터셋 전용이다 — `RestaurantRow`,
   네이버 지도 링크에서 주소를 뽑는 `decodeNaverSearchAddress`. `InputFormat`에
   `"markdown-table"`을 추가하면 **없는 범용성을 주장**하게 된다. (같은 이유로 `SourceSpec`의
   미구현 `pmtiles`/`api` 슬롯을 이번에 제거했다.)
2. `tools/data-builder/README.md`가 이미 독립 스크립트인 이유를 명시하고 있다 —
   *"마크다운 표라는 단발성 입력 형식이라 레시피 시스템에 넣지 않고 독립 스크립트로 유지"*.
   우연히 갈라진 게 아니라 의도된 설계다.

**그래도 전환한다면** — 출력이 바뀌면 안 되므로:

- `id: Number(pick(row, "rank"))` — 현재 `id`는 **number**다(문자열 아님)
- properties 키 순서를 `{id, name, address, category, phone, naverUrl}` 그대로 유지
  (`JSON.stringify`가 삽입 순서를 그대로 쓰므로 순서가 바뀌면 해시가 달라진다)
- dedup 없는 레시피는 원본 행 순서를 유지한다(`lib/runner.ts`) — 그대로 두면 된다
- `package.json`의 `build:data-builder:restaurant`를 `tsx tools/data-builder/run.ts restaurant-suwon`으로
- 검증은 [§C-3](#c-3-데이터-빌더-출력-동일성-바이트-단위-증명)

**더 나은 대안일 수 있는 것**: `markdown-table.ts`에서 범용 표 파싱(`splitRow`,
`isMeaningful`)과 restaurant 전용 컬럼 매핑을 분리한 뒤 전환. 그러면 `InputFormat`이
정직해진다. 다만 작업량이 늘고 이득은 빌드 스크립트 하나에만 미친다.

### A-2. 페이지네이션 리셋 동작 변경을 되돌릴지

**바꾼 것**: `components/map/search/index.tsx` — 검색어 변경 시 페이지 리셋을 effect에서
`handleSubmit`/`handleClear`(= `searchQuery`가 바뀌는 유일한 두 곳)로 옮겼다.

**결과**: 전에는 새 검색 시 `(새 검색어 + 이전 페이지)`로 요청이 한 번 나갔다가 리셋됐다.
지금은 한 번에 배치되어 낭비 요청과 짧은 깜빡임이 없다. `eslint-disable
react-hooks/set-state-in-effect` 하나도 함께 사라졌다.

**되돌리려면**: `resetPagination()` 호출 2개를 지우고
`useEffect(() => { setPlacePage(1); setAddressPage(1); }, [searchQuery])`를 복원(+ eslint-disable 주석).

---

## B. 동작 변경이라 1차 범위에서 뺀 것

### ~~B-1. `PIN_LABELS` 30개 고정 — 잠재 버그~~ ✅ 2026-08-22 해결

`lib/search-config.ts`의 `MAX_SEARCH_RESULT_SIZE = 30`을 `app/api/geo-search/route.ts`의
`size` clamp와 `lib/map/search-layers.ts`의 `PIN_LABELS` 길이가 함께 참조한다. 위 (b)안에
해당하되, 두 값을 상수 하나로 묶어 **구조적으로 어긋날 수 없게** 만든 형태다. 페이지당
결과 수를 늘리려면 이 상수만 올리면 핀 이미지도 따라온다.

브라우저에서 `size=50`으로 요청해 확인: API가 30건으로 clamp되고, 등록된 핀 이미지
90개(3색 × 30라벨)가 필요분과 정확히 일치하며 누락 0, A~Z 다음 27·28·29·30 라벨 핀이
지도에 정상 렌더된다.

### B-2. `addProtocol`에 짝이 되는 `removeProtocol`이 없다

- **위치**: `components/map/v-world-map.tsx`의 `registerReverseProtocol()`
- **현재**: 왜 해제하지 않는지 주석으로 남겨뒀다 — 재등록은 덮어쓰기라 무해하고, 해제
  타이밍을 잘못 잡으면 아직 살아 있는 타일 요청이 깨진다.
- **다룬다면**: 언마운트 시 진행 중 요청이 없음을 보장할 방법이 필요하다. 현재 구조에서는
  이득보다 위험이 크다고 판단해 보류했다.

### B-3. 검색 팝업만 imperative DOM

- **위치**: `lib/map/search-layers.ts`의 `buildResultPopupContent`
- **문제**: 데이터 레이어 팝업(`components/map/data/detail-popup.tsx`)은 React 루트를 Popup에
  렌더하는데, 검색 팝업만 `document.createElement`로 조립한다. 같은 문제에 두 가지 해법.
- **안 고친 이유**: DOM 구조와 스타일이 바뀐다(= 시각적 회귀 위험). 그리고 검색 팝업은
  텍스트 세 줄이라 별도 React 루트를 띄울 이유가 약하다 — 그 판단을 코드 주석으로 남겨뒀다.
  렌더링 전략 자체가 달라서 기계적 dedup이 아니라 별도 설계 작업이 필요하다.
- **함께 알아둘 것**: `buildResultPopupContent`는 앱 전체가 Tailwind 클래스를 쓰는 것과 달리
  `el.style.fontWeight = "600"` 같은 **인라인 스타일을 쓰는 유일한 곳**이다. 다음에 손댈 때는
  스타일 방식도 Tailwind로 함께 맞추는 게 좋다.
- **통일한다면** DetailPopup 쪽 패턴으로 맞추고 전/후 스크린샷 비교가 필요하다.

### B-4. 검색 레이어의 z-order 규칙이 데이터 레이어와 다르다

- **위치**: `lib/map/search-layers.ts`의 `ensureSearchLayers`
- **현재**: 데이터 레이어와 spiderfy leg는 `addLayer(spec, "slot-overlay")` 앵커를 쓰는데
  검색 레이어는 `beforeId` 없이 추가한다(→ 항상 최상단). 코드에는 "검색 핀은 사용자가 방금
  요청한 결과라 최상단이어야 한다"는 근거를 적어뒀지만 **원저자 의도인지는 미확인**이다.
- **할 일**: 의도가 맞는지 확인. 아니라면 `"slot-overlay"` 앵커를 쓰도록 통일.

### B-5. shadcn 생성 파일의 lint 에러 2건

`components/ui/carousel.tsx:98`, `hooks/use-mobile.ts:14` — 둘 다
`react-hooks/set-state-in-effect`. shadcn 생성물이라 1차 범위에서 제외했다. 다만
`use-mobile.ts`는 사실상 프로젝트 코드에 가까우니 고칠 여지가 있다(구독 콜백 안에서만
setState 하도록).

### B-6. `v-world-map.tsx`의 exhaustive-deps 경고

`useEffect has a missing dependency: 'mapInstance'` — **리팩터링 이전부터 있던 경고**.
마운트 effect가 `[]` deps로 `mapInstance` 가드를 읽는다. 실질적으로 무해하지만 경고는 남아 있다.

---

## C. 검증 방법 (모든 작업 공통)

### C-1. baseline (변경 **전에** 반드시 먼저)

```bash
pnpm build          # 통과해야 정상
pnpm lint           # 2026-08-22 기준 baseline: 3 problems (2 errors, 1 warning)
```

baseline 3건의 정체는 [§B-5](#b-5-shadcn-생성-파일의-lint-에러-2건),
[§B-6](#b-6-v-world-maptsx의-exhaustive-deps-경고).
**이보다 늘어나면 이번에 만든 문제다.**

### C-2. 빌드 산출물

`pnpm build`의 Route 표가 baseline과 같아야 한다:

```
┌ ○ /          ├ ○ /_not-found      ├ ƒ /api/geo-search      └ ƒ /vworld.json
```

### C-3. 데이터 빌더 출력 동일성 (바이트 단위 증명)

`tools/`를 건드렸다면 필수. 입력 파일 4개와 `cache/geocode.json`이 로컬에 있어 재현 가능하다.

```bash
pnpm build:data-builder toilet-suwon
pnpm build:data-builder toilet-gyeonggi
pnpm build:data-builder wifi-suwon
pnpm build:data-builder:restaurant
git diff --exit-code -- lib/map/datasets/data-manifest.json public/data/ && echo PASS || echo FAIL
```

2026-08-22 기준 매니페스트(이 값이 바뀌지 않아야 한다):

```
festival 3a381ba0a6 · restaurant-suwon 52d1edcd1e · toilet-gyeonggi fabe27753d
toilet-suwon 4356901e8e · wifi-suwon 4c1d412fbe
```

- **festival은 재실행하지 말 것** — 종료된 축제를 실행 시점 기준으로 걸러내므로 출력이
  정당하게 달라진다(README에 명시).
- `tools/data-builder/cache/*.stats.json`은 지오코딩 캐시가 warm이냐 cold냐에 따라 매번
  달라진다. `featuresWritten`/`droppedNoCoord`만 같으면 정상이고, 나머지는
  `git checkout`으로 되돌리면 된다.

### C-4. 브라우저 수동 확인 (`pnpm dev` → localhost:3000)

- **검색**: 입력 → 제출 → 장소/주소 탭 → A~J 라벨 핀 → 결과 클릭 시 flyTo + 빨간 핀 →
  팝업 → 클러스터 클릭 확대 → 페이지네이션 → X로 초기화
- **"이 위치에서 검색"**: 결과 클릭(flyTo) **직후에는 버튼이 뜨면 안 된다.**
  수동 팬/줌 이후에만 나타나야 한다 (`isProgrammaticMoveRef` — 가장 깨지기 쉬운 지점)
- **데이터 레이어**: 5개를 토글 on/off 반복 → 유령 핀 없음, 콘솔에
  `Style is not done loading` 없음
- **spiderfy**: 겹친 핀 클릭 → 원형 펼침(원본 핀은 숨김) → leg 클릭 시 강조 + 팝업이
  **anchor가 아니라 클릭한 leg 위치**에 뜸 → 같은 지점 재클릭 시 닫힘 → 바깥 클릭/패닝 시 닫힘
- **상세**: 팝업 → "상세보기" → Sheet에 전체 필드 + 출처. 전체화면에서도 Sheet가 보여야 함
- **해시**: `#map=13/37.2634/127.0287&layers=toilet-suwon,restaurant-suwon`로 직접 진입 →
  레이어 2개가 복원되고 토글 버튼이 눌린 상태여야 함. 뒤로가기와 구버전 `#13/37.5/127.0`
  링크 마이그레이션도 확인
- **무시할 것**: `[MapLibre error] Error: Unimplemented type: 4`는 V-World 벡터타일 재처리에서
  항상 나는 **기존 이슈**다(AGENTS.md에 명시). 원인을 조사하지 말 것.

### C-5. 중단 조건

아래 중 하나라도 나오면 멈추고 먼저 보고할 것:

- C-4 항목 중 동작이 달라진 것
- `data-manifest.json` 해시 변경
- baseline(3건)에 없던 콘솔 에러/경고

---

## D. 건드리지 말 것 (1차 때 판단 근거까지 확인 완료)

- **`lib/map/click-router.ts`** — 우선순위 클릭 라우터. 발상과 구현 모두 명확하다.
- **`lib/map/layer-lifecycle.ts`** — 레이어 → 소스 → 이미지 제거 순서와 try/catch 이유가
  주석에 정확히 적혀 있다.
- **`lib/map/hash-state.ts`** — MapLibre Hash와의 상호작용이 미묘하다.
- **`isProgrammaticMoveRef` 로직**(`hooks/use-search-map-layers.ts`) — 정확하지만 취약하다.
  파일을 옮기더라도 **로직은 글자 그대로 유지**할 것.
- **`v-world-map.tsx`의 `feature: (index) => layer.feature(index)` 래퍼** — no-op처럼 보이지만
  지우면 타일이 빈 채로 나온다(스프레드가 프로토타입 메서드를 잃는다). 코드에 주석이 있다.
- **`ensureSearchLayers` ↔ `addDataLayer` 통합** — 겉모습만 비슷하고 변경 이유가 다르다
  (검색은 라벨 핀 + 탭 색상, 데이터 레이어는 아이콘 핀 + feature-state 기반 spiderfy 숨김).
  범용 함수로 합치지 말 것.
- **클러스터 확대 로직 통합** — 검색 쪽만 `isProgrammaticMoveRef`를 세팅해야 해서, 합치면
  플래그 콜백 매개변수가 생긴다. 각자 두는 게 맞다.
- **`ReactControl`의 별도 React 루트 구조** — MapLibre에 컨트롤을 추가하는 정식 방식이라 유지한다.
  그 결과 `Search`는 `MapContext`(`useMap`/`useStyleReady`)를 쓸 수 없어
  `use-search-map-layers.ts`가 `style.load`를 직접 구독한다 — 버그가 아니라 이 구조의 귀결이다.
- **`useMap()`의 throw 분기** — 추후 사용 예정. 미사용이라고 지우지 말 것.
- **`components/ui/*`의 미사용 shadcn 컴포넌트 ~50개와 전용 의존성**(recharts, cmdk,
  react-day-picker 등) — **사용자가 유지하기로 결정했다.** 미사용이라고 제거 제안하지 말 것.
- **`lib/map/datasets/*.ts`의 factory화** — 데이터셋 5개 규모에서는 이득이 없고, 필드별
  override가 파일마다 달라 factory가 오히려 유연성을 해친다.
- **`build-festival.ts`를 레시피로 전환** — `runRecipe`는 로컬 입력 파일 존재를 전제하는데
  festival은 원격 페이징 API가 소스라 `BuildRecipe`에 새 source variant(`kind: "fetch"` 등)를
  추가해야 한다. 데이터셋 하나를 위한 대규모 작업이라 ROI가 낮다. standalone 유지.
- **`use-spiderfy.ts`의 촘촘한 주석** — 정리 대상이 아니다. 코드가 말해주지 않는 함정
  (MapLibre가 Marker 위치를 `element.style.transform`으로 옮기므로 강조 효과가 이를 덮어쓰면
  마커가 사라진다 등)을 짚고 있어 대부분 정당하다. 이 파일을 건드릴 때 주석까지 쳐내지 말 것.
