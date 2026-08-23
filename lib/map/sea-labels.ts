import type {
  GeoJSONSourceSpecification,
  LayerSpecification,
} from "maplibre-gl";

/**
 * 동해·황해(서해)·남해·대한해협·제주해협 라벨. 브이월드 래스터 배경에도, OSM Shortbread
 * 스타일에도 바다 이름을 그리는 레이어가 아예 없어서(OSM은 `water-ocean`이 fill 뿐이고
 * place_labels가 sea/ocean kind를 필터로 걸러낸다) 이 앱이 직접 얹는다.
 *
 * 모든 베이스맵 스타일(app/vworld.json, app/osm.json)이 이 소스와 레이어를 함께 넣어야
 * 베이스맵을 전환해도 바다 이름이 유지된다 — lib/map/slot-overlay.ts와 같은 계약이다.
 *
 * 바다마다 고정 앵커 1개만 둔다. 줌 구간 티어나 고줌 반복 표시는 없다 — 화면이 그
 * 지점에서 멀어지면 자연히 안 보일 뿐이다. 좌표 출처는 SEAS 위 주석 참고.
 */
export const SEA_LABELS_SOURCE_ID = "sea-labels";

/**
 * 한글은 ExtraBold, 영문 병기 줄은 Bold — 한자는 쓰지 않는다.
 * ⚠️ 한자를 다시 넣게 되면 ExtraBold로 쓰면 안 된다 — public/font의 글리프를 확인해
 * 보면 ExtraBold는 한자 범위가 전부 38바이트 빈 pbf라 두부(□)로 렌더된다. Bold에만
 * 실제 글리프가 있다.
 */
const FONT_MAIN = "NanumGothic ExtraBold";
const FONT_SUB = "NanumGothic Bold";

/**
 * 바다는 조금 크게, 해협은 조금 작게 — 지도책의 통상 위계다.
 */
type SeaKind = "sea" | "strait";

interface SeaDef {
  id: string;
  /** 큰 글씨 줄(한글). */
  name: string;
  /** 작은 병기 줄(영문). */
  sub: string;
  kind: SeaKind;
  /** 고정 앵커 1개. */
  anchors: [number, number][];
}

/**
 * 좌표는 사용자가 브라우저에서 직접 확인해 준 값을 그대로 쓴다(자동 산출 좌표가 아니다).
 * 약간의 오차가 있을 수 있다고 전달받았으니, 나중에 지물과 겹치는 게 눈에 띄면 이 값부터
 * 의심할 것 — 자동으로 "더 안전한" 좌표로 되돌리지 말고 사용자에게 먼저 확인한다.
 */
const SEAS: SeaDef[] = [
  {
    id: "east",
    name: "동해",
    sub: "East Sea",
    kind: "sea",
    anchors: [[131.34864, 36.57285]],
  },
  {
    id: "west",
    name: "황해(서해)",
    sub: "Yellow Sea",
    kind: "sea",
    anchors: [[124.71926, 36.00877]],
  },
  {
    id: "south",
    name: "남해",
    sub: "South Sea",
    kind: "sea",
    anchors: [[128.0229, 33.9675]],
  },
  {
    id: "korea-strait",
    name: "대한해협",
    sub: "Korea Strait",
    kind: "strait",
    anchors: [[130.29696, 34.74639]],
  },
  {
    id: "jeju-strait",
    name: "제주해협",
    sub: "Jeju Strait",
    kind: "strait",
    anchors: [[126.73799, 33.74627]],
  },
];

type Feature = {
  type: "Feature";
  geometry: { type: "Point"; coordinates: [number, number] };
  properties: Record<string, string>;
};

function buildFeatures(): Feature[] {
  return SEAS.flatMap((sea) =>
    sea.anchors.map((coordinates) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates },
      properties: { name: sea.name, sub: sea.sub, kind: sea.kind },
    })),
  );
}

