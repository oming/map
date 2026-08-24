import shpDefault from "shpjs";

// shpjs의 @types 패키지(3.4.7)는 zip/URL/Buffer 형태만 타입을 제공한다. shp/dbf/prj/cpg를
// 각각 별도 버퍼로 넘기는 "객체 방식"은 런타임에는 지원하지만(shpjs lib/index.js의
// fromObject — node_modules/.pnpm/shpjs@6.2.0/node_modules/shpjs/lib/index.js에서 직접
// 확인함) 타입 선언에는 빠져 있어 여기서 직접 시그니처를 맞춰 캐스팅한다.
type ShpObjectInput = {
  shp: ArrayBuffer;
  dbf?: ArrayBuffer;
  prj?: string;
  cpg?: string;
};
const shp = shpDefault as unknown as (
  input: ShpObjectInput,
) => Promise<GeoJSON.FeatureCollection>;
// zip 입력은 같은 default export가 내부적으로 parseZip으로 분기한다(버퍼가 문자열이
// 아니면 zip으로 취급 — shpjs lib/index.js의 getShapefile). 안에 레이어가 여러 개면
// FeatureCollection 배열을 반환한다.
const shpZip = shpDefault as unknown as (
  input: ArrayBuffer,
) => Promise<GeoJSON.FeatureCollection | GeoJSON.FeatureCollection[]>;

export interface ShapefileBundle {
  shpFile: File;
  dbfFile: File | null;
  prjFile: File | null;
  cpgFile: File | null;
  baseName: string;
}

export interface GroupShapefileFilesResult {
  bundle: ShapefileBundle | null;
  error: string | null;
  warnings: string[];
}

const RECOGNIZED_EXTENSIONS = ["shp", "dbf", "prj", "cpg"] as const;

/** 폴더에서 통째로 선택한 파일들 중 확장자로 shp/dbf/prj/cpg를 찾는다. .shx/.qmd 등은 무시한다. */
export function groupShapefileFiles(files: File[]): GroupShapefileFilesResult {
  const byExt: Partial<Record<(typeof RECOGNIZED_EXTENSIONS)[number], File>> =
    {};
  for (const file of files) {
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext && (RECOGNIZED_EXTENSIONS as readonly string[]).includes(ext)) {
      byExt[ext as (typeof RECOGNIZED_EXTENSIONS)[number]] = file;
    }
  }

  if (!byExt.shp) {
    return {
      bundle: null,
      error: "선택한 파일 중 .shp가 없습니다.",
      warnings: [],
    };
  }

  const warnings: string[] = [];
  if (!byExt.dbf) {
    warnings.push("속성 정보(.dbf)가 없어 팝업에 표시할 값이 없습니다.");
  }
  if (!byExt.prj) {
    warnings.push(
      "좌표계 정보(.prj)가 없어 좌표를 변환하지 않습니다 — 원본이 위경도(WGS84)가 아니면 잘못된 위치에 표시될 수 있습니다.",
    );
  }
  if (!byExt.cpg) {
    warnings.push(
      "인코딩 정보(.cpg)가 없어 UTF-8로 시도 후 깨지면 CP949로 다시 시도합니다.",
    );
  }

  return {
    bundle: {
      shpFile: byExt.shp,
      dbfFile: byExt.dbf ?? null,
      prjFile: byExt.prj ?? null,
      cpgFile: byExt.cpg ?? null,
      baseName: byExt.shp.name.replace(/\.shp$/i, ""),
    },
    error: null,
    warnings,
  };
}

export type ShapefileGeometryKind = "point" | "line" | "polygon";

export interface ParseShapefileResult {
  featureCollection: GeoJSON.FeatureCollection;
  geometryKind: ShapefileGeometryKind;
  /** 인코딩 재시도 등 파싱 과정에서 추가로 발생한 안내 문구. */
  warnings: string[];
}

function geometryKindOf(type: string): ShapefileGeometryKind | null {
  const base = type.replace(/^Multi/, "");
  if (base === "Point") return "point";
  if (base === "LineString") return "line";
  if (base === "Polygon") return "polygon";
  return null;
}

