import { NextRequest, NextResponse } from "next/server";

import { reverseGeocode } from "@/lib/vworld/reverse-geocode";
import { toKmaGrid } from "@/lib/kma/grid";
import {
  kstFieldsToIso,
  kstHour,
  kstToday,
  ultraSrtFcstBase,
  ultraSrtNcstBase,
  vilageFcstBase,
  yesterdaySameHourBase,
} from "@/lib/kma/base-time";
import { fetchKma, KmaError, type KmaItem } from "@/lib/kma/client";
import { apparentTemperature } from "@/lib/kma/apparent-temp";
import { fetchSunTimes, type SunTimes } from "@/lib/kasi/sun-times";
import {
  normalizePrecipitationText,
  parseKmaNumber,
  toWeatherIcon,
  toWeatherLabel,
  toWindDirection16,
  type DayNightWindow,
  type WeatherIconKey,
} from "@/lib/kma/codes";

export interface WeatherLocation {
  /** "경기도 수원시 장안구" */
  label: string;
  parts: string[];
}

export interface WeatherCurrent {
  tempC: number;
  /** 체감온도. 습도(여름)나 풍속(겨울)이 결측이면 null. */
  apparentC: number | null;
  icon: WeatherIconKey;
  /** "흐림", "소나기" 등 화면에 쓰는 설명. 아이콘 키로는 되돌릴 수 없어 따로 담는다. */
  condition: string;
  /**
   * 어제 같은 시각 대비 기온 차(정수, 표시 온도 기준). 어제 값이 없으면 null.
   * 어제 값은 관측이 아니라 그저께 23시 발표 예보다 — lib/kma/base-time.ts 참고.
   */
  yesterdayDiff: number | null;
  sky: number | null;
  pty: number;
  humidity: number | null;
  windSpeed: number | null;
  windDeg: number | null;
  windDirection: string;
  /** "1mm 미만" 같은 표시용 문자열. 강수 없으면 빈 문자열. */
  rain1h: string;
  /** 관측 시각(ISO) */
  observedAt: string;
}

export interface WeatherHourly {
  at: string;
  tempC: number;
  apparentC: number | null;
  icon: WeatherIconKey;
  pop: number | null;
  humidity: number | null;
  windSpeed: number | null;
  /** 풍향(0~360°, 바람이 불어오는 방향). 화살표 회전에 쓴다. */
  windDeg: number | null;
  windDirection: string;
  /** "1mm 미만" 등 표시용. 강수 없으면 빈 문자열. */
  precipitation: string;
}

/** 오전(06~12시)·오후(12~18시) 각각의 대표 날씨. 예보가 없는 구간은 null. */
export interface WeatherHalfDay {
  icon: WeatherIconKey;
  pop: number | null;
}

export interface WeatherDaily {
  /** YYYYMMDD (KST) */
  date: string;
  tempMin: number | null;
  tempMax: number | null;
  am: WeatherHalfDay | null;
  pm: WeatherHalfDay | null;
}

export interface WeatherResponseError {
  code: string;
  text: string;
}

export interface WeatherResponse {
  /** 바다·국외처럼 주소가 없는 지점은 null. */
  location: WeatherLocation | null;
  grid: { nx: number; ny: number };
  /** 기상청 호출 실패나 해상 결측이면 null. */
  current: WeatherCurrent | null;
  /**
   * 한국천문연구원 일출·일몰. 조회 실패면 null.
   *
   * 대기질은 여기 없다 — 에어코리아가 간헐적으로 10초를 끄는 탓에 `/api/air-quality`로
   * 떼어내 상세 팝업을 열 때만 부른다.
   */
  sun: { sunrise: string; sunset: string } | null;
  hourly: WeatherHourly[];
  daily: WeatherDaily[];
  error?: WeatherResponseError;
}

const HOURLY_COUNT = 24;
const DAILY_COUNT = 4;

/** 실황 응답(카테고리 8개)을 category → obsrValue 맵으로 눕힌다. */
function toObservationMap(items: KmaItem[]): Record<string, string> {
  const map: Record<string, string> = {};
  for (const item of items) map[item.category] = item.obsrValue ?? "";
  return map;
}

/** 예보 응답을 "YYYYMMDDHHMM" → {category: fcstValue} 로 묶는다. */
function groupByForecastTime(
  items: KmaItem[],
): Map<string, Record<string, string>> {
  const slots = new Map<string, Record<string, string>>();
  for (const item of items) {
    if (!item.fcstDate || !item.fcstTime) continue;
    const key = `${item.fcstDate}${item.fcstTime}`;
    const slot = slots.get(key) ?? {};
    slot[item.category] = item.fcstValue ?? "";
    slots.set(key, slot);
  }
  return slots;
}

