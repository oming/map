import type { LayerSpecification } from "maplibre-gl";

// harvest.cjs가 채집한 원본 형태 — ol.style.* 생성자에 넘긴 옵션을 그대로 캡처한 것.
export interface CapturedStroke {
  __kind: "Stroke";
  color?: string;
  width?: number;
  lineCap?: string;
  lineDash?: number[];
  // opacity는 실제 OpenLayers Stroke 생성자에 없는 옵션이라 렌더링에 반영되지
  // 않는다(원본 코드가 그대로 무시). 여기서도 읽지 않는다 — 살리면 브이월드
  // 실제 화면보다 흐리게 나온다.
}
export interface CapturedFill {
  __kind: "Fill";
  color?: string;
}
export interface CapturedText {
  __kind: "Text";
  font?: string;
  text?: string;
  placement?: string;
  maxAngle?: number;
  fill?: CapturedFill;
  stroke?: CapturedStroke;
}
export interface CapturedStyle {
  __kind: "Style";
  stroke?: CapturedStroke | null;
  fill?: CapturedFill;
  text?: CapturedText;
  zIndex: number;
}
export type CapturedResult = CapturedStyle | CapturedStyle[];

export type HarvestDimension =
  | "none"
  | "s_level"
  | "name"
  | "line_name"
  | "arrfckd_se";

export interface HarvestHit {
  sourceLayer: string;
  zoom: number;
  dimension: HarvestDimension;
  attrs: Record<string, string>;
  result: CapturedResult;
}
export interface HarvestOutput {
  hits: HarvestHit[];
  errorCount: number;
}

// harvest.cjs의 dimensionCandidates()와 반드시 같은 개수를 유지한다 — 이 개수로
// "해당 줌에서 이 속성값과 무관하게 항상 같은 스타일이 나오는가"(필터 불필요)를
// 판별한다.
const DIMENSION_CANDIDATE_COUNT: Record<HarvestDimension, number> = {
  none: 1,
  s_level: 21,
  name: 35,
  line_name: 35,
  arrfckd_se: 14,
};

const LB_NAME_K_SENTINEL = "__PROP_LB_NAME_K__";

const SOURCE_ID = "vworldTraffic";

// ---------------------------------------------------------------------------
// 재설계 원칙(Phase 2): 브이월드 원본은 "정확히 이 정수 줌에서만 존재하는 레이어"를
// 39개 source-layer마다 반복해서 찍어냈다(줌마다 별도 레이어, 각각 hard maxzoom).
// 그 결과 줌을 바꿀 때마다 레이어 자체가 사라졌다 나타나며 깜빡였고, 굵기도 계단식
// 으로 끊겼고, 브이월드의 최대 줌(19) 너머로는 아예 안 그려졌다.
//
// 여기서는 source-layer(도로 등급/철도/지하철/공항시설)당 레이어를 최대한 적게
// (보통 1~2개) 만들고, 굵기·글자 크기는 ["interpolate", ["linear"], ["zoom"], ...]
// 로 연속 변화시키며, maxzoom을 아예 지정하지 않는다(마지막 구간에서 자연히
// 유지되고, MapLibre가 소스의 maxzoom:19 타일을 그 이상 줌에서 자동 확대
// 재사용한다 — vworldTraffic 소스 자체 능력이라 레이어에서 막지만 않으면 된다).
//
// s_level(브이월드의 도로 일반화 단계) 필터는 여전히 필요하다 — 실제 타일 하나에
// 여러 일반화 단계가 동시에 들어있어서(그 줌에 맞는 s_level인 것만 그려야 함),
// 필터 없이 그대로 두면 여러 단계가 겹쳐 그려진다. 다만 줌마다 레이어를 쪼개는
// 대신 필터 표현식 하나로 처리한다. MapLibre는 filter 안의 ["zoom"]을 벡터 타일이
// 파싱되는 시점에 그 타일의 정수 줌으로 한 번만 평가한다(연속 프레임마다
// 재평가하지 않음 — 실측 확인, MapLibre 6.0.0 feature_filter/index.ts 기준) —
// 그래서 연속으로 줌을 바꿔도 안정적이다.
//
// Phase 3: 처음엔 이 필터를 "s_level == 렌더줌 - 1"이라는 전역 공식
// (["==", ..., ["-", ["floor","zoom"], 1]])으로 뒀었는데, 실사용 중 특정 줌에서
// 특정 도로 등급이 통째로 사라지는 버그가 발견됐다. 원인: pickHitForZoom()이 이미
// "이 줌엔 s_level=X인 스타일을 대표로 쓴다"를 계산해 굵기/글자크기 interpolate에
// 반영하면서도, 그 X가 항상 zoom-1은 아니었다(값이 없으면 조용히 zoomHits[0]로
// 폴백 — 즉 "zoom-1" 불변식이 소스레이어마다 100% 성립하지 않는다는 증거).
// 그런데 필터는 대표 스타일 선택과 무관하게 항상 "s_level == zoom-1"을 강제해서,
// 폴백이 발동한 줌에서는 실제 타일에 그 조건을 만족하는 피처가 없어 아무것도
// 그려지지 않았다. 지금은 별도 공식을 쓰지 않고, 대표 스타일 선택에 이미 쓴
// pickHitForZoom() 결과(줌별 실제 s_level)를 그대로 필터의 match 테이블로 굽는다
// (buildSLevelFilter) — "이 줌엔 이 스타일"과 "이 줌엔 이 s_level만 그려라"가
// 항상 같은 근거에서 나오므로 폴백이라는 개념 자체가 사라진다.
// ---------------------------------------------------------------------------

