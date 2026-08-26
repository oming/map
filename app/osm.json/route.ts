import type { StyleSpecification } from "maplibre-gl";
import { NextResponse } from "next/server";
import { OSM_STYLE } from "@/lib/map/osm-style";
import { SLOT_OVERLAY_LAYER } from "@/lib/map/slot-overlay";
import { POI_LAYERS } from "@/lib/vworld/poi-layers";
import { TRAFFIC_V2_LAYERS } from "@/lib/vworld/traffic-style";
import {
  getVWorldVectorTileUrl,
  VWORLD_TRAFFIC_MIN_ZOOM,
  VWORLD_VECTOR_MAX_ZOOM,
  VWORLD_VECTOR_MIN_ZOOM,
} from "@/lib/vworld/config";
import { SITE_URL } from "@/lib/site";
import {
  buildSeaLabelLayers,
  SEA_LABELS_SOURCE,
  SEA_LABELS_SOURCE_ID,
} from "@/lib/map/sea-labels";

function spliceBeforeFirstSymbolLayer(
  base: StyleSpecification["layers"],
  toInsert: StyleSpecification["layers"],
): StyleSpecification["layers"] {
  const index = base.findIndex((layer) => layer.type === "symbol");
  const at = index === -1 ? base.length : index;
  return [...base.slice(0, at), ...toInsert, ...base.slice(at)];
}

export async function GET() {
  const style: StyleSpecification = {
    ...OSM_STYLE,
    sprite: [
      // sprite id는 반드시 "basics"여야 한다 — OSM 스타일의 icon-image가 전부
      // "basics:icon-*" 프리픽스를 쓴다(tools/osm-style-builder/README.md 참고).
      { id: "basics", url: `${SITE_URL}/sprite-osm/basics/sprites` },
      // id를 "default"로 주면 MapLibre가 프리픽스 없이 해석한다 — POI_LAYERS의
      // icon-image 값(예: "cl_001")이 app/vworld.json과 동일하게 그대로 통한다.
      { id: "default", url: `${SITE_URL}/sprite/sprite` },
    ],
    glyphs: `${SITE_URL}/font/{fontstack}/{range}.pbf`,
    sources: {
      ...OSM_STYLE.sources,
      // OSM 자체 POI는 VersaTiles colorful 설계상 거의 안 보인다(opacity 낮음, 라벨 없음).
      // 대신 이 앱이 이미 갖고 있는 V-World POI(vworld.json과 동일한 소스/레이어)를 얹는다.
      vworldPoi: {
        type: "vector",
        tiles: [getVWorldVectorTileUrl("poi")],
        minzoom: VWORLD_VECTOR_MIN_ZOOM,
        maxzoom: VWORLD_VECTOR_MAX_ZOOM,
      },
      // OSM(VersaTiles Shortbread)은 자체 도로가 있어 기본은 꺼두지만(toggle
      // 기본값은 lib/map/map-overlays.ts), 사용자가 브이월드 도로 스타일로
      // 통일해서 보고 싶을 수 있어 소스/레이어는 다른 베이스맵과 동일하게 싣는다.
      vworldTraffic: {
        type: "vector",
        tiles: [getVWorldVectorTileUrl("traffic")],
        minzoom: VWORLD_TRAFFIC_MIN_ZOOM,
        maxzoom: VWORLD_VECTOR_MAX_ZOOM,
      },
      [SEA_LABELS_SOURCE_ID]: SEA_LABELS_SOURCE,
    },
    layers: [
      // OSM 자체 라벨(place_labels 등, 전부 symbol)을 가리지 않도록 첫 symbol
      // 레이어 앞에 끼워 넣는다 — OSM 도로/건물 폴리곤 위, 라벨 아래.
      ...spliceBeforeFirstSymbolLayer(OSM_STYLE.layers, TRAFFIC_V2_LAYERS),
      // 바다 이름은 배경 맥락이라 POI보다 아래에 깔린다.
      ...buildSeaLabelLayers("light"),
      ...POI_LAYERS,
      SLOT_OVERLAY_LAYER,
    ],
  };

  return NextResponse.json(style, {
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": "*",
    },
  });
}
