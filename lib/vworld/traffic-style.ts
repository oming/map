import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
} from "maplibre-gl";

import {
  subwayColorExpression,
  subwayNameFilter,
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
 *    줌별 룩업 테이블 전부와 (레이어 × 줌) 156개 조합에서 일치한다.
 *
 * 5. **v1이 놓친 데이터** — 지하철 역명(vl_ex_subwsta_l_nm_*), 철도 노선명
 *    (rlway_nm), 도로시설명(arrfc_nm — 터널·지하보도·교차로)은 타일에 들어있는데
 *    v1의 채집 목록에 아예 없었다. 라벨로 추가했다.
 *
 * ── V-World가 주지 않아 표현할 수 없는 것 ──────────────────────────────
 *
 * - z8 이하: traffic 타일에 도로 데이터가 없다(고속도로는 z9부터).
 * - 지하철: z13부터(vl_ex_subwln_l_1214). z12 이하로는 데이터가 없다.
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
}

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
        "line-width": widthExpression(
          roadClass.width,
          role === "casing" ? roadClass.casingPad : 0,
        ),
      },
    },
  ];
}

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
        "fill-outline-color": roadClass.casing ?? roadClass.fill,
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
      "line-color": RAIL_COLOR,
      "line-width": widthExpression(RAIL_WIDTH),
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
      "line-width": widthExpression(RAIL_WIDTH, -0.9),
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
    filter: subwayNameFilter("name"),
    layout: { "line-join": "round" },
    paint: {
      "line-color": subwayColorExpression("name"),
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
  filter: subwayNameFilter("line_name"),
  paint: {
    "fill-color": subwayColorExpression("line_name"),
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
  ["PRF015"],
  "#c5c4c4",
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

interface LineLabel {
  sourceLayer: string;
  minzoom: number;
  /** 라벨 텍스트가 들어있는 속성 */
  property: string;
  maxSLevel?: number;
  size?: WidthStops | number;
  placement?: "line" | "point";
  paint?: Record<string, unknown>;
}

/** 라벨은 대응하는 선보다 한두 줌 늦게 등장한다. */
const LINE_LABELS: readonly LineLabel[] = [
  {
    sourceLayer: "vl_ex_hwrdcenl_l_nm_0818",
    minzoom: 10,
    property: "lb_name_k",
    maxSLevel: 12,
  },
  {
    sourceLayer: "vl_ex_cityhwrdcenl_l_nm_0818",
    minzoom: 11,
    property: "lb_name_k",
    maxSLevel: 12,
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
    filter:
      label.maxSLevel === undefined
        ? hasLabelFilter(label.property)
        : ([
            "all",
            sLevelFilter(label.maxSLevel),
            hasLabelFilter(label.property),
          ] as unknown as FilterSpecification),
    layout: {
      "text-field": ["get", label.property],
      "text-font": LABEL_FONT,
      "text-size":
        typeof size === "number" ? size : widthExpression(size),
      "symbol-placement": label.placement ?? "line",
      "text-max-angle": 25,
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
    filter: subwayNameFilter("name"),
    layout: {
      "text-field": ["get", "lb_name_k"],
      "text-font": LABEL_FONT,
      "text-size": source.size,
      "symbol-placement": "line",
    },
    paint: {
      "text-color": "#ffffff",
      "text-halo-color": subwayColorExpression("name"),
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
    },
    paint: {
      "text-color": "#ffffff",
      "text-halo-color": subwayColorExpression("line_name"),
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
  SUBWAY_STATION_AREA_LAYER,
  // 2. 도로 면(고줌 구간) — 선 아래에 깔아 두 표현이 겹치는 줌에서도 자연스럽게
  ...ROAD_CLASSES.flatMap(roadAreaLayer),
  // 3~4. 도로 선 — 모든 케이싱을 먼저, 모든 필을 나중에(교차로가 올바르게 이어진다)
  ...ROAD_CLASSES.flatMap((c) => roadLineLayer(c, "casing")),
  ...ROAD_CLASSES.flatMap((c) => roadLineLayer(c, "fill")),
  // 5. 철도
  ...RAIL_LAYERS,
  // 6. 지하철 노선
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