function buildHourly(
  ultra: Map<string, Record<string, string>>,
  vilage: Map<string, Record<string, string>>,
  fromKey: string,
  sun: DayNightWindow | null,
  month: number,
): WeatherHourly[] {
  // 단기예보를 깔고 그 위에 초단기예보를 덮는다 — 겹치는 앞 6시간은 초단기예보가
  // 더 최신이고 정확하다. 기온 키가 서로 다르므로(T1H vs TMP) 덮어써도 둘 다 남는다.
  const merged = new Map(vilage);
  for (const [key, values] of ultra) {
    merged.set(key, { ...merged.get(key), ...values });
  }

  return [...merged.entries()]
    .filter(([key]) => key >= fromKey)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, HOURLY_COUNT)
    .map(([key, values]) => {
      const tempC = parseKmaNumber(values.T1H) ?? parseKmaNumber(values.TMP);
      const hour = Number(key.slice(8, 10));
      const humidity = parseKmaNumber(values.REH);
      const windSpeed = parseKmaNumber(values.WSD);
      const windDeg = parseKmaNumber(values.VEC);
      return {
        at: kstFieldsToIso(key.slice(0, 8), key.slice(8, 12)),
        tempC,
        apparentC:
          tempC == null
            ? null
            : apparentTemperature({ tempC, humidity, windMs: windSpeed, month }),
        icon: toWeatherIcon(
          parseKmaNumber(values.PTY),
          parseKmaNumber(values.SKY),
          hour,
          sun,
        ),
        pop: parseKmaNumber(values.POP),
        humidity,
        windSpeed,
        windDeg,
        windDirection: toWindDirection16(windDeg),
        // 초단기예보는 RN1, 단기예보는 PCP로 같은 값을 준다.
        precipitation: normalizePrecipitationText(values.RN1 ?? values.PCP),
      };
    })
    .filter((slot): slot is WeatherHourly => slot.tempC != null);
}

/** 시간 구간 [fromHour, toHour) 의 대표 날씨. 슬롯이 하나도 없으면 null. */
function summarizeHalfDay(
  vilage: Map<string, Record<string, string>>,
  date: string,
  fromHour: number,
  toHour: number,
  sun: DayNightWindow | null,
): WeatherHalfDay | null {
  const slots: Record<string, string>[] = [];
  const pops: number[] = [];
  for (let hour = fromHour; hour < toHour; hour++) {
    const slot = vilage.get(`${date}${String(hour).padStart(2, "0")}00`);
    if (!slot) continue;
    slots.push(slot);
    const pop = parseKmaNumber(slot.POP);
    if (pop != null) pops.push(pop);
  }
  if (slots.length === 0) return null;

  // 구간 한가운데 슬롯을 대표로 삼는다 — 강수가 있으면 그쪽을 우선한다.
  const rainy = slots.find((slot) => (parseKmaNumber(slot.PTY) ?? 0) > 0);
  const representative = rainy ?? slots[Math.floor(slots.length / 2)];

  return {
    icon: toWeatherIcon(
      parseKmaNumber(representative.PTY),
      parseKmaNumber(representative.SKY),
      // 오전은 09시, 오후는 15시 기준으로 낮/밤을 판정한다(둘 다 항상 낮).
      fromHour < 12 ? 9 : 15,
      sun,
    ),
    pop: pops.length ? Math.max(...pops) : null,
  };
}

