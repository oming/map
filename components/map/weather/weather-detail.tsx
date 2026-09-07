"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  Droplets,
  RotateCw,
  Sunrise,
  Sunset,
  Umbrella,
  Wind,
} from "lucide-react";

import type { WeatherHourly, WeatherResponse } from "@/app/api/weather/route";
import type { MapCenter } from "@/hooks/use-map-center";
import { useAirQuality } from "@/hooks/use-air-quality";
import { AIR_GRADE_LABEL } from "@/lib/airkorea/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { WeatherIcon } from "./weather-icon";

const KST = "Asia/Seoul";
// ko-KR + hour12:false 는 "19시"처럼 단위까지 붙여 준다 — 뒤에 "시"를 또 붙이지 말 것.
const HOUR_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  hour: "numeric",
  hour12: false,
  timeZone: KST,
});
const DAY_KEY_FORMAT = new Intl.DateTimeFormat("en-CA", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  timeZone: KST,
});
const UPDATED_FORMAT = new Intl.DateTimeFormat("ko-KR", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: KST,
});

const WEEKDAY = ["일", "월", "화", "수", "목", "금", "토"];

/**
 * 새로고침 스피너를 최소한 이만큼은 보여 준다.
 *
 * 서버가 메모리 캐시로 30ms 만에 응답하면 스피너가 뜬 줄도 모르고, 기준 시각 텍스트는
 * 기상청 발표 시각이라 정시에만 바뀐다 — 그래서 화면상 아무 일도 안 일어난 것처럼 보인다.
 */
const REFRESH_MIN_MS = 600;

/** 출처 표기 — 공공누리 제1유형(출처표시) 조건이라 화면에 남겨야 한다. */
const SOURCES: { label: string; href: string }[] = [
  { label: "기상청", href: "https://www.data.go.kr/data/15084084/openapi.do" },
  {
    label: "대기질정보(한국환경공단)",
    href: "https://www.data.go.kr/data/15073861/openapi.do",
  },
  {
    label: "일출일몰정보(한국천문연구원)",
    href: "https://www.data.go.kr/data/15012688/openapi.do",
  },
];

/** "20260904" → Date. 일별 date는 KST 벽시계 날짜라 정오로 고정해 안전하게 읽는다. */
function parseYyyymmdd(value: string): Date {
  return new Date(
    Number(value.slice(0, 4)),
    Number(value.slice(4, 6)) - 1,
    Number(value.slice(6, 8)),
    12,
  );
}

function dayLabel(date: string, index: number): string {
  const d = parseYyyymmdd(date);
  const md = `${d.getMonth() + 1}.${d.getDate()}(${WEEKDAY[d.getDay()]})`;
  if (index === 0) return `오늘 ${md}`;
  if (index === 1) return `내일 ${md}`;
  return md;
}

/** 등급(1~4)에 따른 색. 값만 있으면 좋은지 나쁜지 모르므로 색과 라벨을 함께 준다. */
const GRADE_CLASS: Record<number, string> = {
  1: "text-sky-600 dark:text-sky-400",
  2: "text-emerald-600 dark:text-emerald-400",
  3: "text-amber-600 dark:text-amber-400",
  4: "text-red-600 dark:text-red-400",
};

function round(value: number | null | undefined): string {
  return value == null ? "—" : String(Math.round(value));
}

/** "어제보다 2° 높음". 어제 값이 없으면 빈 문자열이라 호출부가 그대로 붙여 쓸 수 있다. */
function yesterdayText(diff: number | null): string {
  if (diff == null) return "";
  if (diff === 0) return "어제와 같음";
  return `어제보다 ${Math.abs(diff)}° ${diff > 0 ? "높음" : "낮음"}`;
}

function Stat({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="flex flex-col items-center gap-1 rounded-md bg-muted/50 px-2 py-1.5">
      <span className="flex items-center gap-1 text-xs text-muted-foreground">
        {icon}
        {label}
      </span>
      <span className="text-sm font-medium tabular-nums">{value}</span>
    </div>
  );
}

