# 베이스맵 전환 기능 (브이월드 / 위성 / OSM Shortbread)

## Context

현재 지도는 V-World 벡터 타일 단일 베이스맵만 렌더한다. 우측 상단에 베이스맵 선택 UI를 추가해 **브이월드 기본(default) · 위성사진 · OSM Shortbread** 3종을 전환할 수 있게 한다.

코드베이스는 이미 `setStyle` 기반 베이스맵 전환을 **주석으로 전제**하고 있으나(`components/map/map-context.tsx`, `hooks/use-search-map-layers.ts:56`, `lib/map/layer-lifecycle.ts:5`, `README.md`) 구현이 없다. 이 작업은 그 전제를 실제로 구현하고, 그 과정에서 드러난 3개의 구멍(아래 "전환 시 깨지는 것")을 함께 메운다.

### 사전 검증 결과 (실제 HTTP 요청으로 확인함 — 다시 조사하지 말 것)

| 항목 | 결과 |
|---|---|
| V-World 위성사진 | **제공됨.** `https://api.vworld.kr/req/wmts/1.0.0/{KEY}/Satellite/{z}/{y}/{x}.jpeg` — 현재 프로젝트 키로 z6~**z19** 200 OK. **확장자는 `.jpeg`만 동작**(`.png`는 XML 에러 반환). z20은 없음. 별도 신청 불필요 → 외부 무료 위성 대체재 불필요 |
| V-World 래스터 경로 | 기존 코드의 `/req/wmts/vector/...`(벡터 정렬 배경)와 **다른 엔드포인트**(`/req/wmts/1.0.0/...`). `Base`/`Hybrid`/`midnight`는 `.png`, `Satellite`는 `.jpeg`. `gray`는 미제공 |
| OSM Shortbread 타일 | VersaTiles `https://tiles.versatiles.org/tiles/osm/{z}/{x}/{y}` 200 OK (maxzoom 14, 그 이상 오버줌) |
| OSM Shortbread 스타일 | OSMF는 **스타일 JSON을 호스팅하지 않음.** VersaTiles `colorful`(324 레이어, 168KB, `metadata.license: CC0`)이 사실상 유일한 기성품이며 source-layer 목록이 OSMF tilejson과 정확히 일치 |
| 스타일이 쓰는 폰트 | `noto_sans_regular` / `noto_sans_bold` **2종뿐** |
| 스타일이 쓰는 스프라이트 | 단일 sprite, id=`basics`, icon-image가 전부 `basics:icon-*` 프리픽스 사용 → **sprite id를 `basics`로 유지해야 함** |
| `styledataloading` 발화 시점 | `node_modules/maplibre-gl/dist/maplibre-gl-dev.mjs:13054,13070,13079` — `Style.loadURL`/`loadJSON`/`loadEmpty` 진입 시에만. `addLayer`/`addSource`는 발화 안 함 → **`setStyle` 감지용으로 안전** |

### 확정된 결정 (사용자 승인 완료)

1. **위성**: V-World 위성 래스터 + 기존 509개 POI 심볼 레이어 유지. 라벨 가독성은 위성 래스터 레이어를 살짝 어둡게 해서 확보 (POI 레이어 자체는 손대지 않음)
2. **OSM**: VersaTiles colorful 스타일 + **VersaTiles 타일**을 빌드타임에 저장소로 vendoring, 한글 폰트를 프로젝트 NanumGothic으로 통일
3. **전환**: `map.setStyle()`
4. **UI**: `ReactControl`로 top-right 컨트롤 스택에 추가, 아이콘 버튼 + 팝오버
5. **상태**: URL 해시 `base=` (`layers=`와 동일한 패턴)
6. **줌/경계**: `minZoom: 6` + 한반도 `maxBounds` 3종 모두 그대로 유지

### 전환 시 깨지는 것 (반드시 함께 고칠 것)

