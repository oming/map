import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  PropertyValueSpecification,
} from "maplibre-gl";

import {
  subwayColorExpression,
  subwayNameFilter,
  SUBWAY_LINE_REF,
  SUBWAY_STATION_AREA_REF,
  SUBWAY_STATION_LABEL_REF,
} from "@/lib/vworld/subway-lines";

/**
 * V-World traffic 벡터 타일용 MapLibre 스타일 — 손으로 작성한 버전(v2).
 *
 * 기존 버전(v1, data/traffic-layers.json)은 V-World의 OpenLayers 명령형 스타일
 * 함수 fnKaisStyle을 tools/traffic-style-builder가 전수 호출해 채집·번역한
 * 빌드 산출물이다(46레이어 2,714줄). 원본 코드는 정확히 재현했지만, 정작 **실제
 * 타일에 무엇이 들어있는지는 확인하지 않아서** 아래 문제를 그대로 안고 있었다.
 *
 * 이 파일은 실제 타일을 전국 8개 지점 × 줌 6~19로 받아 디코딩한 실측표 위에
 * 다시 쓴 것이다. 색은 V-World 원본 팔레트를 그대로 쓴다.
 *
 * ── 실측으로 밝혀낸 것 ──────────────────────────────────────────────────
 *
 * 1. **`nsid_data.` 접두사** — V-World는 같은 소스레이어를 타일에 따라 평이름
 *    (`vl_ex_hwrdcenl_l_0612`) 또는 접두사가 붙은 이름
 *    (`nsid_data.vl_ex_hwrdcenl_l_0612`)으로 준다. 줌·지역에 따라 뒤섞여 있고
 *    규칙이 없다(같은 z15가 지역에 따라 둘 다 나온다). 스타일은 평이름만
 *    참조했으므로 접두사가 붙은 타일에서는 **매칭이 전부 실패**했다 — 지하철이
 *    z13~14에서, 철도가 대부분의 줌에서 통째로 안 보이던 원인이다.
 *    → withVWorldNamePrefixes()가 모든 레이어를 두 이름으로 복제한다.
 *
 * 2. **존재하지 않는 소스레이어** — v1이 스타일에 싣던 vl_ex_nrail_l_1116,
 *    vl_ex_ntunl_a_1516, vl_ex_nsta_a_1316, vl_arwfc_1618, vl_ex_sn·ln 계열은
 *    8개 지점 어디에도 없었다. V-World 스타일 코드에는 있지만 타일에는 없는
 *    분기다. 전부 뺐다.
 *
 * 3. **고줌에서 도로는 선이 아니라 면** — 중심선(`_l_`)은 저줌에만, 도로 면
 *    (`_a_`)은 고줌에만 있다. v1은 면을 전부 드롭해서 고줌에서 도로가 사라졌다.
 *    등급마다 선→면을 같은 색으로 이어 붙인다.
 *
 * 4. **s_level = min(floor(zoom) - 1, maxSLevel)** — v1이 소스레이어마다 구운
 *    줌별 룩업 테이블 전부와 (레이어 × 줌) 156개 조합에서 일치한다. 이름(`_nm_`)
 *    레이어도 **같은 공식이 그대로 적용된다**(v1 채집본 대조로 확인 — maxSLevel=12).
 *    ⚠️ 이 공식을 어기고 이름 레이어에 더 거친 티어(예: 8)를 강제하면 **글자가
 *    겹쳐 보이는 것을 넘어 라벨이 도로에서 수백 미터 벗어난 위치에 찍힌다** —
 *    거친 티어는 점이 몇 개 안 남아 산길 급커브를 실제 선형 대신 산·밭을 가로지르는
 *    직선으로 단순화하기 때문이다(실측: 중부내륙고속도로 급커브 구간). z14 이상
 *    일부 타일에 s_level=12 데이터 자체가 없어 라벨이 종종 빠지는 대가가 있지만,
 *    V-World 공식 웹지도도 정확히 이렇게 동작한다 — 없는 라벨이 틀린 위치의
 *    라벨보다 낫다.
 *
 * 5. **v1이 놓친 데이터** — 지하철 역명(vl_ex_subwsta_l_nm_*), 철도 노선명
 *    (rlway_nm), 도로시설명(arrfc_nm — 터널·지하보도·교차로)은 타일에 들어있는데
 *    v1의 채집 목록에 아예 없었다. 라벨로 추가했다.
 *
 * 6. **road_se / rlroad_se** — V-World 원본이 안 쓰는 속성이라 의미가 문서에 없지만,
 *    지역별 분포를 실측해 도로법 등급(MINOR_ROAD_WIDTH_SCALE 주석)과 철도 종별
 *    (RAIL_CLASS_SCALE 주석)임을 확정했다.
 *
 * ── V-World가 주지 않아 표현할 수 없는 것 ──────────────────────────────
 *
 * - z8 이하: traffic 타일에 도로 데이터가 없다(고속도로는 z9부터).
 * - 지하철: 선은 z13부터(vl_ex_subwln_l_1214), 노선명은 z15부터, 역명은 z16부터다.
 * - **시내 도로명이 없다.** 이름을 가진 건 고속도로(z9~16)와 도시고속도로(z9~15)뿐이고,
 *   국도·지방도·주요도로·일반도로 소스레이어의 속성은 gid/s_level/e_level/road_se가
 *   전부다. V-World 벡터 타일 레이어는 poi와 traffic 둘뿐이라(docs/백터_API.md) 다른
 *   벡터 소스로 우회할 수도 없다 — 시내 도로명이 필요하면 자체 라벨을 가진 OSM
 *   베이스맵을 쓴다.
 * - z16 이상에는 도로 **선** 레이어가 하나도 없다(면만 남는다). ROAD_AREA_OPACITY 참고.
 */