function AirGauge({
  label,
  value,
  unit,
  grade,
}: {
  label: string;
  value: number | null;
  unit: string;
  grade: number | null;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5 rounded-md bg-muted/50 px-1 py-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm font-semibold tabular-nums">
        {value == null ? "—" : value}
        <span className="ml-0.5 text-xs font-normal text-muted-foreground">
          {unit}
        </span>
      </span>
      <span
        className={cn(
          "text-xs font-medium",
          grade != null ? GRADE_CLASS[grade] : "text-muted-foreground",
        )}
      >
        {grade != null ? (AIR_GRADE_LABEL[grade] ?? "—") : "—"}
      </span>
    </div>
  );
}

/**
 * 시간별 표의 행 정의. 라벨 열과 값 열이 **서로 다른 컨테이너**라(아래 HourlyTable 참고)
 * 행 높이를 CSS로 자동 정렬할 수 없다 — 그래서 높이를 여기서 못 박는다.
 */
const HOUR_ROWS: {
  key: string;
  label: string;
  height: string;
  render: (slot: WeatherHourly) => React.ReactNode;
}[] = [
  {
    key: "time",
    label: "시각",
    height: "h-5",
    render: (slot) => HOUR_FORMAT.format(new Date(slot.at)),
  },
  {
    key: "icon",
    label: "날씨",
    height: "h-8",
    render: (slot) => <WeatherIcon icon={slot.icon} className="size-7" />,
  },
  {
    key: "temp",
    label: "기온",
    height: "h-5",
    render: (slot) => (
      <span className="font-medium">{round(slot.tempC)}°</span>
    ),
  },
  {
    key: "apparent",
    label: "체감",
    height: "h-5",
    render: (slot) => (
      <span className="text-muted-foreground">
        {slot.apparentC == null ? "—" : `${round(slot.apparentC)}°`}
      </span>
    ),
  },
  {
    key: "pop",
    label: "강수확률",
    height: "h-5",
    render: (slot) => (
      <span className="text-muted-foreground">
        {slot.pop == null ? "—" : `${slot.pop}%`}
      </span>
    ),
  },
  {
    key: "precipitation",
    label: "강수량",
    height: "h-5",
    render: (slot) => (
      <span className="text-muted-foreground">{slot.precipitation || "—"}</span>
    ),
  },
  {
    key: "wind",
    label: "바람",
    height: "h-9",
    render: (slot) => (
      <span className="flex flex-col items-center leading-tight text-muted-foreground">
        <span className="flex items-center gap-0.5">
          {slot.windDeg != null && (
            <ArrowUp
              className="size-3"
              // VEC는 바람이 **불어오는** 방향이라 진행 방향은 180° 반대다.
              style={{ transform: `rotate(${slot.windDeg + 180}deg)` }}
            />
          )}
          {slot.windDirection || "—"}
        </span>
        <span>{slot.windSpeed == null ? "" : `${slot.windSpeed}m/s`}</span>
      </span>
    ),
  },
  {
    key: "humidity",
    label: "습도",
    height: "h-5",
    render: (slot) => (
      <span className="text-muted-foreground">
        {slot.humidity == null ? "—" : `${slot.humidity}%`}
      </span>
    ),
  },
];

/**
 * 슬롯별 "오늘로부터 며칠 뒤"인지. 자정을 넘으면 몇 시인지만으로는 헷갈리는데,
 * 배지를 얹으면 그 칸만 유난히 튀어서 **열 배경색**으로 구분한다.
 *
 * `.map()` 안에서 변수를 재대입하면 React Compiler가 막으므로 모듈 레벨 순수 함수로 둔다.
 */
function dayOffsets(hourly: WeatherHourly[]): number[] {
  const offsets: number[] = [];
  let previousDay = "";
  let offset = 0;

  for (const slot of hourly) {
    const day = DAY_KEY_FORMAT.format(new Date(slot.at));
    if (previousDay !== "" && day !== previousDay) offset += 1;
    offsets.push(offset);
    previousDay = day;
  }
  return offsets;
}

const DAY_TINT = ["", "bg-muted/40", "bg-muted/70", "bg-muted"];