/** 도로를 "면"으로 다시 그리는 브이월드 표현(고줌 전용) — 드롭한다.
 * 이 저장소의 OSM 베이스맵(data/osm-style.json, VersaTiles)도 도로를 폴리곤으로
 * 안 그린다 — 선 굵기를 고줌까지 계속 키우는 것만으로 "넓은 도로"를 표현한다.
 * 같은 도로 등급의 선(centerline) 레이어가 maxzoom 없이 계속 넓어지며 이 공백을
 * 대신 채운다 — 브이월드 도로망 데이터 자체를 버리는 게 아니라 면 대신 선으로,
 * 더 두껍게 그리는 것뿐이다.
 */
const DROPPED_SOURCE_LAYERS = new Set([
  "vl_ex_hwrda_a_1318",
  "vl_ex_cityhwrda_a_1318",
  "vl_ex_narda_a_1418",
  "vl_ex_localrda_a_1418",
  "vl_ex_mainrd_a_1418",
  "vl_ex_lnexrd_a_1316",
  "vl_ex_lnnahw_a_1316",
  "vl_ex_lnmainrd_a_1316",
  "vl_ex_lnrd_a_1316",
  "vl_ex_snr_a_1718",
  "vl_rodway_bndry_1518",
]);

// 브이월드 원본 굵기/글자 크기는 OpenLayers 캔버스 기준이라 MapLibre에서 보면
// 얇고 작다(사용자 확인). 상대적 굵기 위계(줌이 오를수록 굵어지는 곡선 모양)는
// 채집된 값 그대로 유지하되, 전체를 키우고 하한선을 둔다.
const LINE_WIDTH_SCALE = 1.6;
const MIN_LINE_WIDTH = 1;
// 지하철은 별도로 더 굵게 — 사용자가 "너무 얇다"고 별도 지적한 항목.
const SUBWAY_LINE_WIDTH_SCALE = 2.4;
const MIN_SUBWAY_LINE_WIDTH = 2.5;

const ROAD_TEXT_SIZE_SCALE = 1.4;
const MIN_ROAD_TEXT_SIZE = 13;
const SUBWAY_TEXT_SIZE_SCALE = 1.6;
const MIN_SUBWAY_TEXT_SIZE = 12;

/**
 * 도로명 라벨 배색 — 브이월드 원본(흰 글씨 + 도로색과 비슷한 갈색 halo)을 버리고
 * 이 저장소 OSM 베이스맵(VersaTiles) 라벨 관례를 따른다: 진한 색 글씨 + 두껍고
 * 흐릿한 흰 halo. 위성사진 위에서도 halo 자체가 밝은 배경을 만들어주므로 별도
 * 베이스맵 분기(lib/map/sea-labels.ts의 SeaLabelVariant 같은) 없이 하나의 배색만
 * 쓴다 — 실측 후 부족하면 그 패턴을 가져와 분기한다.
 */
const ROAD_LABEL_PAINT = {
  "text-color": "#1f2937",
  "text-halo-color": "rgba(255,255,255,0.9)",
  "text-halo-width": 2,
  "text-halo-blur": 0.5,
};

