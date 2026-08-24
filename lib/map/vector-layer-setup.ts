"use client";

import type { Map as MaplibreMap } from "maplibre-gl";
import { teardownLayerGroup } from "@/lib/map/layer-lifecycle";
import { SLOT_OVERLAY_LAYER_ID } from "@/lib/map/slot-overlay";

/**
 * Polygon/LineString shapefile용 저수준 빌더 — lib/map/data-layer-setup.ts의
 * addPointLayerGroup과 대응하지만, 클러스터링/핀 이미지가 필요 없는 면·선 지오메트리용.
 */

export interface FillLayerIds {
  source: string;
  fill: string;
  outline: string;
}

export interface FillLayerGroupSpec {
  ids: FillLayerIds;
  data: GeoJSON.FeatureCollection;
  color: string;
}

export function addFillLayerGroup(
  map: MaplibreMap,
  spec: FillLayerGroupSpec,
): { teardown: () => void } {
  const { ids, data, color } = spec;

  if (!map.getSource(ids.source)) {
    map.addSource(ids.source, { type: "geojson", data });
  }
  if (!map.getLayer(ids.fill)) {
    map.addLayer(
      {
        id: ids.fill,
        type: "fill",
        source: ids.source,
        paint: { "fill-color": color, "fill-opacity": 0.35 },
      },
      SLOT_OVERLAY_LAYER_ID,
    );
  }
  if (!map.getLayer(ids.outline)) {
    map.addLayer(
      {
        id: ids.outline,
        type: "line",
        source: ids.source,
        paint: { "line-color": color, "line-width": 1.5 },
      },
      SLOT_OVERLAY_LAYER_ID,
    );
  }

  return {
    teardown: () =>
      teardownLayerGroup(map, {
        layerIds: [ids.fill, ids.outline],
        sourceIds: [ids.source],
      }),
  };
}

export interface LineLayerIds {
  source: string;
  line: string;
}

export interface LineLayerGroupSpec {
  ids: LineLayerIds;
  data: GeoJSON.FeatureCollection;
  color: string;
}

export function addLineLayerGroup(
  map: MaplibreMap,
  spec: LineLayerGroupSpec,
): { teardown: () => void } {
  const { ids, data, color } = spec;

  if (!map.getSource(ids.source)) {
    map.addSource(ids.source, { type: "geojson", data });
  }
  if (!map.getLayer(ids.line)) {
    map.addLayer(
      {
        id: ids.line,
        type: "line",
        source: ids.source,
        paint: { "line-color": color, "line-width": 2.5 },
      },
      SLOT_OVERLAY_LAYER_ID,
    );
  }

  return {
    teardown: () =>
      teardownLayerGroup(map, {
        layerIds: [ids.line],
        sourceIds: [ids.source],
      }),
  };
}
