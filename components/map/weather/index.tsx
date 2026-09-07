"use client";

import { useState } from "react";
import type { Map as MaplibreMap } from "maplibre-gl";

import { useMapCenter, useMapZoomAtLeast } from "@/hooks/use-map-center";
import { useWeather } from "@/hooks/use-weather";
import { useIsMobile } from "@/hooks/use-mobile";
import { Drawer, DrawerContent, DrawerTrigger } from "@/components/ui/drawer";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { WeatherIcon } from "./weather-icon";
import { WeatherDetail } from "./weather-detail";

/**
 * 이 줌보다 낮으면 칩을 아예 띄우지 않는다.
 *
 * 역지오코딩이 읍·면·동까지 내려오는데, 전국이 한 화면에 들어오는 줌에서는 화면 중심의
 * 동 이름이 지금 보고 있는 지역을 대표하지 못한다. z11이면 시·군 하나가 화면을 채우는
 * 정도라 "경기도 수원시 장안구"가 실제로 보고 있는 곳과 맞는다.
 */
const MIN_ZOOM = 11;

/**
 * 지도 중심 좌표의 행정구역명 + 실시간 날씨 칩.
 *
 * ReactControl(top-right)로 마운트된다 — VWorldMap의 React 트리 밖이라 MapContext를
 * 못 쓰고 map을 prop으로 받는다(components/map/react-control.tsx). BasemapSwitcher와
 * 같은 제약이다. 이 칩은 top-right 컨트롤 스택의 **맨 위**에 놓이도록 다른 컨트롤보다
 * 먼저 등록한다.
 */
export function WeatherControl({ map }: { map: MaplibreMap }) {
  const center = useMapCenter(map);
  const zoomedIn = useMapZoomAtLeast(map, MIN_ZOOM);
  // 줌 아웃 상태에서는 키가 null이 돼 요청 자체가 나가지 않는다.
  const { data, isLoading, refresh, isRefreshing } = useWeather(
    zoomedIn ? center : null,
  );
  const isMobile = useIsMobile();
  const [open, setOpen] = useState(false);

  if (!zoomedIn) return null;

  if (isLoading && !data) {
    return (
      <div className="flex items-center gap-1.5 rounded-lg bg-background px-2 py-1.5 shadow-lg ring-1 ring-foreground/10">
        <Skeleton className="size-4.5 rounded-full" />
        <Skeleton className="h-4 w-7" />
        {!isMobile && <Skeleton className="h-4 w-28" />}
      </div>
    );
  }

  // 지역명도 날씨도 없으면(바다·국외, 또는 기상청 장애) 칩 자체를 띄우지 않는다.
  // keepPreviousData 덕분에 이동 중에 잠깐 비는 일은 없다.
  if (!data || (!data.location && !data.current)) return null;

  const { location, current } = data;

  const trigger = (
    <button
      type="button"
      aria-label={`${location?.label ?? "현재 지점"} 날씨 상세 보기`}
      // 위성 베이스맵 위에서도 카드가 배경과 떨어져 보이도록 불투명 배경 + 얇은 테두리.
      className="flex max-w-[60vw] items-center gap-1.5 rounded-lg bg-background px-2 py-1.5 text-foreground shadow-lg ring-1 ring-foreground/10 transition-colors hover:bg-accent md:max-w-none"
    >
      {current && (
        <>
          <WeatherIcon icon={current.icon} className="size-4.5" />
          <span className="text-sm font-medium tabular-nums">
            {Math.round(current.tempC)}°
          </span>
        </>
      )}
      {/* 모바일은 아이콘+온도만 — 우측 상단 컨트롤 스택과 좌측 상단 검색창 사이가 좁다. */}
      {!isMobile && location && (
        <>
          <span className="h-3 w-px shrink-0 bg-border" />
          <span className="truncate text-sm font-semibold">
            {location.label}
          </span>
        </>
      )}
    </button>
  );

  // container를 넘겨야 MapLibre 전체화면 모드에서도 보인다
  // (components/map/data/detail-sheet.tsx가 같은 이유로 그렇게 한다).
  const container = map.getContainer();
  const detail = (
    <WeatherDetail
      data={data}
      center={center}
      open={open}
      onRefresh={refresh}
      isRefreshing={isRefreshing}
    />
  );

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={setOpen} showSwipeHandle>
        <DrawerTrigger render={trigger} />
        <DrawerContent container={container} className="p-4">
          {detail}
        </DrawerContent>
      </Drawer>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} />
      <PopoverContent align="end" container={container} className="w-88 p-3">
        {detail}
      </PopoverContent>
    </Popover>
  );
}