const SOURCE_ID = "vworldTraffic";
const LAYER_PREFIX = "traffic2";

/**
 * V-World가 타일에 따라 붙였다 뗐다 하는 소스레이어 이름 접두사.
 * 어느 쪽이 올지 예측할 수 없어 모든 레이어를 두 이름으로 만든다 — 타일에 없는
 * 쪽은 MapLibre가 조용히 건너뛰므로(빈 source-layer) 렌더 비용이 없다.
 */
const NSID_PREFIX = "nsid_data.";

function withVWorldNamePrefixes(
  layers: readonly LayerSpecification[],
): LayerSpecification[] {
  return layers.flatMap((layer) => {
    const sourceLayer = (layer as { "source-layer"?: string })["source-layer"];
    if (!sourceLayer) return [layer];
    return [
      layer,
      {
        ...layer,
        id: `${layer.id}--nsid`,
        "source-layer": `${NSID_PREFIX}${sourceLayer}`,
      } as LayerSpecification,
    ];
  });
}

// ---------------------------------------------------------------------------
// 줌 범위 — 소스레이어 이름 접미사에서 유도
// ---------------------------------------------------------------------------

/**
 * 소스레이어는 `vl_[ex_]<피처>_<geom>[_nm]_<AABB>` 꼴이고, 끝의 네 자리가 그
 * 레이어가 들어있는 줌 범위 AA~BB다(실측으로 전수 대조 확인). MapLibre의
 * layer.maxzoom은 "이 줌 이상에서 숨김"이라 상한이 BB+2가 된다.
 *
 * 이 규칙 덕분에 레이어마다 줌을 손으로 적을 필요가 없고, V-World가 데이터를
 * 주지 않는 줌에 레이어를 켜 두는 실수 자체가 불가능해진다.
 */
function zoomRange(sourceLayer: string): { minzoom: number; maxzoom: number } {
  const match = /_(\d{2})(\d{2})$/.exec(sourceLayer);
  if (!match) {
    throw new Error(
      `소스레이어 이름에서 줌 범위를 읽을 수 없습니다: ${sourceLayer}`,
    );
  }
  return { minzoom: Number(match[1]) + 1, maxzoom: Number(match[2]) + 2 };
}

/** V-World 최대 줌(19) 위로는 MapLibre가 마지막 타일을 확대 재사용하도록 상한을 뺀다. */
const OVERZOOM_MAXZOOM = 21;

function zoomProps(
  sourceLayer: string,
  minzoomFloor = 0,
): { minzoom: number; maxzoom?: number } {
  const { minzoom, maxzoom } = zoomRange(sourceLayer);
  return {
    minzoom: Math.max(minzoom, minzoomFloor),
    ...(maxzoom >= OVERZOOM_MAXZOOM ? {} : { maxzoom }),
  };
}

// ---------------------------------------------------------------------------
// 공통 헬퍼
// ---------------------------------------------------------------------------

/** [zoom, px] 쌍 — interpolate는 마지막 stop을 유지하므로 오버줌에서도 안 끊긴다. */
type WidthStops = ReadonlyArray<readonly [number, number]>;

function widthExpression(
  stops: WidthStops,
  pad = 0,
): DataDrivenPropertyValueSpecification<number> {
  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    ...stops.flatMap(([zoom, width]) => [zoom, width + pad]),
  ] as unknown as DataDrivenPropertyValueSpecification<number>;
}

/**
 * 줌 기반 굵기에 데이터 구동 배율을 곱하고 상수 패드를 더한다.
 *
 * ⚠️ 배율을 interpolate **바깥**에서 곱하면(`["*", ["interpolate", …, ["zoom"], …], scale]`)
 * MapLibre가 스타일을 거부한다 — `["zoom"]`은 top-level step/interpolate의 입력으로만
 * 쓸 수 있다. 그래서 interpolate를 바깥에 두고 **각 stop의 출력값**에 배율을 건다
 * (줌+속성 동시 구동 함수의 표준 표기).
 */
function scaledWidth(
  stops: WidthStops,
  scale: ExpressionSpecification | undefined,
  pad = 0,
): DataDrivenPropertyValueSpecification<number> {
  if (!scale) return widthExpression(stops, pad);
  return [
    "interpolate",
    ["linear"],
    ["zoom"],
    ...stops.flatMap(([zoom, width]) => [
      zoom,
      pad === 0 ? ["*", width, scale] : ["+", ["*", width, scale], pad],
    ]),
  ] as unknown as DataDrivenPropertyValueSpecification<number>;
}

/**
 * V-World는 같은 도로를 여러 정밀도로 일반화한 버전(s_level)을 한 타일에 전부
 * 담아 보낸다 — 필터 없이 그리면 여러 단계가 겹친다. 어느 줌에서 어느 단계를
 * 쓸지는 소스레이어를 통틀어 공식 하나다.
 *
 * MapLibre는 filter 안의 ["zoom"]을 타일이 파싱되는 시점에 그 타일의 정수 줌으로
 * 한 번만 평가한다 — 그래서 레이어 하나로도 줌마다 다른 단계를 안정적으로 고른다.
 */