/**
 * 지하철 노선명 라벨은 흰 글씨 + 노선색 halo 조합을 유지한다(브이월드 원본과
 * 같은 방향이지만 halo 폭만 키움) — 실측 확인상 위성/브이월드/OSM 어디서나
 * 이미 잘 읽혔다(노선색 자체가 대비를 만들어줌).
 */
const SUBWAY_LABEL_HALO_WIDTH = 2.5;

/**
 * 도로 등급별 최소 줌(minzoom) — 표준 웹지도 관례(고속도로가 가장 먼저 보이고,
 * 등급이 낮을수록 늦게 등장)를 명시적으로 정한 표. harvest가 실측한 최초 등장
 * 줌(zooms[0])을 하한선으로 두고 `Math.max(harvested, 아래 값)`으로 적용한다 —
 * 즉 이 표로 harvest가 보장하는 것보다 더 이르게 당겨서 보여줄 수는 없고, 다만
 * "이 등급은 이 줌부터"라는 판단을 하드코딩된 값으로 명시할 수 있을 뿐이다.
 * 실제 harvest 값(2026-08 기준): hwrdcenl/snexrd=7, cityhwrdcenl/nardcenl/
 * localrdcenl/snnahw/snmainrd=8, mainrdcenl=10, snrd=14, subwln=13, ssubwln=16 —
 * 이미 대체로 등급 순서를 잘 지키고 있어 아래 값은 그 기준선에서 크게 벗어나지
 * 않는다(구현 중 브라우저로 확인하며 조정). 소스레이어 접두사로 매칭하며, 라벨
 * (`_nm_`) 패턴을 대응하는 선 패턴보다 먼저 나열해야 한다(prefix 겹침 방지).
 */
const ROAD_CATEGORY_MINZOOM: Array<[RegExp, number]> = [
  // 라벨 — 대응하는 선보다 한두 줌 늦게 등장
  [/^vl_ex_hwrdcenl_l_nm_/, 9],
  [/^vl_ex_snexrd_l_nm_/, 9],
  [/^vl_ex_cityhwrdcenl_l_nm_/, 10],
  [/^vl_ex_subwln_l_nm_/, 13],
  [/^vl_ex_ssubwln_l_nm_/, 16],
  // 도로 등급(선)
  [/^vl_ex_hwrdcenl_l_/, 7], // 고속도로
  [/^vl_ex_snexrd_l_/, 7],
  [/^vl_ex_cityhwrdcenl_l_/, 9], // 도시고속도로
  [/^vl_ex_nardcenl_l_/, 9], // 국도
  [/^vl_ex_localrdcenl_l_/, 9], // 지방도
  [/^vl_ex_snnahw_l_/, 9],
  [/^vl_ex_snmainrd_l_/, 9],
  [/^vl_ex_mainrdcenl_l_/, 10], // 주요도로
  [/^vl_ex_snrd_l_/, 13], // 일반도로
  // 지하철 노선
  [/^vl_ex_subwln_l_/, 12],
  [/^vl_ex_ssubwln_l_/, 16],
];

function categoryMinzoomFor(sourceLayer: string): number | undefined {
  for (const [pattern, minzoom] of ROAD_CATEGORY_MINZOOM) {
    if (pattern.test(sourceLayer)) return minzoom;
  }
  return undefined;
}

function resolveMinzoom(sourceLayer: string, harvestedMinzoom: number): number {
  const category = categoryMinzoomFor(sourceLayer);
  return category == null ? harvestedMinzoom : Math.max(harvestedMinzoom, category);
}

// name/line_name(지하철) source-layer 체인 — 같은 실제 콘텐츠(노선/역명)를 줌
// 구간을 나눠 두 번(또는 세 번) 채집한 경우, 앞 구간에 maxzoom을 안 주면 뒤
// 구간과 겹쳐 그려진다(둘 다 무한정 켜지므로). 체인의 마지막 source-layer만
// maxzoom을 생략하고, 나머지는 다음 구간이 시작하는 줌에서 끊는다.
const NAME_KEYED_CHAIN_NEXT_MINZOOM: Record<string, number | undefined> = {
  vl_ex_subwln_l_1214: 16, // → vl_ex_ssubwln_l_1518
  vl_ex_ssubwln_l_1518: undefined,
  vl_ex_subwln_l_nm_1414: 16, // → vl_ex_ssubwln_l_nm_1516
  vl_ex_ssubwln_l_nm_1516: 18, // → vl_ex_ssubwln_l_nm_1718
  vl_ex_ssubwln_l_nm_1718: undefined,
  vl_ex_subwa_a_1518: undefined,
};