| # | 증상 | 원인 | 대응 |
|---|---|---|---|
| A | 데이터 레이어(`dl-*`)가 영구 소실 | `styleReady`가 `style.load`에서 `true`로만 설정되고 내려가지 않아 `useDataLayers` effect가 재실행되지 않음 (`v-world-map.tsx:156-157`) | `styledataloading`에서 `false`로 내림 (Step 5) |
| B | `addLayer(spec, "slot-overlay")` throw | 새 스타일에 앵커 레이어가 없으면 MapLibre가 예외 (`lib/map/data-layer-setup.ts`) | 모든 베이스맵 스타일이 `slot-overlay`를 내려주도록 공유 상수화 (Step 4) |
| C | 검색 결과 핀 / 선택 핀이 사라짐 | `ensureSearchLayers`는 `style.load`에서 재실행되어 소스는 되살아나지만 **비어 있음**. 데이터 주입 effect(`use-search-map-layers.ts:70-74`)의 deps는 스타일 전환으로 바뀌지 않음 | styleEpoch + selected 데이터 ref로 재수화 (Step 7) |

> 참고: `search-*` 레이어와 핀 이미지는 `ensureSearchLayers`가 idempotent + `style.load` 구독이라 **캐리오버가 필요 없다**. `slot-overlay`도 세 스타일 모두가 직접 내려준다. 따라서 **`transformStyle`은 쓰지 않는다** — 넣어봐야 하는 일이 없다. `diff: false`만 지정한다(세 스타일은 공통점이 거의 없어 diff가 무의미하고, diff 경로가 런타임 추가 레이어를 건드릴 때 동작 예측이 어렵다).

---

## 작업 단계

### Step 1 — V-World 래스터 타일 URL 빌더

**파일:** `lib/vworld/config.ts` (수정)

기존 `getVWorldVectorBackgroundUrl`(`/req/wmts/vector/...`) 아래에 일반 래스터 WMTS용 빌더를 추가한다.

```ts
export const VWORLD_RASTER_MIN_ZOOM = 6;
export const VWORLD_RASTER_MAX_ZOOM = 19; // z20부터는 V-World가 XML 에러를 준다

/**
 * 일반 래스터 WMTS — 벡터 정렬 배경(getVWorldVectorBackgroundUrl)과는 **다른 엔드포인트**다.
 * 경로 순서가 {z}/{y}/{x}(행/열)이고, Satellite는 .jpeg / Hybrid는 .png만 응답한다.
 */
export function getVWorldRasterTileUrl(layer: "Satellite" | "Hybrid"): string {
  const ext = layer === "Satellite" ? "jpeg" : "png";
  return `${VWORLD_API_BASE}/req/wmts/1.0.0/${VWORLD_API_KEY}/${layer}/{z}/{y}/{x}.${ext}`;
}
```

- `isVWorldVectorTileUrl`은 `/req/wmts/vector/getTile/` 프리픽스로 판별하므로 이 래스터 URL은 `reverse://` 프로토콜에 걸리지 않는다. **수정 불필요.**
- `v-world-map.tsx:104`의 `WMTSCapabilities.xml` 주석은 그대로 둔다.

### Step 2 — 베이스맵 레지스트리

**파일:** `lib/map/basemaps.ts` (신규)

최근 커밋 `refactor(search): 검색 범위를 SearchScope 판별 유니온으로 정리`의 판별 유니온 관용구를 따른다.

```ts
export const BASEMAP_IDS = ["vworld", "satellite", "osm"] as const;
export type BasemapId = (typeof BASEMAP_IDS)[number];
export const DEFAULT_BASEMAP_ID: BasemapId = "vworld";

export interface BasemapDef {
  id: BasemapId;
  /** 스위처에 보이는 이름 */
  label: string;
  /** 팝오버 항목의 보조 설명 */
  description: string;
  styleUrl: string;
}

export const BASEMAPS: Record<BasemapId, BasemapDef> = { ... };

/** 해시 값 등 신뢰할 수 없는 입력을 안전하게 BasemapId로 좁힌다. */
export function resolveBasemapId(raw: string | null | undefined): BasemapId;
```