function sLevelFilter(maxSLevel: number): FilterSpecification {
  return [
    "==",
    ["to-number", ["get", "s_level"]],
    ["min", ["-", ["floor", ["zoom"]], 1], maxSLevel],
  ] as unknown as FilterSpecification;
}

/** 값이 비어 있는 라벨(V-World는 이름 없는 피처에 공백 한 칸을 넣는다)을 거른다. */
function hasLabelFilter(property: string): FilterSpecification {
  return [
    "all",
    ["has", property],
    ["!=", ["get", property], ""],
    ["!=", ["get", property], " "],
  ] as unknown as FilterSpecification;
}

// ---------------------------------------------------------------------------
// 도로 등급표
// ---------------------------------------------------------------------------

interface RoadClass {
  id: string;
  /** 주석/디버깅용 한글명 */
  label: string;
  /**
   * 이 등급이 등장하는 줌. 확대할수록 하위 등급이 차례로 더해지도록 계단식으로
   * 둔다(고속도로 → 도시고속 → 국도 → 지방도 → 주요도로 → 일반도로).
   * 데이터가 없는 줌으로 당길 수는 없어서 max(접미사 유도값, 이 값)으로 적용된다.
   */
  minzoom: number;
  /** 저줌 — 중심선. maxSLevel이 있으면 s_level 필터를 붙인다. */
  lineLayer?: { id: string; maxSLevel?: number };
  /** 고줌 — 도로 면. V-World는 확대하면 도로를 면으로만 준다. */
  areaLayer?: string;
  /** 케이싱 색 — 없으면 케이싱 레이어를 안 만든다(가장 낮은 등급). */
  casing?: string;
  fill: string;
  /** 필 굵기. 케이싱은 여기에 casingPad를 더한 굵기로 그린다. */
  width: WidthStops;
  casingPad: number;
  /** 등급 안에서 다시 나뉘는 경우의 폭 배율(선 레이어에만 적용). */
  widthScale?: ExpressionSpecification;
}

/**
 * 일반도로(vl_rodway_ctln_1214)의 road_se — 도로법 등급이다. 코드 의미는 문서에 없고
 * V-World 원본 스타일도 이 속성을 안 쓰지만, 지역별 분포를 실측해 확정했다(각 코드가
 * 지역별로 배타적으로 나타난다):
 *
 *   RDC004 특별시도  서울 종로 26.6% (타 지역 0%)
 *   RDC005 광역시도  부산 93.6% · 광주 69.1% · 대전 29.4%
 *   RDC006 시도      수원·강릉·제주·안성·세종 38~98%
 *   RDC007 군도      의성 71.9% · 양평 96.3% · 고성 96.6%
 *   RDC008 구도      구가 설치된 시에만 (서울 58.5% · 대전 68.9% · 수원 60.8%)
 *   RDC010 기타      전 지역 소량
 *
 * 코드가 지역별로 배타적이라 한 화면에서는 보통 2~3단으로 보인다. 고줌의 도로 면
 * (vl_rodway_bndry_1518)에는 road_se가 없으므로 선이 사는 z14~15에만 적용된다.
 */
const MINOR_ROAD_WIDTH_SCALE = [
  "match",
  ["get", "road_se"],
  ["RDC004", "RDC005"],
  1.5,
  ["RDC006"],
  1.25,
  ["RDC007", "RDC008"],
  1,
  0.8,
] as unknown as ExpressionSpecification;

/** 낮은 등급 → 높은 등급 순. 이 순서가 그대로 케이싱/필 그룹의 그리기 순서다. */
const ROAD_CLASSES: readonly RoadClass[] = [
  {
    id: "minor",
    label: "일반도로",
    minzoom: 14,
    lineLayer: { id: "vl_rodway_ctln_1214" },
    areaLayer: "vl_rodway_bndry_1518",
    casing: "#cfcabe",
    fill: "#f4f3f1",
    width: [
      [14, 1.4],
      [16, 3],
      [18, 6],
      [20, 10],
      [22, 18],
    ],
    casingPad: 1.4,
    widthScale: MINOR_ROAD_WIDTH_SCALE,
  },
  {
    id: "main",
    label: "주요도로",
    minzoom: 13,
    lineLayer: { id: "vl_ex_mainrdcenl_l_0913", maxSLevel: 13 },
    areaLayer: "vl_ex_mainrd_a_1418",
    casing: "#e2d3ad",
    fill: "#f0ebd8",
    width: [
      [13, 1.2],
      [15, 2.6],
      [17, 5.5],
      [19, 9.5],
      [22, 18],
    ],
    casingPad: 1.8,
  },
  {
    id: "local",
    label: "지방도",
    minzoom: 12,
    lineLayer: { id: "vl_ex_localrdcenl_l_0713", maxSLevel: 13 },
    areaLayer: "vl_ex_localrda_a_1418",
    casing: "#decc96",
    fill: "#efe7cd",
    width: [
      [12, 1.4],
      [14, 2.8],
      [17, 6],
      [19, 10],
      [22, 19],
    ],
    casingPad: 1.8,
  },
  {
    id: "national",
    label: "국도",
    minzoom: 11,
    lineLayer: { id: "vl_ex_nardcenl_l_0713", maxSLevel: 13 },
    areaLayer: "vl_ex_narda_a_1418",
    casing: "#cdba8e",
    fill: "#efe0b3",
    width: [
      [11, 1.4],
      [14, 3.2],
      [17, 7],
      [19, 12],
      [22, 22],
    ],
    casingPad: 2,
  },
  {
    id: "cityhighway",
    label: "도시고속도로",
    minzoom: 10,
    lineLayer: { id: "vl_ex_cityhwrdcenl_l_0712", maxSLevel: 12 },
    areaLayer: "vl_ex_cityhwrda_a_1318",
    casing: "#d2b86e",
    fill: "#f1d481",
    width: [
      [10, 1.6],
      [13, 3.4],
      [16, 7.5],
      [19, 15],
      [22, 28],
    ],
    casingPad: 2.2,
  },
  {
    id: "highway",
    label: "고속도로",
    minzoom: 9,
    lineLayer: { id: "vl_ex_hwrdcenl_l_0612", maxSLevel: 12 },
    areaLayer: "vl_ex_hwrda_a_1318",
    casing: "#d2b86e",
    fill: "#f1d481",
    width: [
      [9, 1.8],
      [12, 3],
      [15, 6],
      [18, 13],
      [22, 32],
    ],
    casingPad: 2.4,
  },
];

