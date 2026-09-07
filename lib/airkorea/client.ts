import {
  getAirStations,
  rankNearbyStations,
  type AirStation,
} from "@/lib/airkorea/stations";

/**
 * 에어코리아 대기질 조회.
 *
 * ⚠️ 서비스 경로가 `ArpltnInqireSvc`가 아니라 **`ArpltnInforInqireSvc`**(`Infor`)다.
 * 틀리면 키가 멀쩡한데도 `12 해당 오픈API 서비스가 없거나 폐기됨`이 떠서 인증 문제로
 * 오진하기 쉽다.
 *
 * 기본 경로는 **시도별 1회 호출**이다. 캐시 키가 시도명뿐(17종)이라 적중률이 매우 높고,
 * 응답 하나에 그 시도 측정소가 전부 들어 있어 최근접 선택을 로컬에서 끝낼 수 있다.
 */

const BASE = "https://apis.data.go.kr/B552584/ArpltnInforInqireSvc";
const AIRKOREA_API_KEY = process.env.DATA_GO_KR_WEATHER_KEY ?? "";

/** 측정이 정시 단위라 1시간이면 충분하다. */
const CACHE_TTL_MS = 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 40;

/**
 * 상위 API가 간헐적으로 **10초를 끌다가 HTTP 504(`05 SERVICETIMEOUT_ERROR`)** 를 낸다
 * (정상일 땐 0.12초, 완전 랜덤). 재시도까지 겹치면 팝업이 30초씩 비어 있게 되므로
 * 짧게 끊고 포기한다 — 대기질은 없어도 나머지 화면이 성립하는 부가 정보다.
 */
const REQUEST_TIMEOUT_MS = 3000;

/**
 * 최근접 측정소가 이보다 멀면 그 지점의 대기질이라고 보기 어렵다.
 * 도서·산간에서 엉뚱한 도시 측정소를 붙이지 않기 위한 상한.
 */
const MAX_STATION_DISTANCE_KM = 30;

export interface AirQuality {
  pm10: number | null;
  pm10Grade: number | null;
  pm25: number | null;
  pm25Grade: number | null;
  o3: number | null;
  o3Grade: number | null;
  stationName: string;
  /** "도시대기" 등 — 기상청처럼 측정소명 옆에 붙여 보여준다. */
  network: string;
  distanceKm: number;
  /** "2026-09-04 20:00" (KST 벽시계) */
  measuredAt: string;
}

interface RawMeasurement {
  stationName?: string;
  dataTime?: string;
  pm10Value?: string;
  pm10Grade?: string;
  pm25Value?: string;
  pm25Grade?: string;
  o3Value?: string;
  o3Grade?: string;
}

/**
 * 측정소 주소 첫 토큰 → 에어코리아 `sidoName`.
 *
 * 주소 표기가 뒤섞여 있어("경기"/"경기도", "서울"/"서울특별시", "강원특별자치도" …)
 * 완전 일치로는 안 되고 접두 일치로 흡수한다. **긴 접두사를 먼저 둔다** —
 * "전남광주통합특별시"가 "전남"보다 먼저 걸려야 한다.
 *
 * ⚠️ 광주·전남이 **"전남광주통합특별시"로 통합**돼 있고, 이 지역은 `sidoName="전남광주"`로
 * 조회해야 64개가 다 온다(실측). 옛 "전남"/"광주"로도 각각 응답이 오긴 하지만 반쪽이다.
 */
const SIDO_PREFIXES: [prefix: string, sidoName: string][] = [
  ["전남광주", "전남광주"],
  ["서울", "서울"], ["부산", "부산"], ["대구", "대구"], ["인천", "인천"],
  ["광주", "전남광주"], ["대전", "대전"], ["울산", "울산"], ["세종", "세종"],
  ["경기", "경기"], ["강원", "강원"], ["충청북", "충북"], ["충북", "충북"],
  ["충청남", "충남"], ["충남", "충남"], ["전라북", "전북"], ["전북", "전북"],
  ["전라남", "전남광주"], ["전남", "전남광주"], ["경상북", "경북"], ["경북", "경북"],
  ["경상남", "경남"], ["경남", "경남"], ["제주", "제주"],
];

