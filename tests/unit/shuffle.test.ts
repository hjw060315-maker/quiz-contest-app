import { describe, expect, it } from "vitest";
import { shuffled } from "@/lib/shuffle";

describe("shuffled (피셔-예이츠)", () => {
  it("길이와 원소가 같고 입력은 바뀌지 않음", () => {
    const input = [1, 2, 3, 4, 5] as const;
    const out = shuffled(input, (max) => Math.floor(Math.random() * max));
    expect(out).toHaveLength(5);
    expect([...out].sort()).toEqual([1, 2, 3, 4, 5]);
    expect(input).toEqual([1, 2, 3, 4, 5]);
  });

  it("randInt가 늘 0이면 결과가 정해짐", () => {
    expect(shuffled([1, 2, 3, 4], () => 0)).toEqual([2, 3, 4, 1]);
  });

  it("randInt가 늘 최댓값-1이면 순서 그대로", () => {
    expect(shuffled([1, 2, 3, 4], (max) => max - 1)).toEqual([1, 2, 3, 4]);
  });

  it("randInt에는 i+1이 넘어감", () => {
    const seen: number[] = [];
    shuffled(["a", "b", "c", "d"], (max) => { seen.push(max); return 0; });
    expect(seen).toEqual([4, 3, 2]);
  });
});