function HourlyTable({ hourly }: { hourly: WeatherHourly[] }) {
  const offsets = dayOffsets(hourly);

  return (
    // 라벨 열은 스크롤 영역 **밖**에 둔다. 예전엔 sticky left-0 이었는데, 스크롤 컨테이너가
    // 팝업 패딩만큼 음수 마진을 갖고 있어서 left:0이 패딩 바깥이 되고, 가로 스크롤 시
    // 라벨이 팝업 밖으로 삐져나왔다.
    <div className="flex text-xs">
      <div className="flex shrink-0 flex-col pr-1.5 text-muted-foreground">
        {HOUR_ROWS.map((row) => (
          <div key={row.key} className={cn("flex items-center", row.height)}>
            {row.label}
          </div>
        ))}
      </div>
      <div className="overflow-x-auto">
        <div className="flex min-w-max">
          {hourly.map((slot, i) => (
            <div
              key={slot.at}
              className={cn(
                "flex w-14 shrink-0 flex-col",
                DAY_TINT[Math.min(offsets[i], DAY_TINT.length - 1)],
              )}
            >
              {HOUR_ROWS.map((row) => (
                <div
                  key={row.key}
                  className={cn(
                    "flex items-center justify-center text-center tabular-nums",
                    row.height,
                  )}
                >
                  {row.render(slot)}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function WeatherDetail({
  data,
  center,
  open,
  onRefresh,
  isRefreshing,
}: {
  data: WeatherResponse;
  center: MapCenter;
  /** 팝업이 열려 있을 때만 대기질을 부른다. */
  open: boolean;
  onRefresh: () => void;
  isRefreshing: boolean;
}) {
  const { location, current, sun, hourly, daily } = data;
  const {
    air,
    isLoading: airLoading,
    refresh: refreshAir,
    isRefreshing: airRefreshing,
  } = useAirQuality(center, open);
  const [tab, setTab] = useState("hourly");

  // 새로고침은 날씨와 대기질을 함께 갱신한다 — 팝업에 둘 다 떠 있다.
  const [minDelay, setMinDelay] = useState(false);
  const minDelayTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(minDelayTimer.current), []);

  const busy = minDelay || isRefreshing || airRefreshing;

  const handleRefresh = () => {
    onRefresh();
    refreshAir();
    setMinDelay(true);
    clearTimeout(minDelayTimer.current);
    minDelayTimer.current = setTimeout(() => setMinDelay(false), REFRESH_MIN_MS);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {current
            ? `${UPDATED_FORMAT.format(new Date(current.observedAt))} 업데이트`
            : ""}
        </p>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={handleRefresh}
          disabled={busy}
          aria-busy={busy}
          aria-label={busy ? "날씨 새로고침 중" : "날씨 새로고침"}
        >
          {busy ? <Spinner className="size-3" /> : <RotateCw />}
        </Button>
      </div>

      <div>
        <p className="text-base font-bold">
          {location?.label ?? "주소 없는 지점"}
        </p>
        {current && (
          <div className="mt-1 flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <WeatherIcon icon={current.icon} className="size-13" labelled />
              <div>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-3xl font-semibold tabular-nums">
                    {round(current.tempC)}°
                  </span>
                  {current.apparentC != null && (
                    <span className="text-xs text-muted-foreground">
                      체감 {round(current.apparentC)}°
                    </span>
                  )}
                </div>
                <p className="text-sm text-muted-foreground">
                  {current.condition}
                  {current.yesterdayDiff != null &&
                    ` · ${yesterdayText(current.yesterdayDiff)}`}
                </p>
              </div>
            </div>
            {sun && (
              <div className="flex shrink-0 flex-col gap-1 text-xs text-muted-foreground">
                <span className="flex items-center gap-1">
                  <Sunrise className="size-3.5" />
                  일출{" "}
                  <span className="font-medium tabular-nums">{sun.sunrise}</span>
                </span>
                <span className="flex items-center gap-1">
                  <Sunset className="size-3.5" />
                  일몰{" "}
                  <span className="font-medium tabular-nums">{sun.sunset}</span>
                </span>
              </div>
            )}
          </div>
        )}
      </div>

      <section className="flex flex-col gap-1.5">
        {current && (
          <div className="grid grid-cols-3 gap-1.5">
            <Stat
              icon={<Droplets className="size-3" />}
              label="습도"
              value={current.humidity == null ? "—" : `${current.humidity}%`}
            />
            <Stat
              icon={<Wind className="size-3" />}
              label="바람"
              value={
                current.windSpeed == null
                  ? "—"
                  : `${current.windDirection} ${current.windSpeed}m/s`
              }
            />
            <Stat
              icon={<Umbrella className="size-3" />}
              label="1시간 강수"
              value={current.rain1h || "없음"}
            />
          </div>
        )}

        {airLoading && !air ? (
          <div className="grid grid-cols-3 gap-1.5">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
        ) : (
          air && (
            <>
              <div className="grid grid-cols-3 gap-1.5">
                <AirGauge
                  label="초미세"
                  value={air.pm25}
                  unit="㎍/㎥"
                  grade={air.pm25Grade}
                />
                <AirGauge
                  label="미세"
                  value={air.pm10}
                  unit="㎍/㎥"
                  grade={air.pm10Grade}
                />
                <AirGauge
                  label="오존"
                  value={air.o3}
                  unit="ppm"
                  grade={air.o3Grade}
                />
              </div>
              <p className="text-right text-xs text-muted-foreground">
                {air.stationName}측정소({air.network}) · {air.measuredAt} 기준
              </p>
            </>
          )
        )}
      </section>

      <Tabs value={tab} onValueChange={setTab} className="flex flex-col gap-2">
        <TabsList variant="default" className="w-full">
          <TabsTrigger value="hourly" className="flex-1">
            시간대별
          </TabsTrigger>
          <TabsTrigger value="daily" className="flex-1">
            일별
          </TabsTrigger>
        </TabsList>

        <TabsContent value="hourly" className="m-0">
          {hourly.length > 0 ? (
            <HourlyTable hourly={hourly} />
          ) : (
            <p className="py-4 text-center text-xs text-muted-foreground">
              시간별 예보가 없습니다.
            </p>
          )}
        </TabsContent>

        <TabsContent value="daily" className="m-0">
          <div className="overflow-x-auto">
            <div className="flex min-w-max gap-1">
              {daily.map((day, index) => (
                <div
                  key={day.date}
                  className="flex w-28 shrink-0 flex-col items-center gap-1 rounded-md bg-muted/40 px-1 py-2"
                >
                  <span className="text-xs font-medium">
                    {dayLabel(day.date, index)}
                  </span>
                  <div className="flex w-full">
                    {(["am", "pm"] as const).map((half) => {
                      const part = day[half];
                      return (
                        <div
                          key={half}
                          className="flex flex-1 flex-col items-center gap-0.5"
                        >
                          <span className="text-xs text-muted-foreground">
                            {half === "am" ? "오전" : "오후"}
                          </span>
                          {part ? (
                            <>
                              <WeatherIcon icon={part.icon} className="size-7" />
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {part.pop == null ? "—" : `${part.pop}%`}
                              </span>
                            </>
                          ) : (
                            <span className="py-2 text-xs text-muted-foreground">
                              —
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="flex items-baseline gap-1 text-xs tabular-nums">
                    <span className="text-muted-foreground">최저</span>
                    <span className="text-sky-600 dark:text-sky-400">
                      {round(day.tempMin)}°
                    </span>
                    <span className="text-muted-foreground">최고</span>
                    <span className="font-medium text-red-600 dark:text-red-400">
                      {round(day.tempMax)}°
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </TabsContent>
      </Tabs>

      <p className="text-xs leading-relaxed text-muted-foreground">
        정보출처:{" "}
        {SOURCES.map((source, index) => (
          <span key={source.href}>
            {index > 0 && " · "}
            <a
              href={source.href}
              target="_blank"
              rel="noreferrer"
              className="underline underline-offset-2 hover:text-foreground"
            >
              {source.label}
            </a>
          </span>
        ))}
        {" (공공누리 제1유형)"}
      </p>
    </div>
  );
}