/** @param addr 측정소 주소 원문 또는 시도명 */
export function toSidoName(addr: string | undefined): string | null {
  const head = (addr ?? "").trim().split(/\s+/)[0];
  if (!head) return null;
  for (const [prefix, sido] of SIDO_PREFIXES) {
    if (head.startsWith(prefix)) return sido;
  }
  return null;
}

/** "23" → 23, "-"/""/null → null. 결측이 하이픈으로 온다. */
function num(raw: string | undefined): number | null {
  if (!raw || raw === "-") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

interface CacheEntry {
  rows: RawMeasurement[];
  expiresAt: number;
}
const cache = new Map<string, CacheEntry>();

/**
 * 실패가 세 가지 모양으로 온다. 셋 다 throw로 모아야 위쪽에서 "호출 실패"와
 * "정상 응답인데 데이터 없음"을 구분할 수 있다:
 *
 *   1. XML 본문            게이트웨이 단의 에러. JSON을 요청해도 XML로 온다.
 *   2. OpenAPI_ServiceResponse  HTTP 200 + JSON인데 본문이 에러다
 *                          (실측: `05 SERVICETIMEOUT_ERROR`가 0.2초 만에 이 모양으로 온다).
 *   3. response.header.resultCode ≠ 0
 *
 * ⚠️ 2번을 안 걸러 내면 `items`가 없어 빈 배열이 되고, 그 빈 배열이 **1시간 캐시에
 * 눌러앉아** 멀쩡한 지역의 대기질이 한 시간 동안 사라진다.
 */
async function callJson(path: string, params: URLSearchParams): Promise<unknown> {
  const res = await fetch(`${BASE}/${path}?${params}`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  if (text.trimStart().startsWith("<")) throw new Error("XML 오류 응답");

  const body = JSON.parse(text) as {
    OpenAPI_ServiceResponse?: {
      cmmMsgHeader?: { returnAuthMsg?: string; returnReasonCode?: string };
    };
    response?: { header?: { resultCode?: string; resultMsg?: string } };
  };

  const gateway = body.OpenAPI_ServiceResponse?.cmmMsgHeader;
  if (gateway) {
    throw new Error(
      `${gateway.returnReasonCode ?? "?"} ${gateway.returnAuthMsg ?? "알 수 없는 오류"}`,
    );
  }

  const header = body.response?.header;
  // resultCode가 "0"으로도 "00"으로도 온다(기상청과 같은 버릇).
  if (header && Number(header.resultCode) !== 0) {
    throw new Error(`${header.resultCode} ${header.resultMsg ?? ""}`.trim());
  }

  return body;
}

function rowsOf(body: unknown): RawMeasurement[] {
  const items = (body as { response?: { body?: { items?: RawMeasurement[] } } })
    ?.response?.body?.items;
  return Array.isArray(items) ? items : [];
}

/**
 * 실패하면 재시도하지 않고 null을 돌려준다.
 *
 * 예전엔 지수 백오프로 3회 재시도했는데, 위 타임아웃 주석의 504가 재시도마다 3초씩
 * 잡아먹어 오히려 체감이 나빠졌다. 이 API의 산발적 실패는 다음 조회(1시간 캐시)나
 * 팝업 재열기로 자연히 복구되는 성격이라 한 번만 시도한다.
 */
async function tryCall<T>(fn: () => Promise<T>, label: string): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    console.error(`[airkorea] ${label} 실패:`, err);
    return null;
  }
}

