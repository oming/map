"use client";

import useSWR from "swr";
import type { WeatherResponse } from "@/app/api/weather/route";

const fetcher = (url: string): Promise<WeatherResponse> =>
  fetch(url).then((res) => {
    if (!res.ok) throw new Error("날씨 요청에 실패했습니다.");
    return res.json();
  });

export interface UseWeatherResult {
  data: WeatherResponse | undefined;
  isLoading: boolean;
  /** 라우트가 내려준 에러와 SWR 네트워크 에러를 하나로 합친 값. */
  error: Error | undefined;
  /** 상세 팝업의 새로고침 버튼이 부른다. */
  refresh: () => void;
  /** 재검증이 진행 중인지 — 새로고침 버튼의 스피너·disabled에 쓴다. */
  isRefreshing: boolean;
}

/**
 * 지도 중심 좌표의 지역명 + 날씨. `hooks/use-geo-search.ts`와 같은 SWR 관례를 따른다.
 *
 * `keepPreviousData`가 중요하다 — 이 값이 없으면 지도를 옮길 때마다 칩이 빈 상태로
 * 깜빡인다. 일일 호출 제한(코드 22)에 걸렸을 때도 직전 값이 그대로 남는다.
 */
export function useWeather(
  center: { lng: number; lat: number } | null,
): UseWeatherResult {
  const key = center
    ? `/api/weather?${new URLSearchParams({
        lat: String(center.lat),
        lng: String(center.lng),
      })}`
    : null;

  const {
    data,
    error: swrError,
    isLoading,
    isValidating,
    mutate,
  } = useSWR<WeatherResponse>(key, fetcher, {
    keepPreviousData: true,
    revalidateOnFocus: false,
    // 같은 좌표를 10분 안에 다시 요청하지 않는다(초단기실황 갱신 주기와 맞춘다).
    dedupingInterval: 10 * 60 * 1000,
  });

  const responseError = data?.error;

  return {
    data,
    isLoading,
    error: responseError ? new Error(responseError.text) : swrError,
    refresh: () => {
      void mutate();
    },
    isRefreshing: isValidating,
  };
}