// ---------------------------------------------------------------------------

// 정렬 전에만 쓰는 내부 표현 — zIndex로 최종 배열 순서를 정하고 나면 버린다.
interface DraftLayer {
  zIndex: number;
  layer: LayerSpecification;
}

function parseFont(font: string): { size: number; family: string } {
  const m = /^(\d+(?:\.\d+)?)px\s+(.+)$/.exec(font.trim());
  const size = m ? Number(m[1]) : 10;
  const raw = m ? m[2] : font;
  // 원본은 항상 "NanumGothicOTF ExtraBold" 하나만 쓰지만, 혹시 모를 변형에 대비해
  // Bold 포함 여부로 일반화한다(style-builder의 resolveFontFamily와 같은 관례).
  const family = raw.includes("ExtraBold")
    ? "NanumGothic ExtraBold"
    : raw.includes("Bold")
      ? "NanumGothic Bold"
      : "NanumGothic Regular";
  return { size, family };
}

function textField(text: string | undefined): unknown {
  if (text === LB_NAME_K_SENTINEL) return ["get", "lb_name_k"];
  return text ?? "";
}

interface LayerPartial {
  type: "symbol" | "line" | "fill";
  layout?: Record<string, unknown>;
  paint?: Record<string, unknown>;
}

/** OL Stroke의 lineDash(px)를 MapLibre line-dasharray(선 굵기 배수)로 변환한다. */
function dasharrayFromLineDash(
  lineDash: number[] | undefined,
  width: number,
): number[] | undefined {
  if (!lineDash || lineDash.length === 0) return undefined;
  const w = width || 1;
  return lineDash.map((v) => Number((v / w).toFixed(3)));
}

/**
 * fill/stroke가 있는 경우는 stylesToPartials()가 먼저 처리하므로, 여기까지 오는
 * CapturedStyle은 text만 있는 라벨 케이스뿐이다.
 */
function oneStyleToPartial(style: CapturedStyle): LayerPartial | null {
  if (!style.text) return null;

  const { size, family } = parseFont(style.text.font ?? "10px NanumGothic");
  return {
    type: "symbol",
    layout: {
      "text-field": textField(style.text.text),
      "text-font": [family],
      "text-size": size,
      "symbol-placement": style.text.placement === "line" ? "line" : "point",
      ...(style.text.maxAngle != null
        ? { "text-max-angle": style.text.maxAngle }
        : {}),
    },
    paint: {
      "text-color": style.text.fill?.color ?? "#000000",
      ...(style.text.stroke
        ? {
            "text-halo-color": style.text.stroke.color,
            "text-halo-width": style.text.stroke.width ?? 1,
          }
        : {}),
    },
  };
}

function stylesToPartials(style: CapturedResult): LayerPartial[] {
  const list = Array.isArray(style) ? style : [style];
  const out: LayerPartial[] = [];
  for (const s of list) {
    if (s.fill && s.stroke) {
      // fill+stroke 폴리곤(공항 시설 등): 별도 line 레이어 없이 fill-outline-color로
      // 근사한다 — MapLibre fill-outline-color는 항상 1px 헤어라인이라 원본의
      // stroke-width(0.4~1.25px)와 완전히 같지는 않지만, 배경 폴리곤 경계 표현
      // 용도라 육안 차이가 거의 없다. line 레이어를 따로 추가하는 대신 레이어
      // 수를 아낀다.
      out.push({
        type: "fill",
        paint: {
          "fill-color": s.fill.color,
          "fill-outline-color": s.stroke.color,
        },
      });
      continue;
    }
    if (s.fill) {
      out.push({ type: "fill", paint: { "fill-color": s.fill.color } });
      continue;
    }
    if (s.stroke) {
      out.push({
        type: "line",
        layout: {
          "line-cap": s.stroke.lineCap ?? "butt",
          "line-join": "round",
        },
        paint: {
          "line-color": s.stroke.color,
          "line-width": s.stroke.width ?? 1,
          ...(() => {
            const dash = dasharrayFromLineDash(
              s.stroke!.lineDash,
              s.stroke!.width ?? 1,
            );
            return dash ? { "line-dasharray": dash } : {};
          })(),
        },
      });
      continue;
    }
    const partial = oneStyleToPartial(s);
    if (partial) out.push(partial);
  }
  return out;
}

