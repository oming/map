"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  groupShapefileFiles,
  parseShapefileToGeoJSON,
  parseShapefileZip,
  type ShapefileGeometryKind,
} from "@/lib/map/shapefile-parse";
import type { StackLayer } from "@/lib/map/layer-stack";
import { ShapefileSummaryDialog } from "./shapefile-summary-dialog";

interface PendingShapefile {
  baseName: string;
  geometryKind: ShapefileGeometryKind;
  featureCount: number;
  warnings: string[];
  data: GeoJSON.FeatureCollection;
}

/**
 * Shapefile(.shp/.dbf/.prj/.cpg 낱개 또는 zip) 업로드 → 지도 표시 테스트 기능. 이
 * 컴포넌트는 업로드 버튼 + 파싱 + 확인 다이얼로그만 담당한다 — 실제 지도 반영은
 * hooks/use-layer-stack.ts가(기존 데이터 레이어·CSV 업로드와 함께) 부모 컴포넌트
 * (components/map/data/index.tsx)에서 통합 처리한다. 확인을 누르면 결과를
 * onUpload로 올려보낼 뿐, 지도/레이어 상태를 직접 갖지 않는다.
 */
export function ShapefileUploadLayer({
  onUpload,
}: {
  onUpload: (layer: StackLayer) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isParsing, setIsParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingShapefile | null>(null);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    setError(null);
    setIsParsing(true);
    try {
      if (files.length === 1 && files[0].name.toLowerCase().endsWith(".zip")) {
        const { featureCollection, geometryKind, warnings, baseName } =
          await parseShapefileZip(files[0]);
        setPending({
          baseName,
          geometryKind,
          featureCount: featureCollection.features.length,
          warnings,
          data: featureCollection,
        });
        return;
      }

      const { bundle, error: groupError, warnings: groupWarnings } =
        groupShapefileFiles(files);
      if (!bundle) {
        setError(groupError);
        return;
      }
      const { featureCollection, geometryKind, warnings } =
        await parseShapefileToGeoJSON(bundle);
      setPending({
        baseName: bundle.baseName,
        geometryKind,
        featureCount: featureCollection.features.length,
        warnings: [...groupWarnings, ...warnings],
        data: featureCollection,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Shapefile을 읽지 못했습니다.");
    } finally {
      setIsParsing(false);
    }
  };

  const handleConfirm = (color: string) => {
    if (!pending) return;
    onUpload({
      kind: "shapefile",
      id: crypto.randomUUID(),
      label: `${pending.baseName} · ${pending.featureCount}개`,
      color,
      geometryKind: pending.geometryKind,
      data: pending.data,
    });
    setPending(null);
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".shp,.dbf,.shx,.prj,.cpg,.zip"
        className="hidden"
        onChange={handleFileChange}
      />
      <div className="flex flex-col items-start gap-1">
        <Button
          variant="outline"
          size="sm"
          disabled={isParsing}
          className="rounded-lg border-border bg-popover/95 shadow-lg supports-backdrop-filter:backdrop-blur-xs"
          onClick={() => inputRef.current?.click()}
        >
          <Upload />
          {isParsing ? "Shapefile 분석 중…" : "Shapefile 업로드"}
        </Button>
        {error && <span className="text-xs text-destructive">{error}</span>}
      </div>

      {pending && (
        <ShapefileSummaryDialog
          baseName={pending.baseName}
          geometryKind={pending.geometryKind}
          featureCount={pending.featureCount}
          warnings={pending.warnings}
          onCancel={() => setPending(null)}
          onConfirm={handleConfirm}
        />
      )}
    </>
  );
}