styleUrl:
- `vworld` → `/vworld.json?key=${VWORLD_API_KEY}`
- `satellite` → `/vworld.json?key=${VWORLD_API_KEY}&base=satellite`
- `osm` → `/osm.json`

라벨(한국어): `브이월드`, `위성사진`, `OSM`.

### Step 3 — `/vworld.json`에 위성 분기 추가

**파일:** `app/vworld.json/route.ts` (수정)

`?base=vector`(기본) | `satellite` 쿼리를 받는다. 알 수 없는 값은 `vector`로 폴백. 두 분기가 **sprite / glyphs / 509개 POI 레이어 / slot-overlay를 100% 공유**하는 것이 이 설계의 핵심이다(그래서 위성 전환은 아무것도 깨뜨리지 않는다).

- `vworldBase` 소스만 갈아끼운다:
  - `vector`: 현행 유지 (`getVWorldVectorBackgroundUrl("Base")`)
  - `satellite`: `tiles: [getVWorldRasterTileUrl("Satellite")]`, `tileSize: 256`, `minzoom/maxzoom`은 `VWORLD_RASTER_MIN_ZOOM`/`VWORLD_RASTER_MAX_ZOOM`, attribution은 기존 V-World 문자열 그대로
- `vworld-base` 레이어에 위성일 때만 paint 추가 (라벨 대비 확보):
  ```ts
  paint: { "raster-brightness-max": 0.82, "raster-saturation": -0.15 }
  ```
  값은 실제 화면에서 눈으로 보고 조정한다. `raster-brightness-max`를 낮추면 밝은 옥상/구름이 눌려 `#333` 라벨 + 흰 할로가 읽힌다.
- `slot-overlay` 리터럴은 Step 4에서 만들 공유 상수로 교체한다.
- 응답 헤더(`Cache-Control: public, max-age=3600`)는 그대로. 쿼리가 다르면 URL이 달라 캐시가 자연히 분리된다.

### Step 4 — `slot-overlay` 공유 상수

**파일:** `lib/map/slot-overlay.ts` (신규)

`app/vworld.json/route.ts:52-54`의 인라인 리터럴(설명 주석 포함)을 그대로 옮겨 `export const SLOT_OVERLAY_LAYER_ID = "slot-overlay"`와 `export const SLOT_OVERLAY_LAYER: LayerSpecification`을 내보낸다. `/vworld.json`, `/osm.json` 두 라우트와 `lib/map/data-layer-setup.ts`(현재 `"slot-overlay"` 문자열 하드코딩)가 이 상수를 참조하게 한다. 최근 커밋 `fix(search): ... 공유 상수로 묶어`와 같은 취지 — 앵커 id가 한 군데서만 정의되어야 새 스타일 추가 시 누락되지 않는다.

### Step 5 — OSM 스타일 빌드 도구

**파일:** `tools/osm-style-builder/` (신규 — `tools/style-builder/`의 구조·톤을 그대로 복사: `build.ts`, `lib/transform.ts`, `lib/write.ts`, `package.json`, `tsconfig.json`, `README.md`)

`package.json` 스크립트 추가:
```json
"build:osm-style-builder": "tsx tools/osm-style-builder/build.ts",
"build:tools": "pnpm run build:sprite-builder && pnpm run build:style-builder && pnpm run build:osm-style-builder"
```

**동작 (`build.ts`)**

1. `https://tiles.versatiles.org/assets/styles/colorful/style.json` 다운로드
2. 변환 (`lib/transform.ts` — 순수 함수로 분리해 두면 나중에 스타일 교체가 쉽다):
   - **폰트 치환**: 모든 레이어의 `layout["text-font"]` 배열 값을 매핑 — `noto_sans_regular` → `NanumGothic Regular`, `noto_sans_bold` → `NanumGothic Bold`. 매핑에 없는 값이 나오면 `console.warn` 후 `NanumGothic Regular`로 폴백하고, 마지막에 미매핑 목록을 요약 출력한다 (원본 스타일이 갱신돼 폰트가 늘면 조용히 깨지지 않게)
   - **`glyphs` / `sprite` 키 제거** — 런타임 라우트가 `SITE_URL` 기준으로 주입한다
   - `sources` / `layers` / `version` / `name`은 원본 유지 (타일 URL은 VersaTiles 그대로, attribution `© OpenStreetMap contributors`도 그대로 — OSM 표시 의무 충족)
   - `icon-image` 값은 **건드리지 않는다** (`basics:` 프리픽스 유지)