function groupBy<T, K>(items: T[], keyFn: (item: T) => K): Map<K, T[]> {
  const map = new Map<K, T[]>();
  for (const item of items) {
    const key = keyFn(item);
    const arr = map.get(key);
    if (arr) arr.push(item);
    else map.set(key, [item]);
  }
  return map;
}

function signature(result: CapturedResult): string {
  return JSON.stringify(result);
}

/** 특정 줄에서 대표로 쓸 hit 하나를 고른다. */
function pickHitForZoom(
  zoomHits: HarvestHit[],
  zoom: number,
  dimension: HarvestDimension,
): HarvestHit {
  if (dimension !== "s_level") return zoomHits[0];
  if (zoomHits.length === DIMENSION_CANDIDATE_COUNT.s_level) return zoomHits[0];
  const preferred = zoomHits.find(
    (h) => Number(h.attrs.s_level) === zoom - 1,
  );
  return preferred ?? zoomHits[0];
}

/** 해당 source-layer가 s_level 필터가 필요한지: 모든 줌에서 후보값과 무관하게
 * 항상 같은 스타일이 나오면(=uniform) 필터가 필요 없다(예: vl_ex_snrd_l_1316). */
function needsSLevelFilter(byZoom: Map<number, HarvestHit[]>): boolean {
  for (const zoomHits of byZoom.values()) {
    if (zoomHits.length !== DIMENSION_CANDIDATE_COUNT.s_level) return true;
  }
  return false;
}

/** harvest가 실측한 (줌 → 대표 s_level) 쌍을 그대로 match 테이블로 굽는다 —
 * pickHitForZoom()이 스타일 선택에 쓴 것과 동일한 근거를 필터에도 반영해,
 * "이 줌엔 이 스타일"과 "이 줌엔 이 s_level만 그려라"가 어긋나지 않게 한다.
 * harvest 최대 줌 이후(오버줌)에도 마지막 s_level을 계속 요구한다 — 굵기
 * interpolate가 마지막 stop에서 계속 유지되는 것과 같은 원칙. */
function buildSLevelFilter(
  representative: Array<{ zoom: number; hit: HarvestHit }>,
): unknown {
  const pairs = representative.map(
    ({ zoom, hit }) => [zoom, Number(hit.attrs.s_level)] as const,
  );
  const lastLevel = pairs[pairs.length - 1][1];
  return [
    "==",
    ["to-number", ["get", "s_level"]],
    ["match", ["floor", ["zoom"]], ...pairs.flatMap(([z, s]) => [z, s]), lastLevel],
  ];
}

/** (zoom, value) 점들을 오름차순으로 정리해 MapLibre interpolate 표현식으로
 * 만든다. 값이 하나뿐이면 상수를 그대로 반환한다(불필요한 interpolate 생략). */
function buildZoomExpression(
  points: Array<[number, number]>,
): unknown {
  const sorted = [...points].sort((a, b) => a[0] - b[0]);
  const deduped: Array<[number, number]> = [];
  for (const p of sorted) {
    const last = deduped[deduped.length - 1];
    if (last && last[0] === p[0]) continue;
    deduped.push(p);
  }
  if (deduped.length === 1) return deduped[0][1];
  return ["interpolate", ["linear"], ["zoom"], ...deduped.flat()];
}

/**
 * source-layer 하나 × 하위 스타일 인덱스(케이싱/필 쌍이면 0,1) 하나를, 그 안에
 * 채집된 모든 줌을 하나로 합쳐 레이어 1개로 만든다. line 타입은 굵기를, symbol
 * 타입은 글자 크기를 interpolate로 연속 변화시킨다. maxzoom은 주지 않는다.
 */