function roadLineLayer(
  roadClass: RoadClass,
  role: "casing" | "fill",
): LayerSpecification[] {
  const source = roadClass.lineLayer;
  if (!source) return [];
  return [
    {
      id: `${LAYER_PREFIX}-${source.id}-${role}`,
      type: "line",
      source: SOURCE_ID,
      "source-layer": source.id,
      ...zoomProps(source.id, roadClass.minzoom),
      ...(source.maxSLevel === undefined
        ? {}
        : { filter: sLevelFilter(source.maxSLevel) }),
      layout: { "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": role === "casing" ? roadClass.casing! : roadClass.fill,
        // 배율을 곱한 **뒤** 케이싱 패드를 더한다 — 패드까지 같이 곱하면 등급이 낮은
        // 도로일수록 테두리가 얇아져 케이싱이 사라진다.
        "line-width": scaledWidth(
          roadClass.width,
          roadClass.widthScale,
          role === "casing" ? roadClass.casingPad : 0,
        ),
      },
    },
  ];
}

/**
 * 도로 면 불투명도 — 밑에 깔린 위성사진·건물이 비쳐 보이게 한다.
 *
 * **z16 이상에는 도로 선 레이어가 하나도 없다**(등급별로 중심선은 저줌, 면은 고줌인데
 * 가장 늦게까지 남는 선인 vl_rodway_ctln_1214가 z15에서 끝난다). 그래서 이 한 값이
 * 곧 "고줌 전체 도로 투명도"다 — 선 쪽에 line-opacity를 따로 줄 필요가 없고, 주면
 * 케이싱이 필 아래로 비쳐서 오히려 지저분해진다.
 *
 * 겹치는 등급의 면이 만나는 교차로에서는 색이 두 번 얹혀 조금 진해진다(허용).
 */
const ROAD_AREA_OPACITY = [
  "interpolate",
  ["linear"],
  ["zoom"],
  14, 0.75, // 고속·도시고속 면이 처음 나오는 줌 — 도로망이 먼저 눈에 들어오게
  15, 0.55,
  16, 0.35, // interpolate는 마지막 stop을 유지하므로 z16+ 전 구간 0.35
] as unknown as DataDrivenPropertyValueSpecification<number>;

/**
 * 고줌 구간의 도로 면. 선과 같은 배색을 쓰되 케이싱은 별도 레이어 대신
 * fill-outline-color로 낸다 — 면은 폭을 지오메트리로 이미 갖고 있다.
 */
function roadAreaLayer(roadClass: RoadClass): LayerSpecification[] {
  if (!roadClass.areaLayer) return [];
  return [
    {
      id: `${LAYER_PREFIX}-${roadClass.areaLayer}`,
      type: "fill",
      source: SOURCE_ID,
      "source-layer": roadClass.areaLayer,
      ...zoomProps(roadClass.areaLayer, roadClass.minzoom),
      paint: {
        "fill-color": roadClass.fill,
        // fill-outline-color도 같은 불투명도를 따르므로 테두리만 튀지 않는다.
        "fill-outline-color": roadClass.casing ?? roadClass.fill,
        "fill-opacity": ROAD_AREA_OPACITY,
      },
    },
  ];
}

// ---------------------------------------------------------------------------
// 철도 — 사용자 요구상 고속도로급 중요도로 다룬다
// ---------------------------------------------------------------------------

const RAIL_SOURCE = "vl_rlroad_ctln_1118";
const RAIL_COLOR = "#8a8a8a";
const RAIL_WIDTH: WidthStops = [
  [12, 1.8],
  [15, 3],
  [18, 5],
  [22, 8],
];

/**
 * 철도 종별(rlroad_se) — 실측으로 확인: RRC001은 고속철도 전용선(강릉선),
 * RRC002는 일반철도(경부선·영동선·경전선·동해남부선 등)다. line-dasharray는 데이터
 * 구동이 안 되므로 침목 간격은 그대로 두고 색과 굵기로만 구분한다.
 */