function buildDaily(
  vilage: Map<string, Record<string, string>>,
  fromDate: string,
  currentTempC: number | null,
  sun: DayNightWindow | null,
): WeatherDaily[] {
  const byDate = new Map<string, Record<string, string>[]>();
  for (const [key, values] of vilage) {
    const date = key.slice(0, 8);
    if (date < fromDate) continue;
    byDate.set(date, [...(byDate.get(date) ?? []), values]);
  }

  return [...byDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(0, DAILY_COUNT)
    .map(([date, slots]) => {
      // 오늘치 폴백에는 지금 관측값도 넣는다. 단기예보 응답은 발표 시각 **이후**만
      // 담고 있어서(예: 17시 발표 → 18시부터), 남은 시간대만으로 min/max를 내면
      // 낮 최고기온이 빠져 "현재 21°인데 오늘 최고 20°" 같은 모순이 화면에 뜬다.
      // 지나간 시간대의 진짜 최고기온은 이 응답에 없으므로 완전한 보정은 아니다.
      const temps = slots
        .map((slot) => parseKmaNumber(slot.TMP))
        .filter((t): t is number => t != null);
      if (date === fromDate && currentTempC != null) temps.push(currentTempC);

      // TMN/TMX는 발표 시각에 따라 당일치가 아예 빠진다(실측: base 1700 응답에
      // 당일 TMN/TMX 없음). 없으면 그날 시간별 기온의 min/max로 대신한다.
      const tmn = slots.map((s) => parseKmaNumber(s.TMN)).find((v) => v != null);
      const tmx = slots.map((s) => parseKmaNumber(s.TMX)).find((v) => v != null);

      return {
        date,
        tempMin: tmn ?? (temps.length ? Math.min(...temps) : null),
        tempMax: tmx ?? (temps.length ? Math.max(...temps) : null),
        am: summarizeHalfDay(vilage, date, 6, 12, sun),
        pm: summarizeHalfDay(vilage, date, 12, 18, sun),
      };
    });
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const lat = Number(searchParams.get("lat"));
  const lng = Number(searchParams.get("lng"));

  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", text: "lat/lng이 필요합니다." } },
      { status: 400 },
    );
  }

  const grid = toKmaGrid(lng, lat);
  const ncstBase = ultraSrtNcstBase();
  const yesterday = yesterdaySameHourBase();

  // 다섯 소스가 서로 독립적으로 실패할 수 있어야 한다 — V-World가 죽어도 날씨는 나오고,
  // 기상청이 죽어도 지역명은 나온다. 그래서 allSettled를 쓴다.
  // 어제 예보는 base stamp가 곧 버전이라 lib/kma/client.ts 메모리 캐시가 그대로 먹고,
  // 병렬이라 벽시계 시간도 늘지 않는다.
  const [location, ncst, ultra, vilage, sunTimes, yesterdayFcst] =
    await Promise.allSettled([
      reverseGeocode(lng, lat),
      fetchKma("getUltraSrtNcst", grid, ncstBase),
      fetchKma("getUltraSrtFcst", grid, ultraSrtFcstBase()),
      fetchKma("getVilageFcst", grid, vilageFcstBase()),
      fetchSunTimes(lng, lat, kstToday()),
      fetchKma("getVilageFcst", grid, yesterday.base),
    ]);

  const kmaFailure = [ncst, ultra, vilage].find(
    (result) => result.status === "rejected",
  );
  if (kmaFailure?.status === "rejected") {
    const reason = kmaFailure.reason;
    // 22(일일 호출 제한 초과)는 운영 중 실제로 만날 수 있는 상태라 서버 로그로 남긴다.
    console.error("[weather] 기상청 호출 실패:", reason);
  }

  const observation =
    ncst.status === "fulfilled" ? toObservationMap(ncst.value) : {};
  const ultraSlots =
    ultra.status === "fulfilled"
      ? groupByForecastTime(ultra.value)
      : new Map<string, Record<string, string>>();
  const vilageSlots =
    vilage.status === "fulfilled"
      ? groupByForecastTime(vilage.value)
      : new Map<string, Record<string, string>>();

  const today = kstToday();
  const hour = kstHour();
  const month = Number(today.slice(4, 6));
  const fromKey = `${today}${String(hour).padStart(2, "0")}00`;

  const sun: SunTimes | null =
    sunTimes.status === "fulfilled" ? sunTimes.value : null;
  const dayNight: DayNightWindow | null = sun
    ? { sunriseMin: sun.sunriseMin, sunsetMin: sun.sunsetMin }
    : null;

  const tempC = parseKmaNumber(observation.T1H);
  const pty = parseKmaNumber(observation.PTY) ?? 0;
  // 실황에는 SKY(하늘상태)가 없다 — 아이콘을 그리려면 초단기예보의 첫 슬롯에서 가져와야 한다.
  const sky = parseKmaNumber(
    [...ultraSlots.entries()].sort(([a], [b]) => a.localeCompare(b))[0]?.[1]
      ?.SKY,
  );

  const humidity = parseKmaNumber(observation.REH);
  const windSpeed = parseKmaNumber(observation.WSD);

  const yesterdayTempC =
    yesterdayFcst.status === "fulfilled"
      ? parseKmaNumber(
          groupByForecastTime(yesterdayFcst.value).get(yesterday.targetKey)?.TMP,
        )
      : null;

  const current: WeatherCurrent | null =
    tempC == null
      ? null // 해상 격자 등 결측
      : {
          tempC,
          apparentC: apparentTemperature({ tempC, humidity, windMs: windSpeed, month }),
          icon: toWeatherIcon(pty, sky, hour, dayNight),
          condition: toWeatherLabel(pty, sky),
          // 화면에 뜨는 건 반올림한 정수라 비교도 정수끼리 해야 "23°인데 어제보다 1.4° 높음"
          // 같은 어긋남이 안 생긴다.
          yesterdayDiff:
            yesterdayTempC == null
              ? null
              : Math.round(tempC) - Math.round(yesterdayTempC),
          sky,
          pty,
          humidity,
          windSpeed,
          windDeg: parseKmaNumber(observation.VEC),
          windDirection: toWindDirection16(parseKmaNumber(observation.VEC)),
          rain1h: normalizePrecipitationText(observation.RN1),
          observedAt: kstFieldsToIso(ncstBase.baseDate, ncstBase.baseTime),
        };

  const error =
    kmaFailure?.status === "rejected" && !current
      ? {
          code:
            kmaFailure.reason instanceof KmaError
              ? kmaFailure.reason.code
              : "UNKNOWN",
          text:
            kmaFailure.reason instanceof Error
              ? kmaFailure.reason.message
              : "날씨 정보를 가져오지 못했습니다.",
        }
      : undefined;

  return NextResponse.json({
    location: location.status === "fulfilled" ? location.value : null,
    grid,
    current,
    sun: sun ? { sunrise: sun.sunrise, sunset: sun.sunset } : null,
    hourly: buildHourly(ultraSlots, vilageSlots, fromKey, dayNight, month),
    daily: buildDaily(vilageSlots, today, current?.tempC ?? null, dayNight),
    ...(error ? { error } : {}),
  } satisfies WeatherResponse);
}