function translateContinuous(
  drafts: DraftLayer[],
  sourceLayer: string,
  hits: HarvestHit[],
  dimension: "none" | "s_level",
): void {
  const byZoom = groupBy(hits, (h) => h.zoom);
  const zooms = [...byZoom.keys()].sort((a, b) => a - b);

  const representative = zooms.map((z) => ({
    zoom: z,
    hit: pickHitForZoom(byZoom.get(z)!, z, dimension),
  }));

  const filter =
    dimension === "s_level" && needsSLevelFilter(byZoom)
      ? buildSLevelFilter(representative)
      : undefined;

  const first = representative[0].hit.result;
  const subCount = Array.isArray(first) ? first.length : 1;

  for (let idx = 0; idx < subCount; idx++) {
    const samples = representative.map(({ zoom, hit }) => ({
      zoom,
      style: (Array.isArray(hit.result)
        ? hit.result[idx]
        : hit.result) as CapturedStyle,
    }));
    const partial = stylesToPartials(samples[samples.length - 1].style)[0];
    if (!partial) continue;

    const paint = { ...partial.paint };
    const layout = { ...partial.layout };

    if (partial.type === "line") {
      const widthPoints: Array<[number, number]> = samples.map((s) => [
        s.zoom,
        Math.max(
          MIN_LINE_WIDTH,
          (s.style.stroke?.width ?? 1) * LINE_WIDTH_SCALE,
        ),
      ]);
      paint["line-width"] = buildZoomExpression(widthPoints);
    } else if (partial.type === "symbol") {
      const sizePoints: Array<[number, number]> = samples.map((s) => {
        const { size } = parseFont(s.style.text?.font ?? "10px NanumGothic");
        return [s.zoom, Math.max(MIN_ROAD_TEXT_SIZE, size * ROAD_TEXT_SIZE_SCALE)];
      });
      layout["text-size"] = buildZoomExpression(sizePoints);
      // 도로명 라벨은 브이월드 원본 배색(흰 글씨+갈색 halo, 대비 약함) 대신
      // 이 저장소 OSM 라벨 관례를 따른다 — ROAD_LABEL_PAINT 참고.
      Object.assign(paint, ROAD_LABEL_PAINT);
    }

    const idBase = `traffic-${sourceLayer}-${idx}`;
    const layer = {
      id: idBase,
      type: partial.type,
      source: SOURCE_ID,
      "source-layer": sourceLayer,
      minzoom: resolveMinzoom(sourceLayer, zooms[0]),
      ...(filter ? { filter } : {}),
      ...(Object.keys(layout).length ? { layout } : {}),
      ...(Object.keys(paint).length ? { paint } : {}),
    } as unknown as LayerSpecification;
    drafts.push({ zIndex: samples[samples.length - 1].style.zIndex, layer });
  }
}

/** 공항 시설(arrfckd_se) — 코드별로 동일한 스타일끼리 묶어 클러스터당 레이어
 * 1개(전체 줌 span, maxzoom 없음). 줌에 따라 스타일이 바뀌지 않는 것으로
 * 확인됐으므로 interpolate가 필요 없다. */
function translateArrfckd(
  drafts: DraftLayer[],
  sourceLayer: string,
  hits: HarvestHit[],
): void {
  const clusters = groupBy(hits, (h) => signature(h.result));
  let clusterIdx = 0;
  const minzoom = Math.min(...hits.map((h) => h.zoom));
  for (const clusterHits of clusters.values()) {
    clusterIdx += 1;
    const codes = [...new Set(clusterHits.map((h) => h.attrs.arrfckd_se))];
    const partials = stylesToPartials(clusterHits[0].result);
    partials.forEach((partial, idx) => {
      const layer = {
        id: `traffic-${sourceLayer}-c${clusterIdx}-${idx}`,
        type: partial.type,
        source: SOURCE_ID,
        "source-layer": sourceLayer,
        minzoom,
        filter: ["in", ["get", "arrfckd_se"], ["literal", codes]],
        ...(partial.layout ? { layout: partial.layout } : {}),
        ...(partial.paint ? { paint: partial.paint } : {}),
      } as unknown as LayerSpecification;
      const zIndex = Array.isArray(clusterHits[0].result)
        ? clusterHits[0].result[idx].zIndex
        : clusterHits[0].result.zIndex;
      drafts.push({ zIndex, layer });
    });
  }
}

/**
 * name/line_name(지하철 노선명) 케이스: 색상만 노선마다 다르고 나머지(폭, 폰트
 * 크기, placement 등)는 항상 같다 — vectorStyleTraffic 원본을 전수 확인한 결과다.
 * 노선마다 별도 레이어를 만드는 대신 match 표현식 하나로 합치고, 줌 구간도 이
 * source-layer가 채집된 전체 범위로 합쳐 레이어 1개(줌당 반복 없음)로 만든다.
 * filter의 in-list는 원본의 `default: return null`(정의 안 된 노선명은 아예 안
 * 그림)을 재현한다. 체인(NAME_KEYED_CHAIN_NEXT_MINZOOM)이 있으면 다음 구간이
 * 시작하는 줄에서 maxzoom을 끊어 같은 노선이 두 번 겹쳐 그려지지 않게 한다.
 */