3. `data/osm-style.json`으로 저장 (2-space, 원본 키 순서 유지 — diff 노이즈 방지)
4. 스프라이트 4개 파일을 다운로드해 `public/sprite-osm/basics/`에 저장:
   `sprites.json`, `sprites.png`, `sprites@2x.json`, `sprites@2x.png`
   (원본: `https://tiles.versatiles.org/assets/sprites/basics/<파일명>`)

**README.md**에 반드시 명시할 것: 출처 URL, 스타일 라이선스 CC0(`metadata.license`), 스프라이트 id가 `basics`여야 하는 이유, 폰트 매핑 표, 산출물 목록(`data/osm-style.json`, `public/sprite-osm/basics/*`).

`data/osm-style.json`과 `public/sprite-osm/**`는 **커밋한다** (`data/poi-layers.json`, `public/sprite/*`와 동일한 취급 — `.gitignore` 대상 아님).

**파일:** `lib/map/osm-style.ts` (신규) — `lib/vworld/poi-layers.ts`(12줄)와 똑같은 패턴으로 `data/osm-style.json`을 한 번만 캐스팅해 내보낸다.

### Step 6 — `/osm.json` 라우트

**파일:** `app/osm.json/route.ts` (신규)

`app/vworld.json/route.ts`를 그대로 본뜬다. V-World 키와 무관하므로 `?key` 검사는 없다.

```ts
const style: StyleSpecification = {
  ...OSM_STYLE,
  sprite: [{ id: "basics", url: `${SITE_URL}/sprite-osm/basics/sprites` }],
  glyphs: `${SITE_URL}/font/{fontstack}/{range}.pbf`,
  layers: [...OSM_STYLE.layers, SLOT_OVERLAY_LAYER],
};
```

응답 헤더는 `/vworld.json`과 동일(`Access-Control-Allow-Origin: *`, `Cache-Control: public, max-age=3600`).

> `sprite`를 배열로 주는 것은 MapLibre v6에서 지원되며, id `basics`가 icon-image의 `basics:` 프리픽스와 짝을 이룬다. 여기서 id를 바꾸면 OSM 아이콘이 전부 사라진다.

### Step 7 — 전환 배선 (`styleReady` 라이프사이클)

**파일:** `components/map/v-world-map.tsx` (수정)

1. 초기 스타일을 해시에서 결정:
   ```ts
   migrateLegacyHash();
   const initialBasemap = resolveBasemapId(readHashParam("base"));
   const map = new Map({ style: BASEMAPS[initialBasemap].styleUrl, ... });
   ```
   `hash: "map"`과의 공존은 `layers=`에서 이미 검증된 패턴이다.

2. **핵심 한 줄** — `styleReady`를 내리는 이벤트 추가:
   ```ts
   // setStyle(베이스맵 전환) 시작 시점. 'styledataloading'은 Style.loadURL/loadJSON
   // 진입에서만 발화하고 addLayer/addSource로는 발화하지 않는다.
   // 여기서 false로 내려야 useDataLayers가 옛 스타일이 살아 있는 동안 dl-* 레이어를
   // 정리하고, 이어지는 'style.load'에서 새 스타일에 다시 붙인다.
   map.on("styledataloading", () => setStyleReady(false));
   map.on("style.load", () => setStyleReady(true));   // 기존 줄
   ```
   이 순서 덕분에 teardown이 항상 유효한 스타일 위에서 일어난다. 그래도 `lib/map/layer-lifecycle.ts`의 try/catch 방어는 그대로 둔다.

