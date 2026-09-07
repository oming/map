/**
 * 한국천문연구원 출몰시각정보 — 일출·일몰.
 *
 * `getLCRiseSetInfo`는 지역명이 아니라 **경위도를 직접** 받으므로 지역 매핑표가 필요 없다
 * (`getAreaRiseSetInfo`는 "서울" 같은 지역명을 요구한다 — 이쪽을 쓰지 말 것).
 *
 * ⚠️ 이 서비스는 `dataType=JSON`을 받아주지 않고 **항상 XML로 응답한다.** 필드가 평면적이라
 * 정규식 추출로 충분해서 XML 파서를 새로 들이지 않는다.
 *
 * 실측(2026-09-04, 수원 127.0106/37.3016): sunrise=0605, sunset=1857 —
 * 기상청 날씨누리 "일출 06:05 / 일몰 18:57"과 일치.
 */

const KASI_URL =
  "https://apis.data.go.kr/B090041/openapi/service/RiseSetInfoService/getLCRiseSetInfo";

const KASI_API_KEY = process.env.DATA_GO_KR_WEATHER_KEY ?? "";

export interface SunTimes {
  /** KST 분 단위(0~1439). 아이콘 주/야 판정과 화면 표시에 함께 쓴다. */
  sunriseMin: number;
  sunsetMin: number;
  /** "06:05" 형태 표시용 */
  sunrise: string;
  sunset: string;
}

const cache = new Map<string, SunTimes | null>();
const CACHE_MAX_ENTRIES = 200;

function extract(xml: string, tag: string): string | null {
  return new RegExp(`<${tag}>([^<]*)</${tag}>`).exec(xml)?.[1]?.trim() ?? null;
}

/** "0605" → { min: 365, text: "06:05" }. 값이 비거나("-") 형식이 다르면 null. */
function parseHhmm(raw: string | null): { min: number; text: string } | null {
  if (!raw || !/^\d{4}$/.test(raw)) return null;
  const hour = Number(raw.slice(0, 2));
  const minute = Number(raw.slice(2, 4));
  if (hour > 23 || minute > 59) return null;
  return { min: hour * 60 + minute, text: `${raw.slice(0, 2)}:${raw.slice(2, 4)}` };
}

/**
 * @param yyyymmdd KST 기준 날짜
 * @returns 실패하면 null — 호출부는 시각 기반 폴백으로 낮/밤을 판정하면 된다.
 */
export async function fetchSunTimes(
  lng: number,
  lat: number,
  yyyymmdd: string,
): Promise<SunTimes | null> {
  if (!KASI_API_KEY) return null;

  // 일출몰은 하루 한 번만 바뀌고 좌표가 조금 달라도 같으므로 캐시 적중률이 매우 높다.
  const key = `${yyyymmdd}:${lng.toFixed(2)}:${lat.toFixed(2)}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;

  let xml: string;
  try {
    const params = new URLSearchParams({
      serviceKey: KASI_API_KEY,
      locdate: yyyymmdd,
      longitude: String(lng),
      latitude: String(lat),
      dnYn: "Y",
    });
    const res = await fetch(`${KASI_URL}?${params}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    xml = await res.text();
  } catch (err) {
    console.error("[sun-times] 요청 실패:", err);
    return null;
  }

  const resultCode = extract(xml, "resultCode");
  if (resultCode != null && Number(resultCode) !== 0) {
    console.error("[sun-times] resultCode", resultCode, extract(xml, "resultMsg"));
    return null;
  }

  const sunrise = parseHhmm(extract(xml, "sunrise"));
  const sunset = parseHhmm(extract(xml, "sunset"));
  // 백야/극야가 아니어도 관측 불가로 빈 값이 오는 경우가 있어 둘 다 있을 때만 인정한다.
  const value: SunTimes | null =
    sunrise && sunset
      ? {
          sunriseMin: sunrise.min,
          sunsetMin: sunset.min,
          sunrise: sunrise.text,
          sunset: sunset.text,
        }
      : null;

  cache.set(key, value);
  while (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
  return value;
}