function translateNameKeyed(
  drafts: DraftLayer[],
  sourceLayer: string,
  hits: HarvestHit[],
  attrKey: "name" | "line_name",
): void {
  const zooms = [...new Set(hits.map((h) => h.zoom))].sort((a, b) => a - b);
  const sampleZoomHits = hits.filter((h) => h.zoom === zooms[zooms.length - 1]);
  const first = sampleZoomHits[0].result;
  const isArray = Array.isArray(first);
  const subCount = isArray ? (first as CapturedStyle[]).length : 1;
  const nextMinzoom = NAME_KEYED_CHAIN_NEXT_MINZOOM[sourceLayer];

  for (let idx = 0; idx < subCount; idx++) {
    const sample = (isArray
      ? (first as CapturedStyle[])[idx]
      : first) as CapturedStyle;
    const partial = stylesToPartials(sample)[0];
    if (!partial) continue;

    const matchPairs: unknown[] = [];
    const seenValues = new Set<string>();
    for (const hit of sampleZoomHits) {
      const style = (isArray
        ? (hit.result as CapturedStyle[])[idx]
        : hit.result) as CapturedStyle;
      const value = hit.attrs[attrKey];
      if (seenValues.has(value)) continue;
      seenValues.add(value);
      const color =
        partial.type === "fill"
          ? style.fill?.color
          : partial.type === "line"
            ? style.stroke?.color
            : style.text?.stroke?.color;
      matchPairs.push(value, color ?? "#ffffff");
    }
    const matchExpr = ["match", ["get", attrKey], ...matchPairs, "#ffffff"];

    const paint = { ...partial.paint };
    const layout = { ...partial.layout };
    if (partial.type === "fill") {
      paint["fill-color"] = matchExpr;
    } else if (partial.type === "line") {
      paint["line-color"] = matchExpr;
      paint["line-width"] = Math.max(
        MIN_SUBWAY_LINE_WIDTH,
        (sample.stroke?.width ?? 1) * SUBWAY_LINE_WIDTH_SCALE,
      );
    } else {
      paint["text-halo-color"] = matchExpr;
      paint["text-halo-width"] = SUBWAY_LABEL_HALO_WIDTH;
      const { size } = parseFont(sample.text?.font ?? "10px NanumGothic");
      layout["text-size"] = Math.max(
        MIN_SUBWAY_TEXT_SIZE,
        size * SUBWAY_TEXT_SIZE_SCALE,
      );
    }

    const layer = {
      id: `traffic-${sourceLayer}-${idx}`,
      type: partial.type,
      source: SOURCE_ID,
      "source-layer": sourceLayer,
      minzoom: resolveMinzoom(sourceLayer, zooms[0]),
      ...(nextMinzoom != null ? { maxzoom: nextMinzoom } : {}),
      filter: ["in", ["get", attrKey], ["literal", [...seenValues]]],
      ...(Object.keys(layout).length ? { layout } : {}),
      paint,
    } as unknown as LayerSpecification;
    drafts.push({ zIndex: sample.zIndex, layer });
  }
}

export function translateHarvest(harvest: HarvestOutput): LayerSpecification[] {
  const drafts: DraftLayer[] = [];

  const keptHits = harvest.hits.filter(
    (h) => !DROPPED_SOURCE_LAYERS.has(h.sourceLayer),
  );
  const bySourceLayer = groupBy(keptHits, (h) => h.sourceLayer);
  for (const [sourceLayer, hits] of bySourceLayer) {
    const dimension = hits[0].dimension;
    if (dimension === "none" || dimension === "s_level") {
      translateContinuous(drafts, sourceLayer, hits, dimension);
    } else if (dimension === "arrfckd_se") {
      translateArrfckd(drafts, sourceLayer, hits);
    } else {
      translateNameKeyed(drafts, sourceLayer, hits, dimension);
    }
  }

  drafts.push(...staticOverrides());

  drafts.sort((a, b) => a.zIndex - b.zIndex);
  return drafts.map((d) => d.layer);
}