const RAIL_HIGHSPEED_COLOR = "#5f6672";
const RAIL_CLASS_SCALE = [
  "match",
  ["get", "rlroad_se"],
  "RRC001",
  1.35,
  1,
] as unknown as ExpressionSpecification;

/**
 * V-World 원본은 복선을 line-offset ±1.17로 두 줄 그렸다(레이어 3개).
 * 여기서는 표준 웹지도의 철도 관용 표현 — 회색 실선 위에 흰 파선을 얹어 침목
 * 느낌을 낸다 — 을 쓴다. 레이어 2개로 끝나고 줌에 따라 자연스럽게 굵어진다.
 *
 * rlwty_se(지상/지하) 필터는 붙이지 않는다. V-World 원본은 지상 구간만 그렸지만,
 * 실측상 그러면 철도가 대부분의 줌에서 거의 사라진다.
 */
const RAIL_LAYERS: readonly LayerSpecification[] = [
  {
    id: `${LAYER_PREFIX}-${RAIL_SOURCE}-base`,
    type: "line",
    source: SOURCE_ID,
    "source-layer": RAIL_SOURCE,
    ...zoomProps(RAIL_SOURCE),
    layout: { "line-join": "round" },
    paint: {
      "line-color": [
        "match",
        ["get", "rlroad_se"],
        "RRC001",
        RAIL_HIGHSPEED_COLOR,
        RAIL_COLOR,
      ] as unknown as DataDrivenPropertyValueSpecification<string>,
      "line-width": scaledWidth(RAIL_WIDTH, RAIL_CLASS_SCALE),
    },
  },
  {
    id: `${LAYER_PREFIX}-${RAIL_SOURCE}-hatch`,
    type: "line",
    source: SOURCE_ID,
    "source-layer": RAIL_SOURCE,
    ...zoomProps(RAIL_SOURCE),
    layout: { "line-join": "round" },
    paint: {
      "line-color": "#ffffff",
      // 실선 굵기에서 일정하게 빼야 고속철도 쪽 침목이 같은 비율로 보인다.
      "line-width": scaledWidth(RAIL_WIDTH, RAIL_CLASS_SCALE, -0.9),
      "line-dasharray": [2, 3],
    },
  },
];

// ---------------------------------------------------------------------------
// 지하철
// ---------------------------------------------------------------------------

/**
 * 같은 노선을 줌 구간을 나눠 두 벌 제공한다(저줌 subwln z13~15, 고줌 ssubwln
 * z16~). 구간 경계는 이름 접미사가 담고 있어 zoomProps가 겹침 없이 이어 붙인다.
 * z12 이하로는 V-World가 지하철 데이터를 주지 않는다.
 */
const SUBWAY_LINE_SOURCES: ReadonlyArray<{ id: string; width: WidthStops }> = [
  {
    id: "vl_ex_subwln_l_1214",
    width: [
      [13, 2.6],
      [15, 4.4],
    ],
  },
  {
    id: "vl_ex_ssubwln_l_1518",
    width: [
      [16, 5],
      [19, 8],
      [22, 12],
    ],
  },
];

function subwayLineLayer(source: {
  id: string;
  width: WidthStops;
}): LayerSpecification {
  return {
    id: `${LAYER_PREFIX}-${source.id}`,
    type: "line",
    source: SOURCE_ID,
    "source-layer": source.id,
    ...zoomProps(source.id),
    filter: subwayNameFilter(SUBWAY_LINE_REF),
    layout: { "line-join": "round" },
    paint: {
      "line-color": subwayColorExpression(SUBWAY_LINE_REF),
      "line-width": widthExpression(source.width),
    },
  };
}

/** 지하철 역사 구내 — 노선색 반투명. */
const SUBWAY_STATION_AREA_LAYER: LayerSpecification = {
  id: `${LAYER_PREFIX}-vl_ex_subwa_a_1518`,
  type: "fill",
  source: SOURCE_ID,
  "source-layer": "vl_ex_subwa_a_1518",
  ...zoomProps("vl_ex_subwa_a_1518"),
  filter: subwayNameFilter(SUBWAY_STATION_AREA_REF),
  paint: {
    "fill-color": subwayColorExpression(SUBWAY_STATION_AREA_REF),
    "fill-opacity": 0.6,
  },
};

// ---------------------------------------------------------------------------
// 도로 시설(터널·지하보도·교차로 등)
// ---------------------------------------------------------------------------

/** 시설 종류 코드(arrfckd_se)별 색 — v1은 레이어 5개로 쪼갰지만 색만 다르다. */
const FACILITY_FILL: ExpressionSpecification = [
  "match",
  ["get", "arrfckd_se"],
  ["PRF002", "PRF003", "PRF004", "PRF005", "PRF006", "PRF007", "PRF008"],
  "#eae6d0",
  ["PRF009", "PRF010", "PRF011"],
  "#e1e1e1",
  ["PRF015"],
  "#e2e2e2",
  "#eaeaea",
] as unknown as ExpressionSpecification;