function resolveGeometryKind(
  fc: GeoJSON.FeatureCollection,
): ShapefileGeometryKind {
  const firstType = fc.features[0]?.geometry?.type;
  const kind = firstType ? geometryKindOf(firstType) : null;
  if (!kind) {
    throw new Error("지원하지 않는 지오메트리 타입이거나 feature가 없습니다.");
  }
  return kind;
}

/** .cpg가 없어 기본 UTF-8로 디코딩했을 때 흔히 나타나는 치환문자로 깨짐 여부를 추정한다. */
function looksGarbled(fc: GeoJSON.FeatureCollection): boolean {
  for (const feature of fc.features.slice(0, 20)) {
    for (const value of Object.values(feature.properties ?? {})) {
      if (typeof value === "string" && value.includes("�")) return true;
    }
  }
  return false;
}

export async function parseShapefileToGeoJSON(
  bundle: ShapefileBundle,
): Promise<ParseShapefileResult> {
  const [shpBuffer, dbfBuffer, prjText, cpgText] = await Promise.all([
    bundle.shpFile.arrayBuffer(),
    bundle.dbfFile?.arrayBuffer(),
    bundle.prjFile?.text(),
    bundle.cpgFile?.text(),
  ]);

  let featureCollection = await shp({
    shp: shpBuffer,
    dbf: dbfBuffer,
    prj: prjText,
    cpg: cpgText,
  });

  const warnings: string[] = [];
  // .cpg가 없어 기본 UTF-8로 시도했는데 깨진 것으로 보이면, 흔한 한국 공공데이터
  // shapefile 인코딩인 CP949로 한 번 더 시도한다(lib/map/csv-parse.ts의 EUC-KR
  // 폴백과 같은 취지).
  if (!bundle.cpgFile && looksGarbled(featureCollection)) {
    featureCollection = await shp({
      shp: shpBuffer,
      dbf: dbfBuffer,
      prj: prjText,
      cpg: "CP949",
    });
    warnings.push("속성 텍스트가 깨져 있어 CP949 인코딩으로 다시 시도했습니다.");
  }

  return {
    featureCollection,
    geometryKind: resolveGeometryKind(featureCollection),
    warnings,
  };
}

export interface ParseShapefileZipResult extends ParseShapefileResult {
  baseName: string;
}

/**
 * zip으로 압축된 shapefile을 파싱한다. shpjs가 압축을 풀고 .shp/.dbf/.prj/.cpg를
 * 파일명으로 자동 매칭해준다 — 단, .cpg가 없을 때의 UTF-8→CP949 자동 재시도는 zip
 * 경로에서는 지원하지 않는다(shpjs의 zip 파서가 cpg를 자체 처리해서 개입 지점이 없음).
 * 깨진 텍스트가 보이면 압축을 풀어 낱개 파일로 다시 올려달라고 안내한다.
 */
export async function parseShapefileZip(
  zipFile: File,
): Promise<ParseShapefileZipResult> {
  const buffer = await zipFile.arrayBuffer();
  const result = await shpZip(buffer);
  const warnings: string[] = [];

  let featureCollection: GeoJSON.FeatureCollection;
  if (Array.isArray(result)) {
    if (result.length === 0) {
      throw new Error("zip 안에서 shapefile 레이어를 찾지 못했습니다.");
    }
    featureCollection = result[0];
    if (result.length > 1) {
      warnings.push(
        `zip에 레이어가 ${result.length}개 있어 첫 번째만 표시합니다.`,
      );
    }
  } else {
    featureCollection = result;
  }

  if (looksGarbled(featureCollection)) {
    warnings.push(
      "속성 텍스트가 깨진 것 같습니다 — 압축을 풀어 낱개 파일(.shp/.dbf/.prj/.cpg)로 다시 업로드하면 인코딩을 자동으로 재시도합니다.",
    );
  }

  return {
    featureCollection,
    geometryKind: resolveGeometryKind(featureCollection),
    warnings,
    baseName: zipFile.name.replace(/\.zip$/i, ""),
  };
}
