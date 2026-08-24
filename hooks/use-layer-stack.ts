"use client";

import { useEffect, useRef, useState } from "react";
import type {
  GeoJSONSource,
  Map as MaplibreMap,
  MapGeoJSONFeature,
} from "maplibre-gl";
import type { DataLayerDef } from "@/lib/map/datasets/types";
import { registerClickRoutes, type ClickRoute } from "@/lib/map/click-router";
import { setPointerCursorOn } from "@/lib/map/cursor";
import { addDataLayer, addPointLayerGroup } from "@/lib/map/data-layer-setup";
import { addFillLayerGroup, addLineLayerGroup } from "@/lib/map/vector-layer-setup";
import {
  watchOutsideClick,
  type OutsideClickWatcher,
} from "@/lib/map/outside-click";
import { MAX_SPIDERFY_LEAVES, dedupeFeatures } from "@/lib/map/spiderfy";
import { useSpiderfy } from "@/hooks/use-spiderfy";
import {
  csvLayerIds,
  shapefileFillIds,
  shapefileLineIds,
  shapefilePointIds,
  type StackLayer,
} from "@/lib/map/layer-stack";
import type { UploadSelectedFeature } from "@/components/map/data/upload-popup";

// 검색(search-*)이 우선순위 0을 쓰므로 기존 레이어는 10번대부터, 업로드는 포인트를
// 그보다 낮춰 겹치지 않게, 면/선은 그 위에 겹친 포인트가 우선 반응하도록 한 단계 낮춘다.
const CURATED_CLICK_PRIORITY_BASE = 10;
const UPLOAD_POINT_CLICK_PRIORITY = 9;
const UPLOAD_AREA_CLICK_PRIORITY = 11;

export interface CuratedSelectedFeature {
  layer: DataLayerDef;
  properties: Record<string, unknown>;
  coordinates: [number, number] | null;
}

function pointCoordinates(
  feature: MapGeoJSONFeature,
): [number, number] | null {
  return feature.geometry.type === "Point"
    ? (feature.geometry.coordinates as [number, number])
    : null;
}

/**
 * 기존 데이터 레이어(hooks/use-data-layers.ts였던 것)와 CSV/Shapefile 업로드
 * (hooks/use-uploaded-layers.ts였던 것)를 하나로 합친 훅. 하나의 `stack` 배열을
 * 순서대로 addLayer하므로 드래그로 배열을 재배치하면(components/map/data/layer-stack-panel.tsx)
 * 그대로 지도 z-order가 바뀐다(map.moveLayer 불필요).
 *
 * 팝업 UI는 그대로 분리한다 — 기존 레이어는 스키마 기반 DetailPopup/DetailSheet를,
 * 업로드는 속성 전체를 나열하는 UploadPopup을 쓴다. 그래서 반환값도 두 계열로 나눈다.
 * spiderfy·바깥클릭 감지는 스택 전체에 하나씩만 공유한다 — key에 레이어별로 유니크한
 * point 레이어 id가 들어가 서로 충돌하지 않는다.
 */
