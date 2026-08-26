# 지도 서비스 HTTP 캐시 전면 제거

## Context

개발 중 캐시로 인한 문제가 반복되고 있다. 조사 결과 원인은 명확하다.

**현재 캐시 인벤토리 (전수 조사 완료)**

| # | 위치 | 헤더 | 대상 |
|---|---|---|---|
| 1 | `next.config.ts:10-17` | `public, max-age=31536000, immutable` | `/data/:path*` (geojson 5종) |
| 2 | `next.config.ts:18-26` | `public, max-age=31536000, immutable` | `/maplibre-gl-worker.mjs` |
| 3 | `app/vworld.json/route.ts:98` | `public, max-age=3600` | 브이월드/위성 스타일 JSON |
| 4 | `app/osm.json/route.ts:43` | `public, max-age=3600` | OSM 스타일 JSON |

그 외에 서비스워커, `caches` API, IndexedDB, MapLibre 타일 캐시 튜닝(`maxTileCacheSize` 등), 모듈 레벨 메모리 캐시는 **없다**. `lib/map/click-router.ts:25`의 `new Map()`은 라우트 레지스트리이지 캐시가 아니다.

**왜 문제가 되는가**

- #3, #4 — MapLibre가 스타일 URL을 직접 `fetch`하므로 브라우저 HTTP 캐시를 그대로 탄다. `data/poi-layers.json`이나 라우트 핸들러를 고쳐도 최대 1시간 동안 반영이 안 된다. 이게 개발 중 체감되는 주 원인이다.
- #1 — 1년 immutable이라 `public/data/`의 geojson을 손으로 고치면 그 브라우저에서는 영구히 옛 데이터를 본다. 실제로 커밋 `3dce1f0`이 이 사고("Facility Count / [object Object]")를 수습하려고 **콘텐츠 해시 파일명 체계 전체를 새로 도입**했다. 즉 이 캐시 한 줄이 `data-url.ts` + `data-manifest.json` + `output.ts`의 해시/구파일 정리 로직이라는 부수 기계장치를 낳았다.
- #2 — 파일명이 고정인데 1년 immutable이다. `maplibre-gl`을 업그레이드하면 재방문 브라우저는 **새 메인 번들 + 옛 워커** 조합이 되어 깨진다. 아직 안 터졌을 뿐인 잠복 버그. 참고로 같이 복사되는 `maplibre-gl-shared.mjs`(478KB)는 이 헤더 대상도 아니라 애초에 일관성도 없다.

**제거해도 성능 영향이 없는 근거 (실측)**

| 파일 | 원본 | gzip | brotli |
|---|---|---|---|
| `data/poi-layers.json` | 540 KB | **9.2 KB** | 6.6 KB |
| `data/osm-style.json` | 356 KB | **11.8 KB** | 9.6 KB |
| `public/data/toilet-gyeonggi.geojson` | 3.2 MB | 300 KB | 261 KB |
| `public/maplibre-gl-worker.mjs` | 19 KB | 6.0 KB | 5.7 KB |

- 스타일 JSON은 반복 구조라 압축률이 극단적으로 높다. `max-age=3600`이 아끼는 건 베이스맵 전환당 **10KB 남짓**이다. 이 정도를 위해 개발 반영 지연과 캐시 무효화 부담을 지는 건 수지가 안 맞는다.
- `public/` 정적 파일의 Next.js 기본값은 `Cache-Control: public, max-age=0`이다 (`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/public-folder.md` 확인). 즉 헤더를 지우면 **매번 재다운로드가 아니라 ETag 조건부 요청 → 304**다. 3.2MB짜리 geojson도 변경이 없으면 실제 전송은 수백 바이트. Vercel 엣지가 정적 자산을 보유하므로 오리진 비용도 없다.

**목표**: 위 4개 캐시 헤더를 모두 제거하고, #1 때문에 생겼던 콘텐츠 해시 기계장치를 함께 걷어내 코드를 원래 있어야 할 단순한 형태로 되돌린다.

**유지하는 것 (캐시가 아님 — 건드리지 않는다)**
- `hooks/use-geo-search.ts`의 SWR — 요청 중복 제거와 `keepPreviousData`(페이지네이션 UX)가 목적이다. 제거하면 검색 페이지 전환마다 목록이 깜빡인다.
- `components/notice/index.tsx`의 `localStorage` — 공지 닫음 상태이지 캐시가 아니다.

---

## 변경 내역

### 1. `next.config.ts` — `headers()` 전체 삭제

두 항목이 전부이므로 `headers()` 함수와 그 위의 설명 주석까지 통째로 지우고 빈 config만 남긴다.

```ts
import type { NextConfig } from "next";

const nextConfig: NextConfig = {};

export default nextConfig;
```

### 2. 스타일 라우트 2곳의 `Cache-Control` 삭제

