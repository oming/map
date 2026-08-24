"use client";

import type { Map as MaplibreMap } from "maplibre-gl";
import type { ClusterSpec, DataLayerDef } from "@/lib/map/datasets/types";
import { teardownLayerGroup } from "@/lib/map/layer-lifecycle";
import {
  registerPinImage,
  STANDARD_PIN_WIDTH,
  type PinIcon,
} from "@/lib/map/pin-image";
import { SLOT_OVERLAY_LAYER_ID } from "@/lib/map/slot-overlay";

export interface DataLayerIds {
  source: string;
  point: string;
  cluster: string;
  clusterCount: string;
  image: string;
}

export function dataLayerIds(def: DataLayerDef): DataLayerIds {
  return {
    source: `dl-${def.id}`,
    point: `dl-${def.id}-point`,
    cluster: `dl-${def.id}-cluster`,
    clusterCount: `dl-${def.id}-cluster-count`,
    image: `dl-pin-${def.id}`,
  };
}

export interface PointLayerGroupSpec {
  ids: DataLayerIds;
  /** 정적 데이터셋은 URL 문자열, 런타임에 만든 데이터(예: CSV 업로드)는 인메모리
   *  FeatureCollection을 바로 넘긴다 — MapLibre GeoJSONSource는 둘 다 허용한다. */
  data: string | GeoJSON.FeatureCollection;
  cluster?: ClusterSpec;
  color: string;
  icon?: PinIcon;
  minzoom?: number;
}

/**
 * 핀 이미지 + 소스 + (선택) 클러스터 레이어 2개 + 포인트 심볼 레이어를 MapLibre에
 * 만든다. 큐레이션 데이터셋(`DataLayerDef`)과 CSV 업로드처럼 스키마가 없는 런타임
 * 데이터가 공유하는 저수준 빌더 — `addDataLayer`가 이 함수의 얇은 래퍼다.
 *
 * 스타일이 준비된 뒤(style.load 이후)에만 호출해야 한다. 반환된 teardown()은
 * 레이어 → 소스 → 이미지 순서를 지켜 정리한다 — 순서를 바꾸면 스타일 전환 중에
 * throw할 수 있다(lib/map/layer-lifecycle.ts).
 */
export function addPointLayerGroup(
  map: MaplibreMap,
  spec: PointLayerGroupSpec,
): { teardown: () => void } {
  const { ids, cluster, color, icon, minzoom } = spec;

  if (!map.getSource(ids.source)) {
    map.addSource(ids.source, {
      type: "geojson",
      data: spec.data,
      cluster: !!cluster,
      clusterRadius: cluster?.radius ?? 50,
      clusterMaxZoom: cluster?.maxZoom ?? 17,
      // spiderfy가 펼쳐진 동안 원본 핀을 feature-state로 숨기려면 안정적인
      // 숫자 id가 필요하다(GeoJSON feature 자체엔 id가 없다).
      generateId: true,
    });
  }

  registerPinImage(map, ids.image, {
    color,
    cssWidth: STANDARD_PIN_WIDTH,
    icon,
  });

  if (cluster && !map.getLayer(ids.cluster)) {
    map.addLayer(
      {
        id: ids.cluster,
        type: "circle",
        source: ids.source,
        filter: ["has", "point_count"],
        paint: {
          "circle-color": color,
          "circle-radius": ["step", ["get", "point_count"], 14, 5, 18, 15, 22],
          "circle-stroke-width": 2,
          "circle-stroke-color": "#ffffff",
        },
      },
      SLOT_OVERLAY_LAYER_ID,
    );
    map.addLayer(
      {
        id: ids.clusterCount,
        type: "symbol",
        source: ids.source,
        filter: ["has", "point_count"],
        layout: {
          "text-field": ["get", "point_count_abbreviated"],
          "text-font": ["NanumGothic Bold"],
          "text-size": 11,
        },
        paint: { "text-color": "#ffffff" },
      },
      SLOT_OVERLAY_LAYER_ID,
    );
  }

  if (!map.getLayer(ids.point)) {
    map.addLayer(
      {
        id: ids.point,
        type: "symbol",
        source: ids.source,
        minzoom,
        filter: cluster ? ["!", ["has", "point_count"]] : undefined,
        layout: {
          "icon-image": ids.image,
          "icon-anchor": "bottom",
          "icon-allow-overlap": true,
          "icon-ignore-placement": true,
        },
        paint: {
          // spiderfy로 펼쳐진 동안 원본 핀을 숨긴다 — hooks/use-spiderfy.ts의
          // open()/close()가 feature-state를 설정/해제한다.
          "icon-opacity": [
            "case",
            ["boolean", ["feature-state", "spiderfied"], false],
            0,
            1,
          ],
        },
      },
      SLOT_OVERLAY_LAYER_ID,
    );
  }

  return {
    teardown: () =>
      teardownLayerGroup(map, {
        layerIds: [ids.point, ids.cluster, ids.clusterCount],
        sourceIds: [ids.source],
        imageIds: [ids.image],
      }),
  };
}

/** 데이터셋 정의(`DataLayerDef`)를 위한 `addPointLayerGroup` 래퍼. */
export function addDataLayer(
  map: MaplibreMap,
  def: DataLayerDef,
): { ids: DataLayerIds; teardown: () => void } {
  const ids = dataLayerIds(def);
  const { teardown } = addPointLayerGroup(map, {
    ids,
    data: def.source.url,
    cluster: def.source.cluster,
    color: def.color,
    icon: def.icon,
    minzoom: def.minzoom,
  });
  return { ids, teardown };
}
