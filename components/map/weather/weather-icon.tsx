import { WEATHER_ICON_LABEL, type WeatherIconKey } from "@/lib/kma/codes";
import { cn } from "@/lib/utils";

/**
 * Meteocons(MIT) 아이콘. `public/weather-icons/`에 벤더링해 두고 <img>로 부른다 —
 * 이유는 그 디렉터리의 README.md 참고(같은 아이콘을 한 화면에 24번 인라인하면
 * SVG 내부 그라디언트 id가 DOM에서 중복된다).
 *
 * `WeatherIconKey`가 곧 파일명이라 중간 매핑표가 없다(lib/kma/codes.ts).
 */
export function WeatherIcon({
  icon,
  className,
  labelled = false,
}: {
  icon: WeatherIconKey;
  className?: string;
  /** true면 스크린리더가 날씨 상태를 읽는다. 온도 옆 장식용은 false로 둔다. */
  labelled?: boolean;
}) {
  const label = WEATHER_ICON_LABEL[icon];

  return (
    // 표시 크기에 맞춰 만든 1~3KB 고정 벡터 자산이라 next/image의 최적화가 얻는 게
    // 없고 Vercel 이미지 사용량만 발생한다 (basemap/switcher.tsx와 같은 판단).
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/weather-icons/${icon}.svg`}
      alt={labelled ? label : ""}
      aria-hidden={!labelled}
      draggable={false}
      className={cn("shrink-0 select-none", className)}
    />
  );
}