3. 스위처 컨트롤 등록 — **`NavigationControl`보다 먼저** 호출해 우측 스택 최상단에 오게 한다:
   ```ts
   map.addControl(new ReactControl(BasemapSwitcher, { initialId: initialBasemap }), "top-right");
   map.addControl(new NavigationControl(), "top-right");
   ...
   ```

4. `map.remove()` 시 `setStyleReady(false)`는 기존 `map.on("remove", ...)` 유지.

> 전환 콜백을 컴포넌트로 내려보낼 필요가 **없다**. 스위처는 `map.setStyle(...)`만 부르면 되고, `styleReady` 토글은 위 이벤트가 알아서 처리한다. `ReactControl`이 MapContext에 접근 못 하는 제약(`react-control.tsx:5-12`)을 우회하는 설계가 아니라 애초에 필요가 없어진다.

### Step 8 — 스위처 UI

**파일:** `components/map/basemap/switcher.tsx` (신규)

```tsx
export function BasemapSwitcher({ map, initialId }: { map: MaplibreMap; initialId: BasemapId })
```

- 내부 `useState<BasemapId>(initialId)`. `subscribeHashChange`로 뒤로/앞으로가기 동기화 (`components/map/data/index.tsx:29`와 동일 패턴).
- 선택 시:
  ```ts
  setCurrent(id);
  writeHashParam("base", id === DEFAULT_BASEMAP_ID ? null : id);  // 기본값은 해시에 안 남긴다
  map.setStyle(BASEMAPS[id].styleUrl, { diff: false });
  ```
  이미 선택된 항목을 다시 누르면 `setStyle`을 호출하지 않고 팝오버만 닫는다(불필요한 전체 리로드 방지).
- 마크업: `components/ui/popover.tsx` + `components/ui/button.tsx`, 아이콘은 lucide `Layers`.
  - 트리거: `<Button variant="ghost" size="icon" aria-label="배경지도 선택">` — `layer-toggle.tsx`/`search/index.tsx:269-274`의 `rounded-lg bg-background text-foreground shadow-lg` 톤을 따른다.
  - 팝오버 내용: 3개 항목 세로 목록. 각 항목은 라벨 + `description` + 현재 선택 표시(lucide `Check`). 한국어 문자열, `aria-label` 필수.
- **주의**: `ReactControl`은 별도 React 루트라 `app/layout.tsx:40`의 `TooltipProvider`가 없다. 이 컴포넌트 안에서 `Tooltip`을 쓰지 말 것 (`aria-label`로 충분).
- 팝오버는 base-ui가 `document.body`로 포털하므로 MapLibre 컨트롤 컨테이너에 잘리지 않는다.

### Step 9 — 검색 레이어 재수화

**파일:** `hooks/use-search-map-layers.ts` (수정)

증상 C 해결. 최소 변경:

1. `const [styleEpoch, setStyleEpoch] = useState(0)` 추가
2. 선택 핀 데이터를 ref로 기억: `const selectedDataRef = useRef(EMPTY_RESULT_COLLECTION)` — `handleSelect`에서 `toSelectedFeatureCollection(...)` 결과를, `clearSelection`에서 `EMPTY_RESULT_COLLECTION`을 저장(기존 `setData` 호출은 그대로)
3. `setup` 핸들러(60-67줄)를 확장:
   ```ts
   const setup = () => {
     ensureSearchLayers(map);
     // 소스는 되살아나지만 비어 있다 — 결과 핀은 epoch로 아래 effect를 다시 돌리고,
     // 선택 핀은 콜백에서만 쓰이므로 ref에 담아둔 마지막 값을 되돌려 준다.
     map.getSource<GeoJSONSource>(SELECTED_SOURCE_ID)?.setData(selectedDataRef.current);
     setStyleEpoch((n) => n + 1);
   };
   ```
4. 결과 렌더링 effect(70-74줄) deps에 `styleEpoch` 추가

`hooks/use-geo-search.ts`는 지도를 만지지 않으므로 수정 불필요.

### Step 10 — 문서