/**
 * vl_ex_nrail_l_1116 / vl_rlroad_ctln_1118 — 원본이 offsetGeometry(f, ±1.17*r)로
 * 그리는 복선(선로 해치) 표현. geometry: function(...) 콜백이라 harvest.cjs가
 * 일반 채집으로 담을 수 없어(함수는 JSON으로 못 옮김) 여기 정적으로 옮겨 적는다.
 * OL의 resolution 배율(±1.17*r)은 확대해도 화면상 오프셋이 일정하게 유지되는
 * 효과라 MapLibre line-offset(캔버스 px 고정 단위)의 상수값과 그대로 대응된다.
 * 폭 자체는 원본에서 줄에 따라 변하지 않으므로 interpolate 없이 상수 그대로
 * 두되(굵기 문제는 도로/지하철만 지적됐음), 줌 구간은 하나로 합치고 maxzoom은
 * 생략한다(둘 다 서로 다른 실제 콘텐츠라 체인 충돌 없음).
 *
 * vl_rlroad_ctln_1118의 RRC001(일반철도) 분기는 원본에 stroke 키가 두 번
 * 있는 버그다(styleVal = { stroke: 검정, stroke: 흰 점선 }) — JS 객체 리터럴은
 * 나중 키가 이기므로 실제로는 흰 점선(#ffffff, width 2.5, dash [20,20])만
 * 렌더된다. 실제 V-World 화면과 맞추기 위해 이 "버그"를 그대로 재현한다.
 */
function staticOverrides(): DraftLayer[] {
  const drafts: DraftLayer[] = [];

  // vl_ex_nrail_l_1116 — 일반철도 복선 해치, zoom 12부터.
  {
    const sourceLayer = "vl_ex_nrail_l_1116";
    const minzoom = 12;
    drafts.push({
      zIndex: 42,
      layer: {
        id: `traffic-${sourceLayer}-center`,
        type: "line",
        source: SOURCE_ID,
        "source-layer": sourceLayer,
        minzoom,
        paint: { "line-color": "#b8b8b8", "line-width": 1 },
      } as unknown as LayerSpecification,
    });
    for (const [suffix, offset, zIndex] of [
      ["offset-a", 1.17, 40],
      ["offset-b", -1.17, 41],
    ] as const) {
      drafts.push({
        zIndex,
        layer: {
          id: `traffic-${sourceLayer}-${suffix}`,
          type: "line",
          source: SOURCE_ID,
          "source-layer": sourceLayer,
          minzoom,
          layout: { "line-cap": "butt", "line-join": "bevel" },
          paint: {
            "line-color": "#b8b8b8",
            "line-width": 4,
            "line-offset": offset,
            "line-dasharray": [0.25, 5],
          },
        } as unknown as LayerSpecification,
      });
    }
  }

  // vl_rlroad_ctln_1118 — 고속철도 궤도(RRC001, 흰 점선) + 일반철도 복선
  // 해치(RRC002, nrail과 같은 패턴). zoom 12부터.
  {
    const sourceLayer = "vl_rlroad_ctln_1118";
    const minzoom = 12;
    drafts.push({
      zIndex: 37,
      layer: {
        id: `traffic-${sourceLayer}-rrc001`,
        type: "line",
        source: SOURCE_ID,
        "source-layer": sourceLayer,
        minzoom,
        filter: [
          "all",
          ["==", ["get", "rlroad_se"], "RRC001"],
          ["==", ["get", "rlwty_se"], "RRT001"],
        ],
        paint: {
          "line-color": "#ffffff",
          "line-width": 2.5,
          "line-dasharray": [8, 8],
        },
      } as unknown as LayerSpecification,
    });

    const rrc002Filter = [
      "all",
      ["==", ["get", "rlroad_se"], "RRC002"],
      ["==", ["get", "rlwty_se"], "RRT001"],
    ];
    drafts.push({
      zIndex: 37,
      layer: {
        id: `traffic-${sourceLayer}-rrc002-center`,
        type: "line",
        source: SOURCE_ID,
        "source-layer": sourceLayer,
        minzoom,
        filter: rrc002Filter,
        paint: { "line-color": "#b8b8b8", "line-width": 1 },
      } as unknown as LayerSpecification,
    });
    for (const [suffix, offset, zIndex] of [
      ["offset-a", 1.17, 35],
      ["offset-b", -1.17, 36],
    ] as const) {
      drafts.push({
        zIndex,
        layer: {
          id: `traffic-${sourceLayer}-rrc002-${suffix}`,
          type: "line",
          source: SOURCE_ID,
          "source-layer": sourceLayer,
          minzoom,
          filter: rrc002Filter,
          layout: { "line-cap": "butt", "line-join": "bevel" },
          paint: {
            "line-color": "#b8b8b8",
            "line-width": 4.5,
            "line-offset": offset,
            "line-dasharray": [0.222, 4.444],
          },
        } as unknown as LayerSpecification,
      });
    }
  }

  return drafts;
}
