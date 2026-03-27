# Stock Option Tax Calculator

스톡옵션(주식매수선택권) 세무 계산기 - 한국 2026년 세법 기준

## 기능 (Features)

- **행사이익 근로소득세 계산**: 행사가격 vs 시가 차익에 대한 종합소득세 계산
- **벤처기업 비과세 특례**: 조세특례제한법 제16조의3 적용 (연간 5천만원 한도)
- **양도소득세 계산**: 주식 매도 시 양도차익에 대한 세금 계산
- **분할납부 계획**: 5년 분할납부 특례 연도별 납부 일정 생성

## GitHub Pages 배포 방법 (Deployment)

이 프로젝트는 빌드 없이 정적 파일만으로 GitHub Pages에 배포됩니다.

### 자동 배포 (GitHub Actions)

`main` 브랜치에 push하면 GitHub Actions가 자동으로 GitHub Pages에 배포합니다.

1. GitHub 저장소 Settings → Pages 이동
2. Source: "GitHub Actions" 선택
3. `main` 브랜치에 코드 push → 자동 배포

### 수동 배포 (Manual)

1. GitHub 저장소 Settings → Pages 이동
2. Source: "Deploy from a branch" 선택
3. Branch: `main`, Folder: `/ (root)` 선택
4. Save 클릭

배포 후 접근 URL: `https://<username>.github.io/<repository-name>/`

### 로컬 실행 (Local Development)

빌드 도구 없이 `index.html`을 브라우저에서 직접 열거나, 간단한 HTTP 서버를 사용합니다:

```bash
# Python 3
python3 -m http.server 8080

# Node.js (npx)
npx serve .
```

브라우저에서 `http://localhost:8080` 접속

## 파일 구조 (File Structure)

```
├── index.html                      # 메인 페이지 (단일 파일 앱)
├── css/
│   └── style.css                   # 추가 스타일시트
├── js/
│   ├── state.js                    # 행사 내역 상태 관리
│   ├── calculator.js               # 세금 계산 엔진
│   ├── installment-calculator.js   # 분할납부 계산
│   ├── venture-exemption-calculator.js  # 벤처기업 비과세 계산
│   └── capital-gains-calculator.js # 양도소득세 계산
├── .nojekyll                       # GitHub Pages Jekyll 처리 비활성화
└── .github/
    └── workflows/
        └── deploy.yml              # GitHub Actions 자동 배포 워크플로우
```

## 기술 스택 (Tech Stack)

- **HTML/CSS/JavaScript** - 순수 정적 파일 (빌드 불필요)
- **Tailwind CSS** - CDN 방식 (https://cdn.tailwindcss.com)
- **Noto Sans KR** - Google Fonts CDN

## 법적 고지 (Legal Disclaimer)

본 계산기는 참고용 도구로, 실제 세금 신고에 활용하시려면 세무 전문가와 상담하시기 바랍니다.
계산 결과의 정확성에 대해 법적 책임을 지지 않습니다.