const FACILITY_OUTLINE: ExpressionSpecification = [
  "match",
  ["get", "arrfckd_se"],
  ["PRF002", "PRF003", "PRF004", "PRF005", "PRF006", "PRF007", "PRF008"],
  "#d8d2ba",
  ["PRF009", "PRF010", "PRF011"],
  "#e1e1e1",
  ["PRF012", "PRF016"],
  "#eaeaea",
  ["PRF015"],
  "#c5c4c4",
  // 기본값 = PRF013. 실측상 타일에 나오는 코드는 002~005·009·012·013·015·016뿐이다.
  "#e2e2e2",
] as unknown as ExpressionSpecification;

const FACILITY_SOURCE = "vl_arrfc_1318";

const FACILITY_AREA_LAYER: LayerSpecification = {
  id: `${LAYER_PREFIX}-${FACILITY_SOURCE}`,
  type: "fill",
  source: SOURCE_ID,
  "source-layer": FACILITY_SOURCE,
  ...zoomProps(FACILITY_SOURCE),
  paint: {
    "fill-color": FACILITY_FILL,
    "fill-outline-color": FACILITY_OUTLINE,
    "fill-opacity": 0.35,
  },
};

// ---------------------------------------------------------------------------
// 라벨
// ---------------------------------------------------------------------------

const LABEL_FONT = ["NanumGothic ExtraBold"];

/**
 * 모든 라벨 레이어에 공통으로 붙이는 레이아웃 — 타일 경계 이중 렌더링을 막는다.
 *
 * V-World 벡터 타일 피처에는 벡터 타일 스펙의 네이티브 `id`가 없다(실측: 모든
 * source-layer에서 feature.id === undefined, gid는 properties 안의 일반 속성일 뿐).
 * MapLibre의 크로스 타일 심볼 중복 제거(CrossTileSymbolIndex)는 이 id로 같은 피처의
 * 여러 타일 사본을 하나로 묶는데, id가 없으면 이게 안 먹는다. 그 결과 타일 경계를
 * 가로지르는 긴 도로(특히 s_level로 단순화해 몇 안 되는 점으로 이어진 고속도로)의
 * 이름이 인접 타일 양쪽에서 각자 배치를 계산해 경계 부근에서 겹쳐 찍힌다 — 실측:
 * "분당내곡간도시고속화도로"가 같은 화면 좌표 부근에 최소 3벌 겹쳐 글자가 뭉개짐.
 *
 * symbol-avoid-edges를 켜면 타일 버퍼 구간(경계 부근)에는 아예 배치하지 않아 이
 * 이중 렌더링이 사라진다 — line 배치 라벨뿐 아니라 point 배치(역명 등)도 같은
 * 구조적 원인으로 겹칠 수 있어 모든 라벨 레이어에 공통 적용한다.
 */
const TILE_EDGE_LABEL_LAYOUT = { "symbol-avoid-edges": true } as const;

/**
 * 도로명 라벨 배색 — V-World 원본(흰 글씨 + 도로색과 비슷한 갈색 halo)은 대비가
 * 약해서, 이 저장소 OSM 베이스맵의 라벨 관례를 따른다: 진한 글씨 + 두껍고 흐린
 * 흰 halo. halo가 밝은 배경을 만들어줘 위성사진 위에서도 읽힌다.
 */
const ROAD_LABEL_PAINT = {
  "text-color": "#1f2937",
  "text-halo-color": "rgba(255,255,255,0.9)",
  "text-halo-width": 2,
  "text-halo-blur": 0.5,
} as const;

/** 시설명(터널·지하보도·교차로)은 도로명보다 한 단계 옅게 — 보조 정보다. */
const FACILITY_LABEL_PAINT = {
  "text-color": "#4b5563",
  "text-halo-color": "rgba(255,255,255,0.9)",
  "text-halo-width": 1.8,
  "text-halo-blur": 0.5,
} as const;

const ROAD_LABEL_SIZE: WidthStops = [
  [9, 11],
  [13, 13],
  [16, 15],
  [19, 17],
];

/**
 * 이름(`_nm_`) 레이어의 s_level 티어 — 지오메트리 레이어와 같은 공식
 * (`s_level == min(floor(zoom) - 1, maxSLevel)`)을 쓰되, maxSLevel은 12(V-World
 * 원본 fnKaisStyle이 z13 이상에서 실제로 요구하는 값 — v1 채집본 대조로 확인)로 둔다.
 *
 * ⚠️ 한때 이 자리에 "이름 레이어는 공식이 안 통하니 s_level=8로 고정한다"는 다른
 * 해법이 있었다 — **틀렸다.** 실측(중부내륙고속도로, 산악 급커브 구간)으로 확인:
 * s_level=8처럼 거친 티어는 점이 몇 개 안 남아 굽이치는 실제 도로 대신 산과 밭을
 * 가로지르는 직선으로 단순화된다 — 라벨은 "도로 근처에 있지만 어긋난" 게 아니라
 * **도로에서 수백 미터 떨어진 지점**에 찍힌다. s_level=12(V-World 원본이 쓰는 값)는
 * 점이 훨씬 촘촘해(같은 구간에서 티어8 대비 4배 이상) 실제 선형을 따라가므로
 * 라벨이 도로 위에 정확히 얹힌다 — 동시에 글자가 짧은 구간에서 급격히 회전하며
 * 겹쳐 보이던 문제(별개로 발견했던 증상)도 함께 사라진다. 두 증상이 사실 같은
 * 원인(거친 티어의 코너 커팅)이었던 것.
 *
 * 트레이드오프: z13 이상 타일 중 일부는 s_level=12 데이터 자체를 안 보낸다(실측:
 * 8개 지점 중 다수 z14+ 타일에서 12 티어가 빠짐) — 그런 타일에서는 라벨이 아예 안
 * 뜬다. V-World 공식 웹지도도 정확히 이렇게 동작한다(라벨이 자주 빠짐) — 없는 것이
 * 틀린 위치에 뜨는 것보다 낫다.
 */
