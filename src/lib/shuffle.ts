/** 피셔-예이츠 섞기. 입력은 바꾸지 않는다. randInt(max)는 0 이상 max 미만의 정수. */
export function shuffled<T>(items: readonly T[], randInt: (maxExclusive: number) => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i >= 1; i--) {
    const j = randInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
