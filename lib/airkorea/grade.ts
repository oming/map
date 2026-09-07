/**
 * 대기질 등급 표기.
 *
 * `lib/airkorea/client.ts`가 아니라 이 파일에 두는 이유는 **클라이언트 컴포넌트가
 * 이 값을 쓰기 때문**이다(`components/map/weather/weather-detail.tsx`). client.ts에는
 * `unstable_cache(...)`를 모듈 스코프에서 호출하는 부수효과가 있어 트리셰이킹으로
 * 빠지지 않고, 그대로 두면 `next/cache`와 서버 전용 코드가 브라우저 번들로 끌려온다.
 */
export const AIR_GRADE_LABEL: Record<number, string> = {
  1: "좋음",
  2: "보통",
  3: "나쁨",
  4: "매우나쁨",
};
