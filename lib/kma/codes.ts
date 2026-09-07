/**
 * 기상청 단기예보 코드값 해석표 (활용가이드 2607 기준).
 *
 * 주의할 점 두 가지:
 * 1. PTY(강수형태)는 오퍼레이션마다 값 범위가 다르다 — 실황/초단기예보는 0~7,
 *    단기예보는 0~4뿐이다. 아래 표는 0~7을 모두 담아 양쪽에 공용으로 쓴다.
 * 2. SKY(하늘상태)는 1/3/4만 존재한다. 2와 5는 없는 값이다.
 */

/** 결측값. 문서: "+900 이상, -900 이하는 Missing" (주로 해상 격자). */
export function parseKmaNumber(raw: string | undefined): number | null {
  if (raw == null || raw === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || Math.abs(n) >= 900) return null;
  return n;
}

export const SKY_LABEL: Record<number, string> = {
  1: "맑음",
  3: "구름많음",
  4: "흐림",
};

export const PTY_LABEL: Record<number, string> = {
  0: "없음",
  1: "비",
  2: "비/눈",
  3: "눈",
  4: "소나기",
  5: "빗방울",
  6: "빗방울눈날림",
  7: "눈날림",
};

/**
 * 아이콘 키는 곧 `public/weather-icons/<key>.svg` 파일명이다 — Meteocons의 이름을
 * 그대로 쓴다. 별도 매핑표를 두면 파일 추가마다 두 군데를 고쳐야 해서 어긋나기 쉽다.
 */
export type WeatherIconKey =
  | "clear-day"
  | "clear-night"
  | "partly-cloudy-day"
  | "partly-cloudy-night"
  | "overcast"
  | "cloudy"
  | "rain"
  | "drizzle"
  | "sleet"
  | "snow"
  | "overcast-rain"
  | "overcast-drizzle"
  | "overcast-sleet"
  | "overcast-snow"
  | "overcast-day-rain"
  | "overcast-night-rain"
  | "partly-cloudy-day-rain"
  | "partly-cloudy-night-rain"
  | "partly-cloudy-day-drizzle"
  | "partly-cloudy-night-drizzle"
  | "partly-cloudy-day-sleet"
  | "partly-cloudy-night-sleet"
  | "partly-cloudy-day-snow"
  | "partly-cloudy-night-snow";

/** PTY 8종을 아이콘이 구분하는 강수 4종으로 줄인다. 4(소나기)는 별도 취급이라 없다. */
type PrecipitationKind = "rain" | "drizzle" | "sleet" | "snow";

const PTY_KIND: Record<number, PrecipitationKind> = {
  1: "rain",
  2: "sleet",
  3: "snow",
  5: "drizzle",
  6: "sleet",
  7: "snow",
};

/**
 * 일출·일몰 시각(KST 분 단위). 한국천문연구원 API가 실패하면 null이 오고,
 * 그때는 19시~06시 고정 폴백을 쓴다.
 */
export interface DayNightWindow {
  sunriseMin: number;
  sunsetMin: number;
}

const FALLBACK_SUNRISE_MIN = 6 * 60;
const FALLBACK_SUNSET_MIN = 19 * 60;

function isNight(hour: number, sun: DayNightWindow | null): boolean {
  const minutes = hour * 60;
  const sunrise = sun?.sunriseMin ?? FALLBACK_SUNRISE_MIN;
  const sunset = sun?.sunsetMin ?? FALLBACK_SUNSET_MIN;
  return minutes < sunrise || minutes >= sunset;
}

/**
 * SKY(하늘상태) × PTY(강수형태) 조합으로 아이콘을 고른다.
 *
 * 강수형태만 보면 "흐리고 비"와 "구름 사이로 비"가 같은 그림이 돼 정보가 날아간다.
 * Meteocons가 두 축의 조합을 전부 갖고 있어 그대로 대응시킨다:
 *
 *   SKY 4 흐림    → overcast-*        (해/달 없음)
 *   SKY 3 구름많음 → partly-cloudy-*   (해/달 + 구름)
 *   SKY 1 맑음    → 강수 그림만        (맑은데 비 = 모순 데이터라 하늘을 그리지 않는다)
 *
 * 소나기(PTY 4)만 예외다 — 잠깐 지나가는 비라 흐릴 때도 해/달이 보이는 편이고,
 * 그 뉘앙스를 살려야 "비"와 구분된다. 그래서 SKY 4에서도 day/night 변형을 쓴다.
 */