export function useLayerStack(
  map: MaplibreMap | null,
  styleReady: boolean,
  stack: StackLayer[],
) {
  const [curatedSelected, setCuratedSelected] =
    useState<CuratedSelectedFeature | null>(null);
  const [uploadSelected, setUploadSelected] =
    useState<UploadSelectedFeature | null>(null);
  const outsideClickRef = useRef<OutsideClickWatcher | null>(null);
  const spiderfy = useSpiderfy(map, "layer-stack-spiderfy");

  useEffect(() => {
    if (!map) return;
    const watcher = watchOutsideClick(map, () => {
      setCuratedSelected(null);
      setUploadSelected(null);
    });
    outsideClickRef.current = watcher;
    return () => {
      watcher.dispose();
      outsideClickRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    if (!map || !styleReady) return;

    // Line/Polygon은 단일 대표 좌표가 없으므로 클릭 지점(event.lngLat)을 팝업
    // 앵커로 쓴다 — hooks/use-poi-selection.ts가 V-World POI 팝업에 쓰는 것과 같은 방식.
    const makeAreaClickHandler = (): ClickRoute["onClick"] => (
      feature,
      event,
    ) => {
      outsideClickRef.current?.markHandled(event);
      setUploadSelected({
        properties: (feature.properties ?? {}) as Record<string, string>,
        coordinates: [event.lngLat.lng, event.lngLat.lat],
      });
    };

    const cleanups = stack.map((item, index) => {
      if (item.kind === "curated") {
        const def = item.def;
        const { ids, teardown } = addDataLayer(map, def);
        const priority = CURATED_CLICK_PRIORITY_BASE + index;
        const hasCluster = !!def.source.cluster;

        const toggleSpiderfy = (
          anchor: [number, number],
          features: MapGeoJSONFeature[],
        ) => {
          const key = `${ids.point}:${anchor.join(",")}`;
          if (spiderfy.getCurrentKey() === key) {
            spiderfy.close();
            return;
          }
          spiderfy.open({
            key,
            anchor,
            color: def.color,
            icon: def.icon,
            sourceId: ids.source,
            originFeatureIds: features
              .map((feature) => feature.id)
              .filter((id): id is string | number => id != null),
            items: features.map((feature) => ({
              properties: (feature.properties ?? {}) as Record<
                string,
                unknown
              >,
              coordinates: (feature.geometry as GeoJSON.Point)
                .coordinates as [number, number],
            })),
            onSelect: (item) =>
              setCuratedSelected({
                layer: def,
                properties: item.properties,
                coordinates: item.coordinates,
              }),
          });
        };

        const onPointClick: ClickRoute["onClick"] = (feature, event) => {
          outsideClickRef.current?.markHandled(event);
          const overlapping = dedupeFeatures(
            map.queryRenderedFeatures(event.point, { layers: [ids.point] }),
          );
          if (
            overlapping.length > 1 &&
            overlapping.length <= MAX_SPIDERFY_LEAVES
          ) {
            const anchor = pointCoordinates(feature);
            if (!anchor) return;
            toggleSpiderfy(anchor, overlapping);
            spiderfy.markEventHandled(event);
            return;
          }
          setCuratedSelected({
            layer: def,
            properties: feature.properties as Record<string, unknown>,
            coordinates: pointCoordinates(feature),
          });
        };

        const onClusterClick: ClickRoute["onClick"] = (feature, event) => {
          outsideClickRef.current?.markHandled(event);
          const center = pointCoordinates(feature);
          const clusterId = feature.properties?.cluster_id;
          const source = map.getSource<GeoJSONSource>(ids.source);
          if (!center || clusterId == null || !source) return;
          source
            .getClusterExpansionZoom(clusterId)
            .then((zoom) => map.easeTo({ center, zoom }))
            .catch(() => {});
        };

        const unregisterPoint = registerClickRoutes(
          [ids.point],
          priority,
          onPointClick,
        );
        const unregisterCluster = hasCluster
          ? registerClickRoutes([ids.cluster], priority, onClusterClick)
          : undefined;
        const resetCursor = setPointerCursorOn(
          map,
          hasCluster ? [ids.point, ids.cluster] : [ids.point],
        );

        return () => {
          unregisterPoint();
          unregisterCluster?.();
          resetCursor();
          teardown();
        };
      }

      if (item.kind === "csv" || item.geometryKind === "point") {
        const ids =
          item.kind === "csv" ? csvLayerIds(item.id) : shapefilePointIds(item.id);
        const { teardown } = addPointLayerGroup(map, {
          ids,
          data: item.data,
          cluster: {},
          color: item.color,
        });

        const toggleSpiderfy = (
          anchor: [number, number],
          features: MapGeoJSONFeature[],
        ) => {
          const key = `${ids.point}:${anchor.join(",")}`;
          if (spiderfy.getCurrentKey() === key) {
            spiderfy.close();
            return;
          }
          spiderfy.open({
            key,
            anchor,
            color: item.color,
            sourceId: ids.source,
            originFeatureIds: features
              .map((feature) => feature.id)
              .filter((id): id is string | number => id != null),
            items: features.map((feature) => ({
              properties: (feature.properties ?? {}) as Record<
                string,
                unknown
              >,
              coordinates: (feature.geometry as GeoJSON.Point)
                .coordinates as [number, number],
            })),
            onSelect: (leafItem) =>
              setUploadSelected({
                properties: leafItem.properties as Record<string, string>,
                coordinates: leafItem.coordinates,
              }),
          });
        };

        const onPointClick: ClickRoute["onClick"] = (feature, event) => {
          outsideClickRef.current?.markHandled(event);
          const overlapping = dedupeFeatures(
            map.queryRenderedFeatures(event.point, { layers: [ids.point] }),
          );
          if (
            overlapping.length > 1 &&
            overlapping.length <= MAX_SPIDERFY_LEAVES
          ) {
            const anchor = pointCoordinates(feature);
            if (!anchor) return;
            toggleSpiderfy(anchor, overlapping);
            spiderfy.markEventHandled(event);
            return;
          }
          const coordinates = pointCoordinates(feature);
          if (!coordinates) return;
          setUploadSelected({
            properties: (feature.properties ?? {}) as Record<string, string>,
            coordinates,
          });
        };

        const onClusterClick: ClickRoute["onClick"] = (feature, event) => {
          outsideClickRef.current?.markHandled(event);
          const center = pointCoordinates(feature);
          const clusterId = feature.properties?.cluster_id;
          const source = map.getSource<GeoJSONSource>(ids.source);
          if (!center || clusterId == null || !source) return;
          source
            .getClusterExpansionZoom(clusterId)
            .then((zoom) => map.easeTo({ center, zoom }))
            .catch(() => {});
        };

        const unregisterPoint = registerClickRoutes(
          [ids.point],
          UPLOAD_POINT_CLICK_PRIORITY,
          onPointClick,
        );
        const unregisterCluster = registerClickRoutes(
          [ids.cluster],
          UPLOAD_POINT_CLICK_PRIORITY,
          onClusterClick,
        );
        const resetCursor = setPointerCursorOn(map, [
          ids.point,
          ids.cluster,
        ]);

        return () => {
          unregisterPoint();
          unregisterCluster();
          resetCursor();
          teardown();
        };
      }

      if (item.geometryKind === "line") {
        const ids = shapefileLineIds(item.id);
        const { teardown } = addLineLayerGroup(map, {
          ids,
          data: item.data,
          color: item.color,
        });
        const unregister = registerClickRoutes(
          [ids.line],
          UPLOAD_AREA_CLICK_PRIORITY,
          makeAreaClickHandler(),
        );
        const resetCursor = setPointerCursorOn(map, [ids.line]);
        return () => {
          unregister();
          resetCursor();
          teardown();
        };
      }

      const ids = shapefileFillIds(item.id);
      const { teardown } = addFillLayerGroup(map, {
        ids,
        data: item.data,
        color: item.color,
      });
      const unregister = registerClickRoutes(
        [ids.fill],
        UPLOAD_AREA_CLICK_PRIORITY,
        makeAreaClickHandler(),
      );
      const resetCursor = setPointerCursorOn(map, [ids.fill]);
      return () => {
        unregister();
        resetCursor();
        teardown();
      };
    });

    return () => {
      cleanups.forEach((cleanup) => cleanup());
      // 레이어 구성이 바뀌는 모든 경우에 무조건 닫는다 — 소스/레이어가 다시 add되면
      // spiderfy가 참조하던 좌표/속성이 stale해질 수 있다.
      spiderfy.close();
    };
  }, [map, styleReady, stack, spiderfy]);

  return {
    curatedSelected,
    clearCuratedSelected: () => {
      setCuratedSelected(null);
      spiderfy.clearActive();
    },
    uploadSelected,
    clearUploadSelected: () => {
      setUploadSelected(null);
      spiderfy.clearActive();
    },
  };
}
