**소개**

- **기능**: 고해상도 벡터 기반 지도(지형, 교통, 건물 등) 데이터 시각화 제공
- **특징**: 실시간 렌더링, 사용자 정의 기능, 반응형 디자인, 모바일 및 웹 호환성 지원

---

**요청 URL Structure**

- **타일 요청 URL**: `https://api.vworld.kr/req/wmts/vector/getTile/{key}/{layer}/{tileMatrix}/{tileRow}/{tileCol}.pbf`
- POI 예시: `https://api.vworld.kr/req/wmts/vector/getTile/{key}/poi/11/1746/793.pbf`
- 도로 예시: `https://api.vworld.kr/req/wmts/vector/getTile/{key}/traffic/11/1746/793.pbf`

- **스타일 요청 URL**: `https://api.vworld.kr/req/wmts/vector/getStyle/{key}/{스타일명}`
- POI 예시: `https://api.vworld.kr/req/wmts/vector/getStyle/{key}/vectorStylePoi`
- 도로 예시: `https://api.vworld.kr/req/wmts/vector/getStyle/{key}/vectorStyleTraffic`

- **벡터타일용 배경지도 요청 URL**: `https://api.vworld.kr/req/wmts/vector/{key}/{layer}/{tileMatrix}/{tileRow}/{tileCol}.png`
- 예시: `https://api.vworld.kr/req/wmts/vector/{key}/Base/11/1746/795.png`

---

**요청 파라미터**

| 요청변수       | 값            | 설명                           |
| -------------- | ------------- | ------------------------------ |
| **key**        | string (필수) | 발급받은 API KEY               |
| **layer**      | string (필수) | poi, traffic / 배경지도 : Base |
| **tileMatrix** | number (필수) | 지도 레벨 (최소 6, 최대 19)    |
| **tileRow**    | number (필수) | Google Index X좌표값           |
| **tileCol**    | number (필수) | Google Index Y좌표값           |

---

**오류 응답 및 메세지**

| exceptionCode             | ExceptionText                      | locator                       |
| ------------------------- | ---------------------------------- | ----------------------------- |
| **FileNotFound**          | 파일을 찾지 못했습니다.            |                               |
| **MissingParameterValue** | 필수 요청변수 값이 누락되었습니다. | 누락된 요청변수 명            |
| **InvalidParameterValue** | 요청변수 값이 유효하지 않습니다.   | 유효하지않은 값의 요청변수 명 |
| **NoApplicableCode**      | 서버 오류입니다.                   |                               |
