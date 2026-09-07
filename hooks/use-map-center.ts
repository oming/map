"use client";

import { useEffect, useState } from "react";
import type { Map as MaplibreMap } from "maplibre-gl";

export interface MapCenter {
  lng: number;
  lat: number;
}

/** 소수점 3자리 ≈ 100m. SWR 키를 안정시켜 미세한 팬으로 재요청이 나가지 않게 한다. */
const DEFAULT_PRECISION = 3;
const DEFAULT_DEBOUNCE_MS = 700;

function round(value: number, precision: number): number {
  const factor = 10 ** precision;
  return Math.round(value * factor) / factor;
}

/**
 * 지도 중심 좌표를 반올림해 돌려준다. `moveend` 구독 방식은
 * `hooks/use-search-map-layers.ts`의 리스너 패턴과 같다.
 *
 * 반올림과 디바운스를 둘 다 두는 이유가 다르다 — 디바운스는 연속 팬 도중의 중간
 * 상태를 버리고, 반올림은 "멈춘 위치가 사실상 같을 때" 상태 자체가 안 바뀌게 해
 * 리렌더와 재요청을 막는다. 둘 중 하나만으로는 부족하다.
 */
export function useMapCenter(
  map: MaplibreMap,
  {
    precision = DEFAULT_PRECISION,
    debounceMs = DEFAULT_DEBOUNCE_MS,
  }: { precision?: number; debounceMs?: number } = {},
): MapCenter {
  const [center, setCenter] = useState<MapCenter>(() => {
    const { lng, lat } = map.getCenter();
    return { lng: round(lng, precision), lat: round(lat, precision) };
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;

    const onMoveEnd = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const { lng, lat } = map.getCenter();
        const next = { lng: round(lng, precision), lat: round(lat, precision) };
        setCenter((prev) =>
          prev.lng === next.lng && prev.lat === next.lat ? prev : next,
        );
      }, debounceMs);
    };

    map.on("moveend", onMoveEnd);
    return () => {
      clearTimeout(timer);
      map.off("moveend", onMoveEnd);
    };
  }, [map, precision, debounceMs]);

  return center;
}

/**
 * 현재 줌이 `min` 이상인지. **불리언만** 상태로 들고 있어 줌이 바뀌어도 임계값을
 * 넘나들 때만 리렌더된다 — 줌 값 자체를 상태로 두면 휠 한 번에 수십 번 렌더된다.
 *
 * `zoom` 이벤트를 쓴다(`zoomend`가 아니라). 애니메이션이 끝나기 전에 임계값을 지나면
 * 칩이 늦게 사라져 어색하다.
 */
export function useMapZoomAtLeast(map: MaplibreMap, min: number): boolean {
  const [atLeast, setAtLeast] = useState(() => map.getZoom() >= min);

  useEffect(() => {
    const update = () => {
      const next = map.getZoom() >= min;
      setAtLeast((prev) => (prev === next ? prev : next));
    };

    update();
    map.on("zoom", update);
    return () => {
      map.off("zoom", update);
    };
  }, [map, min]);

  return atLeast;
}
