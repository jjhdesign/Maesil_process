// 화면에 나오는 숫자와 공정 단계. 실제 작업 값만 쓴다. 모르는 값은 null 로 두면 그 줄이 패널에서 빠진다.
export default {
  stages: [
    { id: 'intro', no: '00', name: 'Paradox of Love', ready: true },
    { id: 'model', no: '01', name: '모델링', ready: true },
    { id: 'print', no: '02', name: '출력', ready: true },
    { id: 'mould', no: '03', name: '몰드', ready: true },
    { id: 'slip', no: '04', name: '이장 주입', ready: true },
    { id: 'demould', no: '05', name: '탈형', ready: true },
    { id: 'join', no: '06', name: '접합', ready: true },
    { id: 'bisque', no: '07', name: '초벌', ready: true },
    { id: 'glaze', no: '08', name: '재벌', ready: true },
    { id: 'outro', no: '09', name: '전시', ready: true },
  ],

  // 09 전시: 좌대 [가로, 높이, 세로] (mm, 작가 지정: 높이 1200, 가로·세로 350)
  //   links: 캡션 세 번째 페이지의 버튼들 (웹사이트 / 비핸스 / 인스타그램). url 이 비어 있으면 버튼은 흐리게 보이고 눌러도 열리지 않는다. 모두 비우면 그 페이지가 빠진다
  outro: { pedestalMm: [350, 1200, 350], links: [
    { text: '웹사이트', url: 'https://jaehyunjeong.com/' },
    { text: '비핸스', url: 'https://www.behance.net/9c9a2df1/' },
    { text: '인스타그램', url: 'https://www.instagram.com/jjh020510/' },
  ] },

  // 실제로 나눠 출력한 파츠 (tools/build_pieces.py 와 같은 순서)
  pieces: {
    head_1: '머리 1 · 부리', head_2: '머리 2 · 목', body: '몸통', wing_r: '날개 R', wing_l: '날개 L',
    tail_u: '꼬리 상단', tail_l: '꼬리 하단', foot_f: '앞발', foot_b: '뒷발',
  },

  print: {
    // 파츠별 자세와 예상 출력 시간은 tools/build_print.py 가 계산해서 public/models/pieces.json 에 넣는다 (가정은 그 파일 맨 위)
    holdSeconds: 6,     // 체험: 계속 누르고 있을 때 끝까지 쌓이는 데 걸리는 시간(초)
  },

  // 석고 몰드. 파츠마다 몇 조각으로 나눴는지와 주입구 위치 (03 몰드, 05 탈형에서 씀)
  moulds: {
    head_1: { pieces: 4, split: '상·하·좌·우', pour: '목과 이어지는 절단면' },
    head_2: { pieces: 4, split: '상·하·좌·우', pour: '몸통과 이어지는 면' },
    body: { pieces: 2, split: '등이 바닥을 보게 눕혀 상·하', pour: '배 (세웠을 때 땅에 닿는 면)' },
    wing_r: { pieces: 2, split: '상·하', pour: '몸통과 이어지는 넓은 부분' },
    wing_l: { pieces: 2, split: '상·하', pour: '몸통과 이어지는 넓은 부분' },
    tail_u: { pieces: 3, split: '두 틀이 꼬리 전체를 감싸고, 몸통 접합면에는 주입구를 파는 윗틀 하나가 얹힘', pour: '몸통과 붙는 면' },
    tail_l: { pieces: 3, split: '두 틀이 꼬리 전체를 감싸고, 몸통 접합면에는 주입구를 파는 윗틀 하나가 얹힘', pour: '몸통과 닿는 면' },
    foot_f: { pieces: 3, split: '몸통 접합면 / 윗면 / 아랫면', pour: '몸통 접합부' },
    foot_b: { pieces: 3, split: '몸통 접합면 / 윗면 / 아랫면', pour: '몸통 접합부' },
  },

  // 접합 순서
  join: [['head_1', 'head_2'], ['body', 'foot_f', 'foot_b'], ['head', 'body'], ['tail_u', 'tail_l'], ['tail', 'body'], ['wing_r', 'wing_l']],

  slip: {
    waitMinutes: 7,             // 이장 붓고 기다린 시간
    waitByPiece: { tail_u: 5, tail_l: 5, wing_r: 5, wing_l: 5 }, // 파츠별 따로 (작가 지정: 꼬리·날개 5분)
    wallMm: [2, 3],             // 벽 두께 범위
    secondsPerMinute: 1,        // 체험: 실제 1분을 몇 초로 보여줄지
    pourSeconds: 3.5,           // 체험: 계속 누르고 있을 때 가득 차는 시간(초)
  },

  firing: {
    bisqueC: 850,   // 초벌. 초벌 뒤에도 사포질
    glazeC: 1250,   // 재벌. 무유
    finish: ['다이아 사포 800방', '다이아 사포 1000방'],  // 재벌 후
  },

  // 백자토 전체 수축률(젖은 흙 -> 재벌 후). 일반 백자소지 1260℃ 12.1%, 1280℃ 13.2% (특허 KR101642277B1 비교 데이터)
  shrinkPct: [12, 13],
  // 단계별로 나눈 값은 백자토 실측이 없어 일반적인 도자기 흙의 예를 쓴다 (화면에는 '약'으로 표시)
  //   건조 약 5%, 초벌(cone 06) 약 0.5%, 나머지가 재벌 — Lakeside Pottery 의 측정 예 (총 11%: 5 / 0.5 / 5.5)
  shrinkSplit: { dryingPct: 5, bisquePct: 0.5 },

  // 01 모델링에 쓰는 실제 값 (출력용 STL 9개 기준, tools/build_pieces.py)
  model: { sizeMm: [328.8, 208.8, 173.4], triangles: 1719572, pieces: 9 },
};
