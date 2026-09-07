"use client";

import useSWR from "swr";
import type { AirQualityResponse } from "@/app/api/air-quality/route";
import type { MapCenter } from "@/hooks/use-map-center";

const fetcher = (url: string): Promise<AirQualityResponse> =>
  fetch(url).then((res) => {
    if (!res.ok) throw new Error("대기질 요청에 실패했습니다.");
    return res.json();
  });

/**
 * 지도 중심 좌표의 대기질.
 *
 * `/api/weather`와 분리돼 있고 `enabled`가 true일 때만 요청이 나간다 —
 * 상세 팝업이 열릴 때만 부르기 위해서다(사유는 app/api/air-quality/route.ts).
 */
export function useAirQuality(center: MapCenter | null, enabled: boolean) {
  const key =
    enabled && center
      ? `/api/air-quality?${new URLSearchParams({
          lat: String(center.lat),
          lng: String(center.lng),
        })}`
      : null;

  const { data, error, isLoading, isValidating, mutate } = useSWR<AirQualityResponse>(
    key,
    fetcher,
    {
      keepPreviousData: true,
      revalidateOnFocus: false,
      // 측정이 정시 단위라 같은 좌표를 1시간 안에 다시 물어볼 이유가 없다.
      // 새로고침 버튼의 mutate()는 이 값과 무관하게 항상 다시 나간다.
      dedupingInterval: 60 * 60 * 1000,
    },
  );

  return {
    air: data?.air ?? null,
    isLoading,
    error,
    refresh: () => {
      void mutate();
    },
    isRefreshing: isValidating,
  };
}
