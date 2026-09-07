# 날씨 아이콘 (Meteocons)

출처: [Meteocons](https://github.com/basmilius/meteocons) by Bas Milius — **MIT 라이선스**
(`LICENSE` 파일 참고). `@meteocons/svg-static@0.1.0`의 `fill` 스타일 SVG를 그대로 복사한
빌드 산출물이며 **손으로 편집하지 않는다.**

## 파일명이 곧 아이콘 키다

`lib/kma/codes.ts`의 `WeatherIconKey`가 여기 파일명과 1:1이고,
`components/map/weather/weather-icon.tsx`는 `/weather-icons/{key}.svg`를 그대로 부른다.
중간 매핑표가 없으니 **아이콘을 추가하면 유니온에도 같은 이름을 넣어야 한다**.

24개를 쓰는 이유는 하늘상태(SKY) × 강수형태(PTY) **조합**을 그리기 때문이다 —
"흐리고 비"(`overcast-rain`)와 "구름많고 비"(`partly-cloudy-day-rain`)를 구분한다.
`cloudy.svg`는 SKY가 결측일 때(해상 격자 등)만 쓰는 폴백이라 남겨 둔다.

## 왜 npm 의존성으로 넣지 않았나

패키지 전체가 9.2MB(4개 스타일 × 519개 아이콘)인데 실제로 쓰는 건 24개뿐이다.
갱신이 필요하면 `npm pack @meteocons/svg-static` 후 `fill/`에서 같은 파일명을 다시 복사한다
(현재 벤더링 버전 0.1.0).

## 왜 인라인 React 컴포넌트가 아니라 정적 파일인가

각 SVG가 `<linearGradient id="paint0_linear_…">`를 들고 있다. 아이콘별 id는 서로 다르지만,
같은 아이콘을 한 화면에 여러 번(시간별 예보는 24칸) 인라인하면 **같은 id가 DOM에 중복**된다.
`<img>`로 부르면 각 SVG가 독립 문서라 이 문제가 아예 생기지 않고, 브라우저 캐시도 탄다.

## 색을 CSS로 바꿀 수 없다

`fill` 스타일은 그라디언트와 색이 파일 안에 박혀 있어 `currentColor`를 쓰지 않는다.
Tailwind `text-*`/`fill-*`로 색이 안 바뀌는 게 정상이며, 라이트·다크 양쪽에서 읽히도록
설계된 팔레트다. 테마별로 색을 바꿔야 한다면 `monochrome` 스타일로 갈아타야 하는데
그러면 다색 아이콘의 장점을 잃는다.
