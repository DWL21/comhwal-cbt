# DESIGN — "시험지" 월드

Mode: Operate (시험 응시·복습 도구).

## 원칙
- 실제 상시 CBT 레이아웃 계승: 상단 수험정보 바 / 본문 문제 영역 / 우측 답안 표기란 / 하단 조작 바.
- 종이처럼 따뜻한 오프화이트 시험지 면 + 잉크 네이비 글자. 강조색은 하나(답안 마킹 파랑)만.
- 정답/오답 의미색은 채점 화면에서만 등장.

## 토큰
- 폰트: Pretendard Variable (UI·본문), 숫자는 tabular-nums. 코드/수식/VBA/SQL만 JetBrains Mono.
- 색 (light): paper #FBFAF7, surface #FFFFFF, sunken #F2F0EA, ink #1B2233, ink-2 #4A5266, line #E3E0D7, accent #2F5BEA (마킹), accent-ink #FFFFFF, correct #16804A, wrong #D23A3A, partner #B25E09.
- dark: paper #12151C, surface #1A1F29, sunken #0E1117, ink #E9ECF2, ink-2 #A3ABBD, line #2A303D, accent #6C8CFF.
- 반경 10px(카드), 999px(마킹 버블). 그림자: 0 1px 2px rgba(20,24,36,.06), 0 8px 24px rgba(20,24,36,.06).
- 스케일 1.125: 13 / 14.5 / 16 / 18 / 20 / 24 / 30.

## 컴포넌트
- 마킹 버블: ①②③④ 원형 28px, 선택 시 accent 채움. 짝의 선택은 주황 링.
- 답안 표기란: 번호 + 4 버블 행, 현재 문제 하이라이트, 미응답 숫자 강조.
- 문제 카드 없음: 시험지처럼 구분선으로 문항 분리.
