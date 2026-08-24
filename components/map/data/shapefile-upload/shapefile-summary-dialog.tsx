"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ColorField } from "@/components/map/data/color-field";
import { randomLayerColor } from "@/lib/map/random-color";
import type { ShapefileGeometryKind } from "@/lib/map/shapefile-parse";

const GEOMETRY_LABEL: Record<ShapefileGeometryKind, string> = {
  point: "포인트",
  line: "라인",
  polygon: "폴리곤",
};

export function ShapefileSummaryDialog({
  baseName,
  geometryKind,
  featureCount,
  warnings,
  onCancel,
  onConfirm,
}: {
  baseName: string;
  geometryKind: ShapefileGeometryKind;
  featureCount: number;
  warnings: string[];
  onCancel: () => void;
  onConfirm: (color: string) => void;
}) {
  const [color, setColor] = useState(() => randomLayerColor());

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Shapefile 확인</DialogTitle>
          <DialogDescription>
            {baseName} · {GEOMETRY_LABEL[geometryKind]} · {featureCount}개
            feature
          </DialogDescription>
        </DialogHeader>

        {warnings.length > 0 && (
          <ul className="flex flex-col gap-1 rounded-lg border border-border bg-muted/50 p-3 text-xs text-muted-foreground">
            {warnings.map((warning, index) => (
              <li key={index}>· {warning}</li>
            ))}
          </ul>
        )}

        <ColorField color={color} onChange={setColor} />

        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            취소
          </Button>
          <Button onClick={() => onConfirm(color)}>지도에 표시</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
