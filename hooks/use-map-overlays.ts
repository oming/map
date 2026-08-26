"use client";

import { useEffect, useState } from "react";
import type { Map as MaplibreMap } from "maplibre-gl";
import type { BasemapId } from "@/lib/map/basemaps";
import {
  applyOverlayVisibility,
  HASH_KEY,
  MAP_OVERLAY_IDS,
  resolveOverlayEnabled,
  type MapOverlayId,
} from "@/lib/map/map-overlays";
import {
  readHashParam,
  subscribeHashChange,
  writeHashParam,
} from "@/lib/map/hash-state";

type OverlayState = Record<MapOverlayId, boolean>;

function resolveAll(basemap: BasemapId): OverlayState {
  const entries = MAP_OVERLAY_IDS.map((id) => [
    id,
    resolveOverlayEnabled(readHashParam(HASH_KEY[id]), id, basemap),
  ]);
  return Object.fromEntries(entries) as OverlayState;
}

/**
 * 도로/장소 오버레이 토글. BasemapSwitcher(components/map/basemap/switcher.tsx)가
 * 쓴다 — ReactControl로 마운트돼 MapContext(useMap/useStyleReady) 밖이라
 * use-search-map-layers.ts와 같은 패턴으로 map.on("style.load")를 직접 구독한다.
 */
export function useMapOverlays(map: MaplibreMap, basemap: BasemapId) {
  const [overlays, setOverlays] = useState<OverlayState>(() =>
    resolveAll(basemap),
  );

  // 베이스맵이 바뀌면(해시 미지정 오버레이의) 기본값을 다시 계산한다 — 예: 위성으로
  // 전환 시 도로가 명시적으로 꺼져있지 않았다면 자동으로 켜진다. 사용자가 명시적으로
  // 껐다/켰다(해시에 값 있음)면 베이스맵이 바뀌어도 그대로 유지된다.
  // subscribeHashChange도 함께 구독한다 — toggle()의 writeHashParam(replaceState)은
  // 이 이벤트를 안 쏘지만, 뒤로/앞으로가기나 roads=/poi=가 포함된 링크로 진입하는
  // 경우처럼 "베이스맵은 그대로인데 오버레이 해시만 바뀌는" 경우 basemap 의존성
  // 하나만으로는 재계산이 트리거되지 않는다.
  useEffect(() => {
    const recompute = () => {
      setOverlays(resolveAll(basemap));
    };
    recompute();
    return subscribeHashChange(recompute);
  }, [basemap]);

  // 'style.load'는 최초 로드뿐 아니라 setStyle(베이스맵 전환)에도 재발화한다. 새
  // 스타일의 레이어는 항상 visibility 기본값(visible)으로 열리므로, 현재 overlays
  // 상태를 다시 적용해야 꺼둔 오버레이가 베이스맵 전환 후 되살아나지 않는다.
  //
  // map.isStyleLoaded() 폴백은 쓰지 않는다 — use-search-map-layers.ts에서 실측으로 확인한
  // 버그와 같은 패턴이다. isStyleLoaded()는 스타일 구조뿐 아니라 뷰포트 타일 로딩까지
  // 포함하는데(MapLibre Style.loaded()), 'style.load'는 구조 로드 시점에 한 번만
  // 발화하고 다시 오지 않는다. 이 effect가 커밋되는 시점에 'style.load'가 이미 지나갔고
  // 타일이 아직 안 실렸다면 그 폴백은 false를 반환하고, 이후 리스너는 다시 안 올 이벤트를
  // 기다리게 된다. 'idle'(카메라가 멈추고 타일이 전부 로드된 뒤 매번 재발화, 1회성 아님)로
  // 자가 치유한다 — applyOverlayVisibility는 같은 값으로 다시 불러도 안전(멱등)하므로
  // search 쪽과 달리 별도 가드 없이 그냥 호출한다.
  useEffect(() => {
    const apply = () => {
      for (const id of MAP_OVERLAY_IDS) {
        applyOverlayVisibility(map, id, overlays[id]);
      }
    };
    map.on("style.load", apply);
    map.on("idle", apply);
    return () => {
      map.off("style.load", apply);
      map.off("idle", apply);
    };
  }, [map, overlays]);

  const toggle = (id: MapOverlayId) => {
    setOverlays((prev) => {
      const next = !prev[id];
      writeHashParam(HASH_KEY[id], next ? "1" : "0");
      return { ...prev, [id]: next };
    });
  };

  return { overlays, toggle };
}
