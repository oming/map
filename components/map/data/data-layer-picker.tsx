"use client";

import { Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DataLayerDef } from "@/lib/map/datasets/types";

/**
 * 공공데이터 레이어(공중화장실, 전국문화축제 등)를 켜고 끄는 진입점. 이전에는 늘 떠
 * 있는 가로 필 목록(components/map/data/layer-toggle.tsx)이었지만, 업로드 버튼과
 * 같은 자리에 두면서 클릭형 드롭다운으로 바꿨다 — 켠 레이어는 업로드 레이어와 같은
 * 통합 스택(components/map/data/layer-stack-panel.tsx)에 들어가 함께 정렬된다.
 */
export function DataLayerPicker({
  layers,
  activeIds,
  onToggle,
}: {
  layers: DataLayerDef[];
  activeIds: string[];
  onToggle: (id: string) => void;
}) {
  if (layers.length === 0) return null;

  return (
    <DropdownMenu defaultOpen>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            className="rounded-lg border-border bg-popover/95 shadow-lg supports-backdrop-filter:backdrop-blur-xs"
          />
        }
      >
        <Layers />
        데이터 레이어
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        {layers.map((layer) => (
          <DropdownMenuCheckboxItem
            key={layer.id}
            checked={activeIds.includes(layer.id)}
            onCheckedChange={() => onToggle(layer.id)}
          >
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: layer.color }}
            />
            {layer.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
