/**
 * 에어코리아 측정소 좌표표.
 *
 * 시도별 실시간 측정(`getCtprvnRltmMesureDnsty`)은 그 시도의 모든 측정소 값을 주지만
 * **좌표가 없다.** 그래서 최근접 측정소를 고르려면 이 표가 따로 필요하다.
 *
 * 빌드타임 산출물로 만들지 않는다 — `numOfRows=1000` 한 번이면 673개 전부가 1.4초에
 * 오고(실측), 측정소는 거의 바뀌지 않아 24시간 캐시로 충분하다. 정적 JSON을 만들면
 * tools/data-builder에 스크립트와 갱신 부담만 늘어난다.
 */

import { unstable_cache } from "next/cache";

const STATION_LIST_URL =
  "https://apis.data.go.kr/B552584/MsrstnInfoInqireSvc/getMsrstnList";

const AIRKOREA_API_KEY = process.env.DATA_GO_KR_WEATHER_KEY ?? "";

/**
 * 673개를 한 번에 받는 호출이라 정상일 때도 1.4초 걸린다(실측). 그래서 측정값 조회(3초)보다
 * 넉넉히 잡되, 상위 API가 10초를 끌다 504를 내는 경우는 잘라 낸다.
 */
const REQUEST_TIMEOUT_MS = 6000;

export interface AirStation {
  name: string;
  lat: number;
  lng: number;
  /** "도시대기" | "도로변대기" | "교외대기" | "항만" | "국가배경농도(도서)" */
  network: string;
  /** 주소 원문. 첫 토큰이 시도명이라 여기서 sidoName을 유도한다. */
  addr: string;
}

interface RawStation {
  stationName?: string;
  /** WGS84 위도 (경도가 아니다 — 이름이 헷갈리게 붙어 있다) */
  dmX?: string;
  /** WGS84 경도 */
  dmY?: string;
  mangName?: string;
  addr?: string;
}

async function load(): Promise<AirStation[]> {
  const params = new URLSearchParams({
    serviceKey: AIRKOREA_API_KEY,
    returnType: "json",
    numOfRows: "1000",
    pageNo: "1",
  });
  const res = await fetch(`${STATION_LIST_URL}?${params}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as {
    response?: { body?: { items?: RawStation[] } };
  };

  const stations: AirStation[] = [];
  for (const item of body.response?.body?.items ?? []) {
    const lat = Number(item.dmX);
    const lng = Number(item.dmY);
    if (!item.stationName || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    stations.push({
      name: item.stationName,
      lat,
      lng,
      network: item.mangName ?? "",
      addr: item.addr ?? "",
    });
  }
  // 던져야 `unstable_cache`가 빈 목록을 캐시하지 않는다.
  if (stations.length === 0) throw new Error("측정소 목록이 비어 있습니다.");
  return stations;
}

/**
 * 측정소는 신설·폐지 때나 바뀌므로 하루를 잡는다. 캐시 근거는 `lib/kma/client.ts`
 * 상단 주석 참고.
 *
 * 예전에는 만료된 캐시를 실패 시 폴백으로 쓰는 로직을 손으로 들고 있었는데,
 * `unstable_cache`가 stale-while-revalidate라 재검증이 실패하면 알아서 옛 값을 준다.
 */
const cachedStations = unstable_cache(load, ["airkorea-stations"], {
  revalidate: 86400,
});

export async function getAirStations(): Promise<AirStation[]> {
  if (!AIRKOREA_API_KEY) return [];

  try {
    return await cachedStations();
  } catch (err) {
    console.error("[airkorea] 측정소 목록 조회 실패:", err);
    return [];
  }
}

/** 경도 1도는 위도 1도보다 짧다. 한국 위도대(약 36°)의 cos 보정값. */
const LNG_SCALE = Math.cos((36 * Math.PI) / 180);

export function distanceKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const dLat = a.lat - b.lat;
  const dLng = (a.lng - b.lng) * LNG_SCALE;
  return Math.hypot(dLat, dLng) * 111.195;
}

/**
 * 반경 안의 측정소를 가까운 순으로. 하나만 고르지 않고 목록으로 주는 이유는,
 * **최근접 측정소가 그 시각에 결측일 수 있기** 때문이다(실측: 광주 유촌동이 0.6km로
 * 가장 가깝지만 PM10/PM2.5/O3가 전부 "-"라 3.6km 농성동을 써야 했다).
 * 호출부가 값이 있는 첫 측정소까지 내려가며 고른다.
 *
 * **도로변대기 측정소는 배기가스 때문에 수치가 높게 잡히므로 도시대기를 우선한다** —
 * 기상청 날씨누리도 "중구측정소(도시대기)"처럼 도시대기 기준으로 표기한다. 전국 673개 중
 * 532개가 도시대기라 대부분 반경 안에 잡히고, 하나도 없을 때만 나머지로 넘어간다.
 */
export function rankNearbyStations(
  stations: AirStation[],
  center: { lat: number; lng: number },
  maxKm: number,
): { station: AirStation; distanceKm: number }[] {
  const withDistance = stations
    .map((station) => ({ station, distanceKm: distanceKm(station, center) }))
    .filter((entry) => entry.distanceKm <= maxKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  const urban = withDistance.filter((e) => e.station.network === "도시대기");
  return urban.length > 0 ? urban : withDistance;
}
