"use client";

import { Shuffle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { randomLayerColor } from "@/lib/map/random-color";

/**
 * CSV/Shapefile 업로드 확인 다이얼로그가 공유하는 색상 선택 필드. 네이티브
 * `<input type="color">`로 자유롭게 고르거나, 주사위 버튼으로 다시 무작위 생성한다.
 */
export function ColorField({
  color,
  onChange,
}: {
  color: string;
  onChange: (color: string) => void;
}) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs text-muted-foreground">레이어 색상</span>
      <input
        type="color"
        value={color}
        onChange={(event) => onChange(event.target.value)}
        className="h-7 w-10 cursor-pointer rounded border border-input bg-transparent p-0.5"
        aria-label="레이어 색상"
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-xs"
        onClick={() => onChange(randomLayerColor())}
        aria-label="색상 무작위로 다시 생성"
      >
        <Shuffle />
      </Button>
    </div>
  );
}
