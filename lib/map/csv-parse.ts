/**
 * 한글 공공데이터 CSV는 엑셀 내보내기로 EUC-KR(CP949)인 경우가 흔하다. UTF-8로
 * 디코딩했을 때 치환문자(U+FFFD)가 섞여 있으면 깨진 것으로 보고 EUC-KR로 재시도한다.
 */
export function decodeCsvText(buffer: ArrayBuffer): string {
  const utf8Text = new TextDecoder("utf-8").decode(buffer);
  if (!utf8Text.includes("�")) return utf8Text;
  try {
    return new TextDecoder("euc-kr").decode(buffer);
  } catch {
    return utf8Text;
  }
}

export interface ParsedCsv {
  headers: string[];
  rows: string[][];
}

/** 콤마 구분 + 큰따옴표 필드(콤마/개행/이스케이프된 "" 포함)를 지원하는 최소 CSV 파서. */
export function parseCsv(text: string): ParsedCsv {
  const allRows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  const pushField = () => {
    row.push(field);
    field = "";
  };
  const pushRow = () => {
    pushField();
    allRows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      pushField();
    } else if (char === "\r") {
      // no-op — \n에서 줄을 끊는다
    } else if (char === "\n") {
      pushRow();
    } else {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) pushRow();

  const rows = allRows.filter((r) => !(r.length === 1 && r[0] === ""));
  const [headers, ...dataRows] = rows;
  return { headers: headers ?? [], rows: dataRows };
}
