import { WEATHER_ICON_LABEL, type WeatherIconKey } from "@/lib/kma/codes";
import { cn } from "@/lib/utils";

/**
 * 흰 배경에서 아이콘이 사라지는 걸 막는 옅은 그림자.
 *
 * 이 세트는 색 있는 카드 위를 전제로 만들어져 구름이 `#E6EFFC`~`#F3F7FE`, 흰 배경 대비가
 * **1.11**이다. 실루엣이 그냥 안 보인다(비 아이콘만 그나마 보였던 건 빗방울
 * `stroke #0A5AD4`가 대비 6.13이라 그것만 보이고 있었기 때문이다).
 *
 * 배경 타일을 까는 방법도 있지만 아이콘마다 색이 크게 달라져 지도 UI가 산만해지고,
 * 윤곽을 또렷하게 두르면(오프셋 0 + 두 겹) 테두리가 도드라져 아이콘이 촌스러워진다.
 * 아래로 1px만 옅게 떨어뜨려 종이에서 살짝 뜬 정도로만 잡는다.
 *
 * `drop-shadow`는 `<img>`의 **알파 채널**을 따라가므로 구름 윤곽뿐 아니라 빗방울·눈송이
 * 각각에도 그림자가 붙는다. 아이콘 자체 색은 건드리지 않는다 — `filter: contrast()`류를
 * 얹으면 원본 팔레트가 틀어진다.
 *
 * 어두운 배경에서는 이 그림자가 묻히지만, 거기서는 흰 구름이 이미 잘 보이므로 문제없다.
 */
const LIFT = "drop-shadow(0 1px 1px rgb(15 23 42 / 0.25))";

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
      style={{ filter: LIFT }}
      className={cn("shrink-0 select-none", className)}
    />
  );
}
