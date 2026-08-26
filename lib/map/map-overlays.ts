import type { Map as MaplibreMap } from "maplibre-gl";
import type { BasemapId } from "@/lib/map/basemaps";
import { TRAFFIC_V2_LAYER_IDS } from "@/lib/vworld/traffic-style";
import { POI_LAYER_IDS } from "@/lib/vworld/poi-layers";

export const MAP_OVERLAY_IDS = ["roads", "poi"] as const;
export type MapOverlayId = (typeof MAP_OVERLAY_IDS)[number];

export const HASH_KEY: Record<MapOverlayId, string> = {
  roads: "roads",
  poi: "poi",
};

/**
 * 사용자가 해시로 명시하지 않았을 때의 기본값.
 * 위성 항공사진에는 도로가 없다(POI 라벨만 공중에 떠 있음) — 위성일 때만 도로를
 * 기본 ON으로 둔다. 브이월드 기본 배경/OSM은 이미 자체 도로가 있어 기본 OFF.
 * 장소(POI)는 이 기능 이전부터 항상 켜져 있던 것과 동일하게 항상 기본 ON이다.
 */
export function defaultOverlayEnabled(
  id: MapOverlayId,
  basemap: BasemapId,
): boolean {
  if (id === "roads") return basemap === "satellite";
  return true;
}

/** 해시 값(신뢰할 수 없는 입력) → 활성 여부. "1"/"0"만 명시값으로 인정한다. */
export function resolveOverlayEnabled(
  raw: string | null | undefined,
  id: MapOverlayId,
  basemap: BasemapId,
): boolean {
  if (raw === "1") return true;
  if (raw === "0") return false;
  return defaultOverlayEnabled(id, basemap);
}

/** 토글 하나가 감추고 드러내는 레이어 id 목록. */
export function overlayLayerIds(id: MapOverlayId): string[] {
  return id === "roads" ? TRAFFIC_V2_LAYER_IDS : POI_LAYER_IDS;
}

/**
 * setLayoutProperty(visibility)로 전환한다 — 스타일을 다시 받아오지 않고 이미 로드된
 * 레이어의 표시 여부만 바꾼다. map.getLayer()로 가드하는 이유: 베이스맵(OSM 등)에
 * 따라 이 오버레이의 레이어 자체가 없을 수 있고, setStyle 전환 도중에도 호출될 수
 * 있어서다(둘 다 조용히 무시해도 안전 — 다음 style.load 때 다시 적용된다).
 */
export function applyOverlayVisibility(
  map: MaplibreMap,
  id: MapOverlayId,
  enabled: boolean,
): void {
  const visibility = enabled ? "visible" : "none";
  for (const layerId of overlayLayerIds(id)) {
    if (!map.getLayer(layerId)) continue;
    map.setLayoutProperty(layerId, "visibility", visibility);
  }
}
