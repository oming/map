/** hue만 무작위로 돌리고 채도/명도는 고정해 매번 또렷하고 읽기 좋은 색이 나오게 한다. */
const SATURATION = 70;
const LIGHTNESS = 45;

function hslToHex(h: number, s: number, l: number): string {
  const a = (s * Math.min(l, 100 - l)) / 100 / 100;
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    const color = l / 100 - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function randomLayerColor(): string {
  const hue = Math.floor(Math.random() * 360);
  return hslToHex(hue, SATURATION, LIGHTNESS);
}