const LABEL_MAX_S_LEVEL = 12;

/**
 * z13 미만에서는 text-max-angle을 25 대신 90까지 풀어준다.
 *
 * z9~12는 s_level 8~11(거친 티어)을 쓰는데, 점이 몇 개 안 남아 실제로는 완만한
 * 굽이도 남은 두 점 사이의 각도로는 25도를 쉽게 넘는다(실측: 이 구간 도로명 43개
 * 중 41개가 25도 제한에 걸려 아예 렌더되지 않았다 — text-allow-overlap을 켜도
 * 그대로였으니 충돌이 아니라 각도 제한 자체가 원인). 90으로 풀어도 안전한 이유는
 * z13 이상과 달리 이 저줌 구간은 **화면에 실제로 차지하는 픽셀 폭이 작다** —
 * 같은 각도 변화라도 화면상 글자 회전은 훨씬 작게 보인다(z10·z12 양쪽에서 육안
 * 확인: 경부고속도로·평택제천고속도로 등이 굽은 구간에서도 깨끗하게 읽힌다).
 * z13부터는 s_level=12(정밀 티어)로 바뀌어 애초에 급격한 각도가 거의 없으므로
 * 원래 값(25 — V-World 원본과 동일)으로 돌아가도 라벨이 잘 뜬다.
 */
const LABEL_MAX_ANGLE = [
  "step",
  ["zoom"],
  90,
  13,
  25,
] as unknown as PropertyValueSpecification<number>;

interface LineLabel {
  sourceLayer: string;
  minzoom: number;
  /** 라벨 텍스트가 들어있는 속성 */
  property: string;
  /** s_level 필터를 적용할지. 이름(`_nm_`) 레이어만 해당 — 철도처럼 s_level이 없는 레이어는 생략. */
  hasSLevel?: boolean;
  size?: WidthStops | number;
  placement?: "line" | "point";
  paint?: Record<string, unknown>;
}

/**
 * 라벨의 minzoom은 대응하는 선(ROAD_CLASSES의 minzoom)과 동일하게 맞춘다 — 실측
 * 확인: "_nm_" 레이어는 이름 데이터를 지오메트리 레이어와 같은 줌부터 이미 갖고
 * 있다(고속도로명 z9, 도시고속도로명 z10 모두 확인됨). 예전에 한 줌 늦게 시작하도록
 * 뒀던 건 데이터가 없어서가 아니라 그냥 그렇게 정했던 것 — 도로가 보이는 줌부터
 * 이름도 바로 보이는 게 맞다.
 */
const LINE_LABELS: readonly LineLabel[] = [
  {
    sourceLayer: "vl_ex_hwrdcenl_l_nm_0818",
    minzoom: 9, // ROAD_CLASSES.highway.minzoom과 동일
    property: "lb_name_k",
    hasSLevel: true,
  },
  {
    sourceLayer: "vl_ex_cityhwrdcenl_l_nm_0818",
    minzoom: 10, // ROAD_CLASSES.cityhighway.minzoom과 동일
    property: "lb_name_k",
    hasSLevel: true,
  },
  // 철도 노선명 — v1이 놓쳤던 rlway_nm 속성.
  {
    sourceLayer: RAIL_SOURCE,
    minzoom: 13,
    property: "rlway_nm",
    size: [
      [13, 11],
      [17, 13],
    ],
    paint: {
      "text-color": "#4b5563",
      "text-halo-color": "rgba(255,255,255,0.9)",
      "text-halo-width": 1.8,
    },
  },
];

function lineLabelLayer(label: LineLabel): LayerSpecification {
  const size = label.size ?? ROAD_LABEL_SIZE;
  return {
    id: `${LAYER_PREFIX}-${label.sourceLayer}-${label.property}`,
    type: "symbol",
    source: SOURCE_ID,
    "source-layer": label.sourceLayer,
    ...zoomProps(label.sourceLayer, label.minzoom),
    filter: label.hasSLevel
      ? ([
          "all",
          sLevelFilter(LABEL_MAX_S_LEVEL),
          hasLabelFilter(label.property),
        ] as unknown as FilterSpecification)
      : hasLabelFilter(label.property),
    layout: {
      "text-field": ["get", label.property],
      "text-font": LABEL_FONT,
      "text-size":
        typeof size === "number" ? size : widthExpression(size),
      "symbol-placement": label.placement ?? "line",
      "text-max-angle": label.hasSLevel ? LABEL_MAX_ANGLE : 25,
      ...TILE_EDGE_LABEL_LAYOUT,
    },
    paint: (label.paint ?? ROAD_LABEL_PAINT) as never,
  };
}

