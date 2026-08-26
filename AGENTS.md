<!-- BEGIN:nextjs-agent-rules -->

# Next.js: ALWAYS read docs before coding

Before any Next.js work, find and read the relevant doc in `node_modules/next/dist/docs/`. Your training data is outdated — the docs are the source of truth.

<!-- END:nextjs-agent-rules -->

# Project Instructions

## Commands

- `pnpm dev` / `pnpm build` / `pnpm lint`
- 테스트 프레임워크 없음 — `pnpm lint`와 `pnpm build` 통과가 완료 기준.

## Architecture

- 지도는 클라이언트 전용. `components/map/v-world-map.tsx`는 `ssr: false`로만 로드한다 (`app/map-no-ssr.tsx`).
- `app/vworld.json/route.ts`가 요청마다 `data/poi-layers.json` + `lib/vworld/traffic-style.ts` + `lib/vworld/config.ts`를 읽어 MapLibre 스타일을 생성한다. POI/도로 레이어나 타일 소스를 바꾸면 관련 파일을 함께 수정한다.
- 도로(traffic) 스타일은 **`lib/vworld/traffic-style.ts`(v2)가 유일한 현역**이다 — 실제 타일을 전국 8개 지점 × 줌 6~19로 받아 디코딩한 실측 위에 손으로 쓴 표준 MapLibre 스타일이고, 두 스타일 라우트가 모두 이걸 쓴다. 지하철 노선 35개의 이름/색 표는 `lib/vworld/subway-lines.ts`. 실측으로 드러난 제약(`nsid_data.` 접두사 이중 등록, 존재하지 않는 소스레이어, 고줌에서 도로는 선이 아니라 면, `s_level = min(floor(zoom) - 1, maxSLevel)`)은 파일 상단 주석에 근거와 함께 정리돼 있으니 이 파일을 고치기 전에 반드시 읽는다. 특히 두 가지: **이름(`_nm_`) 레이어도 지오메트리 레이어와 같은 `s_level` 공식(maxSLevel=12)을 그대로 쓴다** — 여기서 더 거친 티어를 강제하면 글자가 겹치는 걸 넘어 산길 급커브에서 라벨이 실제 도로에서 수백 미터 벗어난 위치에 찍힌다(점이 적어 코너를 커팅하기 때문). z14 이상 일부 타일에 s_level=12가 없어 라벨이 종종 빠지는 대가가 있지만 V-World 공식 웹지도도 그렇게 동작한다 — 없는 라벨이 틀린 위치보다 낫다. 그리고 **z16 이상에는 도로 선 레이어가 없어 면(`fill-opacity`)이 곧 도로 전체의 투명도**다.
- 도로명은 **고속도로·도시고속도로만** 있다 — 국도·지방도·주요도로·일반도로 이름은 V-World traffic 타일에 아예 없고, V-World 벡터 레이어는 `poi`/`traffic` 둘뿐이라 우회할 소스도 없다(`docs/백터_API.md`). 시내 도로명이 보여야 하는 요구가 오면 자체 라벨을 가진 OSM 베이스맵으로 안내한다. `app/osm.json`이 traffic을 OSM 심볼 레이어 **앞**에 끼워 넣는 건 이 OSM 라벨을 살려 두기 위해서다.
- `tools/traffic-style-builder` + `data/traffic-layers.json` + `lib/vworld/traffic-layers.ts`는 **v1(자동 채집본)이며 현재 앱이 쓰지 않는다.** V-World `vectorStyleTraffic`(OpenLayers 명령형 스타일 함수 `fnKaisStyle`)을 실행해 채집·변환한 빌드 산출물이라 원본 대조·원복용으로만 남겨 뒀다. 손으로 편집하지 말고 `pnpm build:traffic-style-builder`로 재생성한다(사용법은 `tools/traffic-style-builder/README.md`). 도로가 안 보인다고 이쪽을 고치지 말 것 — 화면에 나가는 건 v2다.
- `reverse://` 프로토콜(`v-world-map.tsx`)이 V-World **POI** 벡터 타일 응답만 가로채 클라이언트에서 재처리한다(`isVWorldPoiTileUrl`). 타일이 안 보이면 여기부터 확인한다. **traffic 타일은 이 프로토콜을 절대 타면 안 된다** — traffic 타일의 레이어명(`vl_ex_hwrdcenl_l_0612` 등)은 그 자체가 스타일이 참조하는 키라, POI처럼 전부 `"poi"`로 리네이밍하면 스타일 매칭이 깨진다.
- 콘솔에 반복적으로 뜨는 `[MapLibre error] Error: Unimplemented type: 4`는 위 벡터 타일 재처리 과정에서 발생하는 기존 PBF 디코딩 이슈이며 화면 렌더링에는 영향 없음. 새 변경과 무관하게 항상 나타나므로 원인 조사/수정 시도하지 말고 무시한다.
- `useMap()`(`components/map/map-context.tsx`)은 `VWorldMap` 하위에서만 동작한다.
- `lib/site.ts`가 사이트 전역 상수(`SITE_URL`, 이름/설명/키워드)의 **유일한 진입점**이다. `process.env.NEXT_PUBLIC_SITE_URL`을 다른 파일에서 다시 읽지 말 것 — 폴백이 갈리면 canonical URL과 스타일 JSON의 `sprite`/`glyphs` 호스트가 어긋난다. SEO 메타데이터 라우트(`app/sitemap.ts`, `app/robots.ts`, `app/manifest.ts`, `app/icon.tsx`, `app/apple-icon.tsx`, `app/opengraph-image.tsx`)와 스타일 라우트가 모두 여기서 읽는다.
- `/api/geo-search`가 정의하는 `GeoSearchItem` 타입을 `hooks/use-geo-search.ts`, `hooks/use-search-map-layers.ts`가 그대로 소비한다. 응답 필드를 바꾸면 세 파일을 함께 확인한다.
- 베이스맵은 브이월드 기본 / 위성사진 / OSM Shortbread 3종이며 `lib/map/basemaps.ts`가 유일한 진입점(`BasemapId`, 스타일 URL, URL 해시 `base=` 파싱)이다. 위성은 `app/vworld.json?base=satellite`(같은 POI/도로 레이어를 공유), OSM은 `app/osm.json`(`data/osm-style.json` — `tools/osm-style-builder`가 생성)이 스타일을 만든다. `lib/map/slot-overlay.ts`의 `SLOT_OVERLAY_LAYER`를 모든 베이스맵 스타일이 반드시 포함해야 `lib/map/data-layer-setup.ts`의 `addLayer(spec, "slot-overlay")`가 깨지지 않는다.
- 도로(`vl_*` traffic 레이어)/장소(POI) 토글은 `lib/map/map-overlays.ts` + `hooks/use-map-overlays.ts`(`BasemapSwitcher` 팝오버에서 사용)가 담당한다. `setStyle`을 다시 부르지 않고 `map.setLayoutProperty(id, "visibility", ...)`만 바꾸는 방식이라, 매 `style.load`(베이스맵 전환 포함)마다 현재 토글 상태를 재적용해야 한다 — 이미 `useMapOverlays`가 하고 있으니, 이 계약을 건드리는 변경은 이 훅을 함께 확인한다. 해시 키는 `roads=`/`poi=`(`"1"`/`"0"`)이며, 값이 없으면 베이스맵별 기본값(`defaultOverlayEnabled` — 위성만 도로 기본 ON)을 쓴다.
- 동해·황해(서해)·남해·대한해협·제주해협 라벨은 `lib/map/sea-labels.ts`가 유일한 정의이고, 두 스타일 라우트가 POI 레이어 **앞**에 함께 주입한다(베이스맵 3종 모두 필요). 바다마다 고정 앵커 1개로 단순하게 유지한다 — 줌 구간 티어나 라인 배치 반복 표시는 없다. 라벨은 한글+영문 2줄뿐, 한자는 안 쓴다. `buildSeaLabelLayers`는 `kind: "sea" | "strait"` 기준 크기만 다른 레이어 2개를 반환한다. POI를 밀어내지 않으려고 `text-allow-overlap`과 `text-ignore-placement`를 **둘 다** 켜 둔다. ⚠️ 한자를 다시 넣을 경우 `NanumGothic ExtraBold`에는 한자 글리프가 없다(전부 빈 pbf) — 반드시 `NanumGothic Bold`를 쓸 것, ExtraBold로 쓰면 두부(□)로 나온다.
- `v-world-map.tsx`는 `styledataloading` → `style.load` 순서로 `styleReady`를 false→true로 토글해 `setStyle`(베이스맵 전환)이 데이터/검색 레이어를 재구성하게 만든다 — 이 계약을 건드리는 변경은 `useLayerStack`(`hooks/use-layer-stack.ts`)과 `useSearchMapLayers`(`hooks/use-search-map-layers.ts`)를 함께 확인한다.

## Rules

- 커밋 메시지는 한국어, `type(scope): 설명` 형식.
- `tools/` 내 Python 스크립트는 해당 디렉터리 venv에서만 실행한다 (`pip3`, 전역 설치 금지). 사용법은 `tools/<name>/README.md`.
- OSM 베이스맵 스타일(`data/osm-style.json`, `public/sprite-osm/`)은 `pnpm build:osm-style-builder`로 생성하는 빌드 산출물 — 손으로 편집하지 않는다. 사용법은 `tools/osm-style-builder/README.md`.

## Important Constraints

- 필수 env(`.env.local`): `NEXT_PUBLIC_VWORLD_API_KEY`, `NEXT_PUBLIC_SITE_URL`. 없으면 지도/검색이 동작하지 않는다. `NEXT_PUBLIC_GTM_ID`는 선택 — 없으면 GTM 태그만 빠지고 나머지는 정상 동작한다.
- `pnpm-workspace.yaml`의 `unrs-resolver` 빌드 비활성화 설정을 임의로 바꾸거나 강제 설치하지 않는다.