- `AGENTS.md`: "Architecture" 절에 베이스맵 3종과 스타일 라우트 2개(`/vworld.json?base=`, `/osm.json`), `lib/map/basemaps.ts`가 단일 진입점이라는 점, `styledataloading`→`style.load`가 데이터 레이어 재구성의 계약이라는 점을 추가. `tools/` 규칙 절에 `build:osm-style-builder` 언급.
- `README.md`: 베이스맵 전환 기능과 OSM/VersaTiles 출처·라이선스 표기.

---

## 검증

테스트 프레임워크가 없으므로 `pnpm lint` + `pnpm build` 통과가 형식 기준이고, 아래 수동 시나리오가 실질 기준이다.

```bash
pnpm build:osm-style-builder   # data/osm-style.json + public/sprite-osm/ 생성 확인
pnpm lint
pnpm build
pnpm dev
```

브라우저에서 `http://localhost:3000`:

1. **위성 전환** — 우측 상단 스위처 → 위성사진. 항공사진이 뜨고 **POI 아이콘·한글 라벨이 그 위에 그대로** 보이는지, 밝은 지역에서도 라벨이 읽히는지. z19까지 확대해 타일이 유지되는지(z19가 최대).
2. **OSM 전환** — 도로/건물/수계가 렌더되고 **지명이 한글 NanumGothic으로** 나오는지, POI 아이콘(`basics:*`)이 깨지지 않는지, 좌하단 attribution에 `© OpenStreetMap contributors`가 뜨는지. z14 이상은 오버줌이라 라벨이 커지는 게 정상.
3. **데이터 레이어 생존 (증상 A/B)** — 화장실·와이파이 레이어를 켠 상태로 3종을 순환 전환. 매번 마커가 다시 나타나야 하고, 콘솔에 `Layer with id "slot-overlay" does not exist` 가 없어야 한다. 클러스터 클릭·상세 팝업도 전환 후 동작해야 한다.
4. **검색 결과 생존 (증상 C)** — 검색 → 결과 핀 표시 → 결과 하나 선택(선택 핀) → 베이스맵 전환. 결과 핀과 선택 핀이 모두 남아야 하고 클릭 시 팝업이 떠야 한다.
5. **해시 왕복** — 위성 선택 후 URL에 `#map=...&base=satellite`가 붙는지, 새로고침 시 위성으로 복원되는지, 브이월드로 되돌리면 `base=`가 사라지는지, 뒤로가기로 이전 베이스맵이 복원되는지.
6. **경계/줌** — 3종 모두 z6 미만 축소 불가, 한반도 밖으로 팬 불가.

콘솔의 `[MapLibre error] Error: Unimplemented type: 4`는 V-World 벡터 타일 재처리에서 늘 나오는 기존 이슈다 — 무시한다(AGENTS.md). 다만 **OSM/위성 모드에서는 이 에러가 안 나와야** 정상이다(`reverse://`가 V-World 벡터 타일에만 걸리므로).

---

## 주의사항 (실행자용)

- Next.js 관련 작업 전에 `node_modules/next/dist/docs/`에서 해당 문서를 먼저 읽는다 (AGENTS.md 최상단 규칙). 특히 새 Route Handler의 쿼리 파라미터/캐싱 동작.
- 커밋 메시지는 한국어 `type(scope): 설명`. 단계별로 쪼개서 커밋할 것 (예: `feat(map): V-World 위성 래스터 베이스맵 추가`, `feat(map): OSM Shortbread 스타일 빌더 추가`, `fix(map): 스타일 전환 시 데이터/검색 레이어 재구성`).
- `data/poi-layers.json`(509 레이어)과 `data/osm-style.json`(324 레이어)은 **빌드 산출물**이다. 손으로 편집하지 말고 빌더를 고친다.
- `tools/` 하위 Python 스크립트 규칙은 이 작업과 무관(모두 TypeScript).
- `pnpm-workspace.yaml`의 `unrs-resolver` 설정은 건드리지 않는다.
- `.env.local`의 `NEXT_PUBLIC_VWORLD_API_KEY`, `NEXT_PUBLIC_SITE_URL`이 없으면 지도가 아예 안 뜬다.