- `app/vworld.json/route.ts:98`
- `app/osm.json/route.ts:43`

`headers` 객체에서 `"Cache-Control"` 한 줄만 지운다. `Access-Control-Allow-Origin: "*"`은 그대로 둔다.

```ts
return NextResponse.json(style, {
  status: 200,
  headers: {
    "Access-Control-Allow-Origin": "*",
  },
});
```

### 3. 콘텐츠 해시 파일명 체계 해체

**삭제**
- `lib/map/datasets/data-url.ts`
- `lib/map/datasets/data-manifest.json`

**`public/data/` 5개 파일 이름 되돌리기** (`git mv`로 히스토리 유지)

```
festival.3a381ba0a6.geojson        → festival.geojson
restaurant-suwon.52d1edcd1e.geojson → restaurant-suwon.geojson
toilet-gyeonggi.fabe27753d.geojson  → toilet-gyeonggi.geojson
toilet-suwon.4356901e8e.geojson     → toilet-suwon.geojson
wifi-suwon.4c1d412fbe.geojson       → wifi-suwon.geojson
```

**데이터셋 정의 5개** — 동일 패턴 반복. `import { dataUrl } from "./data-url";`(2행) 제거, `url: dataUrl("<id>")` → `url: "/data/<id>.geojson"`.

대표 경로: `lib/map/datasets/wifi.ts:2,33`, `lib/map/datasets/toilet-gyeonggi.ts:2,32` (나머지 `toilet.ts`, `restaurant.ts`, `festival.ts` 동일).

**`tools/data-builder/lib/output.ts`** — `writeDatasetGeojson()`을 고정 파일명 쓰기로 축소한다. 해시 계산(`createHash`), 구 해시 파일 정리(`readdirSync`/`rmSync`), 매니페스트 읽기·쓰기가 전부 사라지고 `writeFileSync` 한 번만 남는다. 호출부 3곳(`tools/data-builder/lib/runner.ts:203`, `build-restaurant.ts:113`, `build-festival.ts:229`)은 시그니처와 반환값(`outPath`)이 그대로라 **수정 불필요**.

```ts
import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** geojson을 public/data/<id>.geojson으로 쓰고 그 경로를 반환한다. */
export function writeDatasetGeojson(root: string, id: string, data: unknown): string {
  const outPath = join(root, "public", "data", `${id}.geojson`);
  writeFileSync(outPath, JSON.stringify(data), "utf8");
  return outPath;
}
```

### 4. 문서 정리

- `tools/data-builder/README.md:62` 부근 — 해시 파일명/매니페스트 설명 문단 삭제.
- `AGENTS.md` — 데이터 URL·캐시 관련 기술이 있으면 함께 정리. 없으면 생략.

---

## 검증

`pnpm lint` / `pnpm build` 통과가 완료 기준 (테스트 프레임워크 없음). 추가로:

1. **타입 안전망** — `data-url.ts`를 지웠으므로 `dataUrl` 잔여 참조가 있으면 빌드가 실패한다. 즉 3번 항목의 누락은 `pnpm build`가 잡아준다.
2. **런타임 확인** — `pnpm dev` 후 `/`:
   - 데이터 레이어 5종(와이파이/화장실 2종/맛집/축제)을 토글해 마커가 뜨는지. 네트워크 탭에서 요청 URL이 `/data/wifi-suwon.geojson`(해시 없음)이고 200인지.
   - 베이스맵 3종(브이월드/위성/OSM)을 전환해 POI 라벨과 데이터 레이어가 정상 재구성되는지. `/vworld.json`, `/osm.json` 응답 헤더에 `cache-control`이 없는지.
   - 콘솔의 `[MapLibre error] Error: Unimplemented type: 4`는 기존 이슈이므로 무시(AGENTS.md).
3. **캐시 제거 효과 확인 (핵심)** — `data/poi-layers.json`의 아무 레이어 색을 바꾸고 브라우저를 **일반 새로고침**(하드 리로드 아님). 즉시 반영되면 목표 달성. 같은 방식으로 `public/data/wifi-suwon.geojson`의 feature 하나를 손으로 지우고 새로고침해 반영되는지 확인.
4. **빌더 회귀** — `pnpm build:data-builder`를 실행해 `public/data/*.geojson`이 해시 없는 이름으로 덮어써지고, 매니페스트 파일이 되살아나지 않는지 확인 (venv 규칙은 Python 도구에만 해당, data-builder는 tsx라 무관).

## 커밋

한국어 `type(scope): 설명` 형식. 두 커밋으로 나누는 것을 권장:

- `fix(config): 개발 반영을 막던 HTTP 캐시 헤더 4종 제거`
- `refactor(data-builder): immutable 캐시 제거에 따라 콘텐츠 해시 파일명 체계 해체`