/** 도로 시설명(터널·지하보도·교차로) — 면 위에 점 배치로 얹는다. */
const FACILITY_LABEL_LAYER: LayerSpecification = {
  id: `${LAYER_PREFIX}-${FACILITY_SOURCE}-arrfc_nm`,
  type: "symbol",
  source: SOURCE_ID,
  "source-layer": FACILITY_SOURCE,
  ...zoomProps(FACILITY_SOURCE, 15),
  filter: hasLabelFilter("arrfc_nm"),
  layout: {
    "text-field": ["get", "arrfc_nm"],
    "text-font": LABEL_FONT,
    "text-size": widthExpression([
      [15, 10],
      [18, 12.5],
    ]),
    "symbol-placement": "point",
    ...TILE_EDGE_LABEL_LAYOUT,
  },
  paint: FACILITY_LABEL_PAINT as never,
};

/** 지하철 노선명 — 흰 글씨 + 노선색 halo. */
const SUBWAY_LINE_LABEL_SOURCES: ReadonlyArray<{ id: string; size: number }> = [
  { id: "vl_ex_subwln_l_nm_1414", size: 12 },
  { id: "vl_ex_ssubwln_l_nm_1516", size: 12 },
  { id: "vl_ex_ssubwln_l_nm_1718", size: 14 },
];

function subwayLineLabelLayer(source: {
  id: string;
  size: number;
}): LayerSpecification {
  return {
    id: `${LAYER_PREFIX}-${source.id}`,
    type: "symbol",
    source: SOURCE_ID,
    "source-layer": source.id,
    ...zoomProps(source.id),
    filter: subwayNameFilter(SUBWAY_LINE_REF),
    layout: {
      "text-field": ["get", "lb_name_k"],
      "text-font": LABEL_FONT,
      "text-size": source.size,
      "symbol-placement": "line",
      ...TILE_EDGE_LABEL_LAYOUT,
    },
    paint: {
      "text-color": "#ffffff",
      "text-halo-color": subwayColorExpression(SUBWAY_LINE_REF),
      "text-halo-width": 2.5,
    },
  };
}

/**
 * 지하철 역명 — v1의 채집 목록에 아예 없던 소스레이어다(실측으로 발견).
 * 노선명과 같은 배색을 쓰되 line_name 속성으로 노선색을 고른다.
 */
const SUBWAY_STATION_LABEL_SOURCES: ReadonlyArray<{
  id: string;
  size: number;
}> = [
  { id: "vl_ex_subwsta_l_nm_1515", size: 12 },
  { id: "vl_ex_subwsta_l_nm_1616", size: 13 },
  { id: "vl_ex_subwsta_l_nm_1718", size: 14 },
];

function subwayStationLabelLayer(source: {
  id: string;
  size: number;
}): LayerSpecification {
  return {
    id: `${LAYER_PREFIX}-${source.id}`,
    type: "symbol",
    source: SOURCE_ID,
    "source-layer": source.id,
    ...zoomProps(source.id),
    filter: hasLabelFilter("lb_name_k"),
    layout: {
      "text-field": ["get", "lb_name_k"],
      "text-font": LABEL_FONT,
      "text-size": source.size,
      "symbol-placement": "point",
      ...TILE_EDGE_LABEL_LAYOUT,
    },
    paint: {
      "text-color": "#ffffff",
      "text-halo-color": subwayColorExpression(SUBWAY_STATION_LABEL_REF),
      "text-halo-width": 2.5,
    },
  };
}

// ---------------------------------------------------------------------------
// 조립 — 배열 순서가 곧 그리기 순서(MapLibre에는 z-index가 없다)
// ---------------------------------------------------------------------------

const AUTHORED_LAYERS: readonly LayerSpecification[] = [
  // 1. 시설 폴리곤(배경 맥락)
  FACILITY_AREA_LAYER,
  // 2. 도로 면(고줌 구간) — 선 아래에 깔아 두 표현이 겹치는 줌에서도 자연스럽게
  ...ROAD_CLASSES.flatMap(roadAreaLayer),
  // 3~4. 도로 선 — 모든 케이싱을 먼저, 모든 필을 나중에(교차로가 올바르게 이어진다)
  ...ROAD_CLASSES.flatMap((c) => roadLineLayer(c, "casing")),
  ...ROAD_CLASSES.flatMap((c) => roadLineLayer(c, "fill")),
  // 5. 철도
  ...RAIL_LAYERS,
  // 6. 지하철 — 역사 구내는 **반드시 도로 면보다 뒤**여야 한다. 역사 폴리곤
  //    (vl_ex_subwa_a_1518)과 일반도로 면(vl_rodway_bndry_1518)이 둘 다 정확히
  //    z16부터 나오는데, 앞에 두면 z16부터 역 구내가 도로에 통째로 덮인다.
  SUBWAY_STATION_AREA_LAYER,
  ...SUBWAY_LINE_SOURCES.map(subwayLineLayer),
  // 7. 라벨
  ...LINE_LABELS.map(lineLabelLayer),
  FACILITY_LABEL_LAYER,
  ...SUBWAY_LINE_LABEL_SOURCES.map(subwayLineLabelLayer),
  ...SUBWAY_STATION_LABEL_SOURCES.map(subwayStationLabelLayer),
];

export const TRAFFIC_V2_LAYERS: LayerSpecification[] =
  withVWorldNamePrefixes(AUTHORED_LAYERS);

export const TRAFFIC_V2_LAYER_IDS = TRAFFIC_V2_LAYERS.map((layer) => layer.id);
