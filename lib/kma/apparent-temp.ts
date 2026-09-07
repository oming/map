/**
 * 체감온도 산출.
 *
 * 기상청은 계절에 따라 다른 식을 쓴다 — 여름은 습구온도 기반 열지수, 겨울은 풍속냉각지수다.
 * 추가 API 호출 없이 이미 받고 있는 기온·습도·풍속만으로 계산한다.
 *
 * 실측 검증 (기상청 날씨누리 서울 종로구 교남동, 2026-09-04 20:00):
 *   기온 25.1℃ / 습도 47%  → 이 식 24.49 ≈ 기상청 표기 24.5  ✓
 * 같은 화면의 시간별 체감온도 8개 슬롯(23℃/45%, 22℃/65%, 20℃/80% …)도
 * 반올림 후 전부 일치했다. 계수를 건드리지 말 것.
 */

/** 여름식을 쓰는 달(5~9월). 그 외는 풍속냉각지수. */
const SUMMER_MONTHS = new Set([5, 6, 7, 8, 9]);

/**
 * 풍속냉각지수가 정의되는 하한(4.8km/h ≈ 1.33m/s). 이보다 약한 바람에서는 식이
 * 발산해 기온보다 높은 값이 나오므로 기온을 그대로 돌려준다.
 */
const MIN_WIND_KMH = 4.8;

/** 습구온도(Stull 근사식). 여름 체감온도의 입력이다. */
function wetBulb(tempC: number, humidity: number): number {
  return (
    tempC * Math.atan(0.151977 * Math.sqrt(humidity + 8.313659)) +
    Math.atan(tempC + humidity) -
    Math.atan(humidity - 1.676331) +
    0.00391838 * humidity ** 1.5 * Math.atan(0.023101 * humidity) -
    4.686035
  );
}

function summerApparent(tempC: number, humidity: number): number {
  const tw = wetBulb(tempC, humidity);
  return (
    -0.2442 +
    0.55399 * tw +
    0.45535 * tempC -
    0.0022 * tw ** 2 +
    0.00278 * tw * tempC +
    3.0
  );
}

function winterApparent(tempC: number, windMs: number): number {
  const kmh = windMs * 3.6;
  if (kmh < MIN_WIND_KMH) return tempC;
  return (
    13.12 +
    0.6215 * tempC -
    11.37 * kmh ** 0.16 +
    0.3965 * kmh ** 0.16 * tempC
  );
}

/**
 * @param month KST 기준 1~12. 계절 판정에만 쓴다.
 * @returns 입력이 모자라면 null — 호출부가 기온을 그대로 보여주면 된다.
 */
export function apparentTemperature({
  tempC,
  humidity,
  windMs,
  month,
}: {
  tempC: number | null;
  humidity: number | null;
  windMs: number | null;
  month: number;
}): number | null {
  if (tempC == null) return null;

  const raw = SUMMER_MONTHS.has(month)
    ? humidity == null
      ? null
      : summerApparent(tempC, humidity)
    : windMs == null
      ? null
      : winterApparent(tempC, windMs);

  // 소수 첫째 자리까지만 — 기상청도 "체감(24.5℃)"로 한 자리만 쓴다.
  return raw == null ? null : Math.round(raw * 10) / 10;
}