/** @returns 호출 자체가 실패하면 null. 응답이 정상인데 비어 있는 경우(광주·전남 실측)와 구분한다. */
async function fetchSidoRows(sidoName: string): Promise<RawMeasurement[] | null> {
  const hit = cache.get(sidoName);
  if (hit && hit.expiresAt > Date.now()) return hit.rows;

  const rows = await tryCall(async () => {
    const params = new URLSearchParams({
      serviceKey: AIRKOREA_API_KEY,
      returnType: "json",
      numOfRows: "300",
      pageNo: "1",
      sidoName,
      ver: "1.3",
    });
    return rowsOf(await callJson("getCtprvnRltmMesureDnsty", params));
  }, `시도별 조회(${sidoName})`);

  if (!rows) return null;
  cache.set(sidoName, { rows, expiresAt: Date.now() + CACHE_TTL_MS });
  while (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return rows;
}

/** 시도별 응답이 **정상인데 그 측정소가 없을 때** 쓰는 단건 폴백. */
async function fetchStationRow(name: string): Promise<RawMeasurement | null> {
  const rows = await tryCall(async () => {
    const params = new URLSearchParams({
      serviceKey: AIRKOREA_API_KEY,
      returnType: "json",
      numOfRows: "1",
      pageNo: "1",
      stationName: name,
      dataTerm: "DAILY",
      ver: "1.3",
    });
    return rowsOf(await callJson("getMsrstnAcctoRltmMesureDnsty", params));
  }, `측정소 조회(${name})`);
  return rows?.[0] ?? null;
}

function toAirQuality(
  row: RawMeasurement,
  station: AirStation,
  distance: number,
): AirQuality | null {
  const pm10 = num(row.pm10Value);
  const pm25 = num(row.pm25Value);
  const o3 = num(row.o3Value);
  // 셋 다 결측이면 보여줄 게 없다.
  if (pm10 == null && pm25 == null && o3 == null) return null;

  return {
    pm10,
    pm10Grade: num(row.pm10Grade),
    pm25,
    pm25Grade: num(row.pm25Grade),
    o3,
    o3Grade: num(row.o3Grade),
    stationName: station.name,
    network: station.network,
    distanceKm: Math.round(distance * 10) / 10,
    measuredAt: row.dataTime ?? "",
  };
}

export async function fetchAirQuality(
  lng: number,
  lat: number,
): Promise<AirQuality | null> {
  if (!AIRKOREA_API_KEY) return null;

  const stations = await getAirStations();
  const nearby = rankNearbyStations(stations, { lat, lng }, MAX_STATION_DISTANCE_KM);
  const nearest = nearby[0];
  if (!nearest) return null;

  // 시도를 역지오코딩 결과가 아니라 최근접 측정소 주소에서 유도한다 — 그래야
  // 대기질 조회가 V-World 응답을 기다리지 않고 병렬로 나갈 수 있다.
  const sidoName = toSidoName(nearest.station.addr);
  if (!sidoName) return null;

  const rows = await fetchSidoRows(sidoName);
  // 시도 조회가 실패(주로 타임아웃)했으면 단건도 같은 서버로 나가므로 대개 같이 죽는다
  // (실측: 둘 다 3초씩 물려 6초를 끌고 결국 null). 여기서 바로 포기해 대기시간을 반으로 줄인다.
  if (!rows) return null;

  const byName = new Map(rows.map((row) => [row.stationName, row]));

  // 가까운 순으로 훑되 **값이 있는 첫 측정소**를 쓴다 — 최근접 측정소가 그 시각에 결측인
  // 일이 흔하다(실측: 광주 유촌동 0.6km가 전부 "-"라 3.6km 농성동으로 내려가야 했다).
  for (const { station, distanceKm } of nearby) {
    const row = byName.get(station.name);
    if (!row) continue;
    const air = toAirQuality(row, station, distanceKm);
    if (air) return air;
  }

  // 시도 목록에 최근접 측정소가 하나도 없는 경우 — 도 경계 근처에서 옆 시도 측정소가
  // 더 가까울 때 — 단건으로 다시 물어본다.
  const fallback = await fetchStationRow(nearest.station.name);
  return fallback
    ? toAirQuality(fallback, nearest.station, nearest.distanceKm)
    : null;
}

export const AIR_GRADE_LABEL: Record<number, string> = {
  1: "좋음",
  2: "보통",
  3: "나쁨",
  4: "매우나쁨",
};