export function toWeatherIcon(
  pty: number | null,
  sky: number | null,
  hour: number,
  sun: DayNightWindow | null = null,
): WeatherIconKey {
  const night = isNight(hour, sun);
  const dn = night ? "night" : "day";

  if (pty === 4) {
    return sky === 4 ? `overcast-${dn}-rain` : `partly-cloudy-${dn}-rain`;
  }

  const kind = pty != null && pty > 0 ? (PTY_KIND[pty] ?? "rain") : null;
  if (kind) {
    if (sky === 4) return `overcast-${kind}`;
    if (sky === 3) return `partly-cloudy-${dn}-${kind}`;
    return kind;
  }

  if (sky === 4) return "overcast";
  if (sky === 3) return night ? "partly-cloudy-night" : "partly-cloudy-day";
  if (sky === 1) return night ? "clear-night" : "clear-day";
  return "cloudy"; // SKY 결측 — 가장 무난한 쪽으로
}

/**
 * 아이콘 하나에 붙는 대체 텍스트. **alt/aria 전용**이다.
 *
 * 화면에 쓰는 날씨 설명은 `toWeatherLabel`을 써야 한다 — 조합 매핑에서는
 * "구름많고 비(PTY 1)"와 "구름많고 소나기(PTY 4)"가 같은 파일을 쓰기 때문에
 * 아이콘만으로는 둘을 되돌릴 수 없다.
 */
export const WEATHER_ICON_LABEL: Record<WeatherIconKey, string> = {
  "clear-day": "맑음",
  "clear-night": "맑음",
  "partly-cloudy-day": "구름많음",
  "partly-cloudy-night": "구름많음",
  overcast: "흐림",
  cloudy: "구름",
  rain: "비",
  drizzle: "빗방울",
  sleet: "비/눈",
  snow: "눈",
  "overcast-rain": "흐리고 비",
  "overcast-drizzle": "흐리고 빗방울",
  "overcast-sleet": "흐리고 비/눈",
  "overcast-snow": "흐리고 눈",
  "overcast-day-rain": "흐리고 소나기",
  "overcast-night-rain": "흐리고 소나기",
  "partly-cloudy-day-rain": "구름많고 비",
  "partly-cloudy-night-rain": "구름많고 비",
  "partly-cloudy-day-drizzle": "구름많고 빗방울",
  "partly-cloudy-night-drizzle": "구름많고 빗방울",
  "partly-cloudy-day-sleet": "구름많고 비/눈",
  "partly-cloudy-night-sleet": "구름많고 비/눈",
  "partly-cloudy-day-snow": "구름많고 눈",
  "partly-cloudy-night-snow": "구름많고 눈",
};

/**
 * 화면에 쓰는 날씨 설명. 강수가 있으면 강수형태가, 없으면 하늘상태가 곧 설명이다.
 * 기상청 날씨누리 표기와 같은 규칙이다.
 */
export function toWeatherLabel(pty: number | null, sky: number | null): string {
  if (pty != null && pty > 0) return PTY_LABEL[pty] ?? "";
  return sky != null ? (SKY_LABEL[sky] ?? "") : "";
}

const WIND_DIR_16 = [
  "북", "북북동", "북동", "동북동",
  "동", "동남동", "남동", "남남동",
  "남", "남남서", "남서", "서남서",
  "서", "서북서", "북서", "북북서",
] as const;

/** 풍향(deg) → 16방위. 문서의 변환식: floor((deg + 22.5*0.5) / 22.5) */
export function toWindDirection16(deg: number | null): string {
  if (deg == null) return "";
  return WIND_DIR_16[Math.floor((deg + 11.25) / 22.5) % 16];
}

/**
 * 강수량 표기 정규화.
 *
 * 같은 "1시간 강수량"인데 오퍼레이션마다 형식이 다르다:
 *   초단기실황 RN1  숫자 문자열 (mm). 강수 없음은 "0".
 *   예보 PCP/SNO    표시용 문자열 ("강수없음", "1mm 미만", "30.0~50.0mm", "적설없음").
 * 예보 쪽은 파싱하지 않고 그대로 쓰고, 실황 쪽만 단위를 붙인다. 어느 쪽이든 "없음"은
 * 빈 문자열로 통일해 호출부가 `if (rain1h)` 한 줄로 분기할 수 있게 한다.
 */
export function normalizePrecipitationText(
  raw: string | undefined,
  unit: "mm" | "cm" = "mm",
): string {
  const text = (raw ?? "").trim();
  if (!text || text === "강수없음" || text === "적설없음") return "";

  const numeric = Number(text);
  if (Number.isFinite(numeric)) return numeric === 0 ? "" : `${numeric}${unit}`;
  return text;
}
