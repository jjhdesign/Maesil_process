# Maesil Process

앵무새 작업의 제작 공정을 한 단계씩 체험하는 웹. 검정 바탕, 흰 선.

## 실행

```
npm install
npm run dev
```

같은 와이파이의 휴대폰에서는 터미널에 나오는 `Network` 주소로 열면 된다.

## 구조

- `src/config.js`: 화면에 나오는 실제 값(출력 시간, 층 높이, 착육 시간, 벽 두께, 수축률)과 단계 목록. 모르는 값은 `null` 로 두면 패널에서 그 줄이 빠진다.
- `src/stages/print.js`: 02 출력. 누르고 있으면 층이 쌓인다. 드래그로 회전.
- `src/stages/slip.js`: 04 이장 주입. 붓기 → 착육(벽이 자람) → 뒤집어 배출.
- `src/lines.js`: 파츠 선 그리기 공용. 모서리선 + 곡면 윤곽(매 프레임 계산) + 가려진 선은 흐리게. 선은 불투명이라 겹쳐도 점이 안 생김.
- `src/stages/join.js`: 06 접합. 정한 순서대로 파츠를 끌어다 붙이면 이음매가 남는다.
- `src/stages/model2.js`: 01 모델링. 점 → 선 → 면 → 9개 파츠로 분할.
- `src/stages/kiln.js`: 07 초벌(850℃, 수축 약 0.5% → 꺼내기 → 사포질), 08 재벌(1250℃ 무유 → 꺼내기 → 800방 → 1000방). 한 덩어리 모델, 문지른 자리의 결이 지워진다(과장 연출). 크기는 몰드 크기 대비로 표시 (건조 약 5%, 초벌 약 0.5%, 전체 12–13%).
- `src/ui.js`: 패널 부품(드롭다운, 진행 막대, 누르고 있기 버튼).
- `tools/`: 모델에서 화면용 데이터를 만드는 Python 스크립트 (`pip install trimesh shapely scipy fast-simplification DracoPy`).
  1. `build_pieces.py` → `tools/pieces_full.pkl`(원본 해상도), `tools/pieces.pkl`(줄인 것): 실제로 나눠 출력한 9개 파츠를 한 좌표로 모음. 아래 파일을 `tools/source/` 에 둔다.
     - `parrot.glb` (같이 들어 있음)
     - `stl/head.stl` = jason-grad-15cm-head-seperated.stl, `stl/body.stl` = jason-grad-15cm-body.stl,
       `stl/wings.stl` = jason-grad-15cm-wings.stl, `stl/full.stl` = Masil_web 의 jason-grad-new-new-tail.stl (발),
       `stl/tail_top.stl` = new-tail-260722-top.stl, `stl/tail_bottom.stl` = new-tail-260722-bottom.stl (꼬리, 같이 들어 있음)
  1-1. `build_whole.py` → `tools/whole.pkl`: 9개 파츠를 합친 한 덩어리 (가마 단계용, 접합 자리 선 없음)
  2. `build_lines.py` → `public/models/lines.bin`(모서리선), `mesh.bin`/`mesh.json`(가림용 면, 곡면 윤곽)
  3. `build_print.py` → `public/models/print.bin`, `pieces.json`: 파츠별 출력 자세(가장 안정적으로 놓이는 면이 바닥), 층 윤곽, 예상 출력 시간 (가정은 파일 맨 위)
  4. `build_slip.py` → `public/models/slip.json`: 주입구 면이 위를 보게 세운 뒤(`casting.py`) 주입구를 지나는 가장 넓은 세로 단면
  6. `build_seams.py` → `public/models/seams.bin`: 접합하는 두 파츠가 맞닿는 면의 테두리(이음매)
  5. `build_mould.py` → `public/models/mould.json`: 같은 자세에서 몰드 상자와 변환 행렬
- `src/moulds.js`: 파츠별 몰드 조각 모양(상자를 0~1 로 본 나눔), 맞추는 순서, 빠지는 방향.
- `src/stages/mould.js`: 03 몰드(조각을 하나씩 맞춰 닫기)와 05 탈형(조각을 끌어서 빼기)이 같이 쓴다.

## claude.ai 아티팩트로 올리기

아티팩트에는 `.bin` 파일을 올릴 수 없어서, `sh tools/build_artifact.sh` 로 `.bin` 을 base64 를 담은 `.bin.json` 으로 바꾼 빌드(`dist-artifact/`)를 만들어 올린다.

## 단계 추가

`config.js` 의 `stages` 에서 `ready: true` 로 바꾸고 `src/stages/<id>.js` 에 `mount(stageEl, panelBody)` / `unmount()` 를 만든 뒤 `main.js` 의 `modules` 에 넣는다.
