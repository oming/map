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
- 지도 중심의 행정구역명 + 날씨 칩(`components/map/weather/`)은 **`/api/weather` 하나**로 V-World 역지오코딩·기상청 단기예보 3종·어제 예보·천문연 일출몰을 합쳐 받는다. 칩은 **z11 이상에서만** 뜬다(`MIN_ZOOM`) — 그보다 낮으면 화면 중심의 동 이름이 보고 있는 지역을 대표하지 못한다. 알아 둘 계약이 있다.
  - **격자 변환 상수는 `XO=43, YO=136`이다**(`lib/kma/grid.ts`). 활용가이드 docx의 C 예제는 42/135로 적혀 있지만 그건 0-based 내부 좌표라 표준 공식에 그대로 넣으면 전 지점이 한 칸씩 어긋난다. 공식 격자 xlsx의 실제 행 4개로 검증한 값이니 docx를 근거로 "고치지" 말 것.
  - **초단기실황에는 `SKY`(하늘상태)가 없다.** 실황 카테고리는 `T1H/RN1/UUU/VVV/REH/PTY/VEC/WSD`뿐이라, 아이콘을 그리려면 초단기실황(기온·강수형태)과 초단기예보(하늘상태)를 반드시 함께 호출해 합쳐야 한다. 호출 수를 줄이겠다고 한쪽을 빼면 아이콘이 항상 흐림으로 굳는다.
  - **상위 API 호출은 전부 `unstable_cache`로 감싼다** (기상청·에어코리아 2종·천문연·V-World 역지오). 상위 쿼터 보호가 목적이고 브라우저 캐시가 아니다 — `Cache-Control`은 여전히 하나도 안 붙인다(`.claude/plans/remove-http-cache.md`). 근거는 `lib/kma/client.ts` 상단 주석에 정리돼 있으며 요지는 셋이다.
    - `fetch`에 `next: { revalidate }`를 거는 방식은 **쓰면 안 된다.** Next는 HTTP 200만 캐시하는데(`next/dist/server/lib/patch-fetch.js`) 이 API들은 실패를 200 + 정상 본문으로 준다(기상청 `22`/`03`, 에어코리아 `05` JSON 봉투, 천문연 XML). **에러가 캐시에 눌러앉는다** — 실제로 겪은 버그다.
    - `use cache`도 아니다. `cacheComponents: true`가 필요한 대규모 마이그레이션인 데다 **기본이 in-memory**라 인스턴스를 못 넘는다(영속 캐시는 `use cache: remote` + 플랫폼 요금). 16에서 `unstable_cache`에 "대체됨" 딱지가 붙었지만 지금은 이쪽이 유일한 선택지다.
    - `unstable_cache`는 감싼 함수가 **throw하면 아무것도 캐시하지 않는다.** 그래서 각 모듈이 **안쪽은 실패 시 throw / 바깥은 catch해서 null·[] 반환** 두 겹으로 돼 있다. 이 구조를 무너뜨리면(안쪽에서 에러를 삼키면) 실패가 캐시된다. "정상적인 빈 결과"(역지오 NOT_FOUND, 백야, 측정소 없음)는 반대로 캐시해야 하므로 null을 **반환**한다.
  - **좌표는 반올림해서 캐시 함수에 넘긴다.** `unstable_cache`는 인자를 그대로 키로 쓰는데 `/api/weather`가 공개 엔드포인트라, 안 자르면 `lat=37.3000001` 같은 요청마다 키가 갈려 상위 쿼터가 그대로 샌다. 역지오는 3자리(≈100m, `use-map-center.ts`와 동일), 일출몰은 2자리다.
  - **revalidate는 신선도 조절기가 아니라 저장 수명 상한이다** — 발표 시각(base stamp)이 캐시 키에 들어 있어 새 발표가 나오면 키 자체가 바뀐다. 진짜 TTL이 필요한 건 **초단기실황(600초)** 하나뿐이다(같은 정시 안에서도 10분마다 갱신된다). 나머지: 초단기예보 3600 / 단기예보 21600 / 대기질 1800 / 측정소목록·일출몰·역지오 86400.
  - 발표 시각은 전부 KST인데 배포 런타임은 UTC다. `lib/kma/base-time.ts`는 UTC+9로 옮긴 뒤 `getUTC*`로 읽는다 — `getHours()`류를 쓰면 로컬에선 맞고 배포에선 9시간 어긋난다.
  - **대기질은 `/api/weather`가 아니라 `/api/air-quality`다.** 에어코리아가 간헐적으로 10초를 끌다 HTTP 504(`05 SERVICETIMEOUT_ERROR`)를 내는데(정상 0.12초), 예전엔 이게 날씨 응답에 묶여 있어 칩이 뜨는 데 11.1초가 걸렸다. 분리 후 `/api/weather`는 1.4초(캐시 30ms)다. 상세 팝업이 **열릴 때만** 호출한다(`hooks/use-air-quality.ts`의 `enabled`). 되돌려 합치지 말 것. 에어코리아 호출에는 타임아웃이 걸려 있고 **재시도하지 않는다** — 재시도가 붙으면 그 대기시간이 배로 늘 뿐이다.
  - 대기질은 **`ArpltnInqireSvc`가 아니라 `ArpltnInforInqireSvc`**(`Infor`)다. 틀리면 키가 멀쩡한데도 `12 해당 오픈API 서비스가 없거나 폐기됨`이 떠서 인증 문제로 오진한다. 시도별 실시간 조회는 그 시도 측정소를 전부 주지만 **좌표가 없어서**, `getMsrstnList`(1회 1000건, 24시간 캐시)로 받은 좌표표와 조합해 최근접 측정소를 고른다. **도로변대기는 수치가 높게 잡히므로 도시대기를 우선**한다(기상청도 "중구측정소(도시대기)"로 표기). ⚠️ 광주·전남은 **"전남광주통합특별시"로 통합**돼 `sidoName="전남광주"`로 조회해야 64개가 다 온다. 그리고 이 API는 **`totalCount`가 0으로 오면서 `items`는 정상인 경우가 있으니 `items` 기준으로 판단**할 것.
  - 대기질 조회는 시도를 역지오코딩 결과가 아니라 **최근접 측정소의 `addr`에서** 유도한다 — 그래야 V-World 응답을 기다리지 않고 병렬로 나간다. `addr` 첫 토큰이 "경기"/"경기도"/"서울특별시"처럼 뒤섞여 있어 접두 일치로 흡수하며, **긴 접두사를 먼저** 둬야 "전남광주통합특별시"가 "전남"보다 먼저 걸린다.
  - 일출·일몰은 한국천문연구원 `getLCRiseSetInfo`다 — **경위도를 직접 받으므로 지역명 매핑이 필요 없다**(`getAreaRiseSetInfo`를 쓰지 말 것). ⚠️ 이 서비스는 `dataType=JSON`을 무시하고 **항상 XML로 응답**한다. 실패하면 낮/밤 판정이 19시~06시 고정으로 폴백된다.
  - 체감온도(`lib/kma/apparent-temp.ts`)는 추가 호출 없이 기온·습도·풍속으로 계산한다. 기상청 날씨누리 실측(25.1℃/47% → 24.5℃)과 시간별 8개 슬롯이 반올림까지 일치하는 걸 확인한 계수이니 건드리지 말 것.
  - 날씨 아이콘은 Meteocons(MIT)를 `public/weather-icons/`에 벤더링해 `<img>`로 부른다(사유는 그 디렉터리 README.md). **`fill` 스타일은 `currentColor`가 아니라** Tailwind `text-*`로 색이 안 바뀌는 게 정상이다. **파일명이 곧 `WeatherIconKey`**라 중간 매핑표가 없다 — 아이콘을 추가하면 `lib/kma/codes.ts`의 유니온에 같은 이름을 넣어야 한다. 아이콘은 SKY × PTY **조합**으로 고른다(흐리고 비 `overcast-rain` ≠ 구름많고 비 `partly-cloudy-day-rain`).
  - ⚠️ **아이콘을 흰 배경에 그냥 올리면 안 보인다.** Meteocons는 색 있는 카드 위를 전제로 만들어져 구름이 `#E6EFFC~#F3F7FE`, 흰 배경 대비 **1.11**이다. `weather-icon.tsx`가 옅은 `drop-shadow` 한 겹으로 실루엣을 살린다 — 걷어내면 흰 팝오버에서 다시 사라진다. 세기는 시안 비교로 정했으니 임의로 키우지 말 것(또렷한 테두리는 촌스럽다는 피드백을 받았다). 연한 회색 배경을 까는 건 해결책이 아니다(`bg-muted`에서 1.04로 더 나빠진다).
  - 화면에 쓰는 날씨 설명은 `toWeatherLabel(pty, sky)`이고 `WEATHER_ICON_LABEL`은 **alt/aria 전용**이다. 조합 매핑에서는 "구름많고 비(PTY 1)"와 "구름많고 소나기(PTY 4)"가 같은 파일을 써서 아이콘만으로는 되돌릴 수 없다.
  - "어제 대비 기온"은 `getVilageFcst`의 **그저께 23시 발표**에서 읽는다(`yesterdaySameHourBase`). 이 발표만이 어제 00~23시를 빠짐없이 담는다 — 어제 02시 발표를 쓰면 어제 00~02시가 비어 새벽에 비교가 사라진다. **관측이 아니라 예보값**이다(초단기실황은 24시간 경계라 `rc=10`, ASOS 일자료는 미신청).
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