export const SEA_LABELS_SOURCE: GeoJSONSourceSpecification = {
  type: "geojson",
  data: { type: "FeatureCollection", features: buildFeatures() },
};

/** 위성사진 위에서는 남색 글씨가 묻힌다 — 베이스맵 밝기에 따라 색을 바꾼다. */
export type SeaLabelVariant = "light" | "satellite";

const PAINT: Record<SeaLabelVariant, LayerSpecification["paint"]> = {
  light: {
    "text-color": "#1d4e7a",
    "text-halo-color": "rgba(255,255,255,0.92)",
    "text-halo-width": 2.4,
  },
  satellite: {
    "text-color": "#ffffff",
    "text-halo-color": "rgba(0,0,0,0.6)",
    "text-halo-width": 2.6,
  },
};

/** 병기 줄(영문)의 font-scale. 한글 대비 이 비율로 작게 그린다. */
const SUB_FONT_SCALE = 0.55;

/** 큰 글씨(한글) + 병기 줄(영문)을 쌓은 두 줄 라벨. */
function stackedTextField(): unknown {
  return [
    "format",
    ["get", "name"],
    { "font-scale": 1.0, "text-font": ["literal", [FONT_MAIN]] },
    "\n",
    {},
    ["get", "sub"],
    { "font-scale": SUB_FONT_SCALE, "text-font": ["literal", [FONT_SUB]] },
  ];
}

/**
 * kind별 크기·자간. z14 이후로는 interpolate가 마지막 스톱 값에서 자동 클램프되므로
 * 확대해도 글자가 한없이 커지지 않는다.
 */
const SIZE_STOPS: Record<SeaKind, [number, number][]> = {
  sea: [
    [6, 18],
    [10, 24],
    [14, 26],
  ],
  strait: [
    [6, 14],
    [10, 17],
    [14, 18],
  ],
};
const LETTER_SPACING: Record<SeaKind, number> = { sea: 0.28, strait: 0.2 };

/**
 * kind(sea/strait)별로 레이어 2개만 만든다. 앵커는 전부 고정 지점이라 티어링이 필요
 * 없다 — 화면이 그 지점에서 멀어지면 V-World와 마찬가지로 자연히 안 보일 뿐이다.
 *
 * 라우트(app/vworld.json, app/osm.json)는 결과 배열을 POI 레이어 **앞**에 그대로
 * 펼쳐 넣는다 — 바다 이름은 배경 맥락이라는 계약.
 */
export function buildSeaLabelLayers(
  variant: SeaLabelVariant,
): LayerSpecification[] {
  const paint = PAINT[variant];

  // POI 라벨을 절대 밀어내지 않기 위한 조합:
  // allow-overlap  → 겹쳐도 항상 그린다(우리 라벨이 POI에 가려 사라지지 않는다)
  // ignore-placement → 충돌 인덱스에 자기를 등록하지 않는다(POI가 우리 때문에 사라지지 않는다)
  const overlap = {
    "text-allow-overlap": true,
    "text-ignore-placement": true,
  } as const;

  return (["sea", "strait"] as const).map((kind) => ({
    id: `sea-label-${kind}`,
    type: "symbol" as const,
    source: SEA_LABELS_SOURCE_ID,
    // minzoom 미지정 — 지도 자체 minZoom(components/map/v-world-map.tsx)에 숫자로
    // 종속시키지 않는다. 값이 바뀌어도 여기까지 고칠 필요 없게.
    filter: ["==", ["get", "kind"], kind],
    layout: {
      ...overlap,
      "text-field": stackedTextField(),
      "text-font": [FONT_SUB],
      "text-anchor": "center" as const,
      "text-line-height": 1.6,
      "text-letter-spacing": LETTER_SPACING[kind],
      "text-size": [
        "interpolate",
        ["linear"],
        ["zoom"],
        ...SIZE_STOPS[kind].flat(),
      ],
    },
    paint,
  })) as LayerSpecification[];
}
