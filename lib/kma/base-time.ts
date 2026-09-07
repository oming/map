/**
 * 기상청 API의 base_date / base_time 계산.
 *
 * 오퍼레이션마다 발표 주기와 "언제부터 조회 가능한지"가 전부 다르다:
 *
 *   getUltraSrtNcst(초단기실황)  매시 HH00 발표, 정시 +10분 이후 조회 가능
 *   getUltraSrtFcst(초단기예보)  매시 HH30 발표, 정시 +45분 이후 조회 가능
 *   getVilageFcst  (단기예보)    02/05/08/11/14/17/20/23시 발표, 각 +10분 이후
 *
 * ⚠️ 발표 시각은 전부 KST 기준인데 Vercel 런타임은 UTC다. `new Date().getHours()`를
 * 쓰면 배포 환경에서 9시간 어긋나므로, 여기서는 UTC+9로 옮긴 뒤 getUTC* 로 읽는다.
 */

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 발표 직후 경계에서 NO_DATA가 나지 않도록 공식 지연에 더 얹는 여유분(분). */
const SAFETY_MARGIN_MIN = 5;

export interface KmaBase {
  baseDate: string; // YYYYMMDD
  baseTime: string; // HHMM
}

/** now에서 delayMin만큼 뒤로 민 시각을 KST 필드로 읽기 위한 Date. */
function shiftedKst(delayMin: number, now: Date): Date {
  return new Date(now.getTime() + KST_OFFSET_MS - delayMin * 60_000);
}

function formatDate(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}${m}${day}`;
}

/** 초단기실황 — 매시 정시 발표, +10분. */
export function ultraSrtNcstBase(now: Date = new Date()): KmaBase {
  const d = shiftedKst(10 + SAFETY_MARGIN_MIN, now);
  return {
    baseDate: formatDate(d),
    baseTime: `${String(d.getUTCHours()).padStart(2, "0")}00`,
  };
}

/** 초단기예보 — 매시 HH30 발표, +45분. */
export function ultraSrtFcstBase(now: Date = new Date()): KmaBase {
  const d = shiftedKst(45 + SAFETY_MARGIN_MIN, now);
  // 밀어낸 시각이 아직 30분 전이면 그 시각의 HH30은 아직 발표 전 → 한 시간 되돌린다.
  if (d.getUTCMinutes() < 30) d.setUTCHours(d.getUTCHours() - 1);
  return {
    baseDate: formatDate(d),
    baseTime: `${String(d.getUTCHours()).padStart(2, "0")}30`,
  };
}

const VILAGE_SLOTS = [2, 5, 8, 11, 14, 17, 20, 23] as const;

/** 단기예보 — 하루 8회 발표, 각 +10분. */
export function vilageFcstBase(now: Date = new Date()): KmaBase {
  const d = shiftedKst(10 + SAFETY_MARGIN_MIN, now);
  const hour = d.getUTCHours();
  const slot = [...VILAGE_SLOTS].reverse().find((h) => h <= hour);

  if (slot === undefined) {
    // 00~02시대: 오늘 발표분이 아직 없으므로 전날 23시 발표를 쓴다.
    d.setUTCDate(d.getUTCDate() - 1);
    return { baseDate: formatDate(d), baseTime: "2300" };
  }
  return {
    baseDate: formatDate(d),
    baseTime: `${String(slot).padStart(2, "0")}00`,
  };
}

/**
 * 응답의 fcstDate(YYYYMMDD) + fcstTime(HHMM)은 KST 벽시계 값이다. 클라이언트가
 * 자기 타임존으로 렌더할 수 있도록 실제 시각(ISO)으로 바꿔 돌려준다.
 */
export function kstFieldsToIso(yyyymmdd: string, hhmm: string): string {
  const year = Number(yyyymmdd.slice(0, 4));
  const month = Number(yyyymmdd.slice(4, 6)) - 1;
  const day = Number(yyyymmdd.slice(6, 8));
  const hour = Number(hhmm.slice(0, 2));
  const minute = Number(hhmm.slice(2, 4));
  return new Date(
    Date.UTC(year, month, day, hour, minute) - KST_OFFSET_MS,
  ).toISOString();
}

/** KST 기준 오늘 날짜(YYYYMMDD) — 일별 예보에서 "오늘"을 가려낼 때 쓴다. */
export function kstToday(now: Date = new Date()): string {
  return formatDate(new Date(now.getTime() + KST_OFFSET_MS));
}

/** KST 기준 현재 시(0~23) — 아이콘의 주/야 판정용. */
export function kstHour(now: Date = new Date()): number {
  return new Date(now.getTime() + KST_OFFSET_MS).getUTCHours();
}

/**
 * "어제 같은 시각" 기온을 얻기 위한 단기예보 base와 대상 슬롯 키.
 *
 * ⚠️ 이건 **관측값이 아니라 어제 시점의 예보**다. 초단기실황은 "최근 1일 간의 자료만
 * 제공"이라 어제 동시각이 정확히 24시간 경계에 걸려 `rc=10`이 나고, 정식 관측인
 * ASOS 일자료(`getWthrDataList`)는 활용신청이 안 돼 있어 `등록되지 않은 서비스키`가 온다.
 * getVilageFcst는 과거 base_date를 받아 주므로 이 경로를 쓴다.
 *
 * **그저께 23시 발표**를 고정으로 쓴다 — 예보는 base 다음 시각부터 시작하므로 이 발표만이
 * 어제 00~23시를 빠짐없이 담는다(실측: TMP 24슬롯 전부 존재). 어제 02시 발표를 쓰면
 * 어제 00~02시가 비어 새벽에 비교가 사라진다.
 */
export function yesterdaySameHourBase(now: Date = new Date()): {
  base: KmaBase;
  /** groupByForecastTime의 키 형식(YYYYMMDDHHMM). */
  targetKey: string;
} {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  const hour = kst.getUTCHours();

  const yesterday = new Date(kst);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);

  const dayBefore = new Date(yesterday);
  dayBefore.setUTCDate(dayBefore.getUTCDate() - 1);

  return {
    base: { baseDate: formatDate(dayBefore), baseTime: "2300" },
    targetKey: `${formatDate(yesterday)}${String(hour).padStart(2, "0")}00`,
  };
}
