/**
 * installment-calculator.js
 * 스톡옵션 근로소득세 5년 분할납부 특례 계산 모듈
 * (5-Year Installment Payment Special Provision for Stock Option Earned Income Tax)
 *
 * 근거 법령:
 *   - 조세특례제한법 제16조의2 (중소기업 주식매수선택권 행사이익 분할납부)
 *   - 조세특례제한법 시행령 제14조의2
 *
 * 적용 대상:
 *   중소기업기본법상 중소기업 또는 중견기업이 부여한 스톡옵션
 *   행사이익에 대한 근로소득세를 행사일 과세기간부터 5년간 균등 분할납부
 *
 * 계산 구조:
 *   연간 납부액 = floor(총세액 / 5, 만원 단위)
 *   잔여액 처리: 1~4년차 연간 납부액 균등, 5년차 = 총세액 - (1~4년차 합계)
 *
 * 만원 단위 처리:
 *   각 연도 납부액은 만원(10,000원) 단위 이하 절사
 *   5년차는 총세액에서 1~4년차 합계를 뺀 잔액 (만원 단위)
 *
 * @module InstallmentCalculator
 */

'use strict';

// ─────────────────────────────────────────────
// 상수 (Constants)
// ─────────────────────────────────────────────

/** 분할납부 기간 (년) */
const INSTALLMENT_YEARS = 5;

/**
 * 분할납부 요건 코드 (Eligibility condition codes)
 */
const ELIGIBILITY_CONDITION = Object.freeze({
  ELIGIBLE:              'ELIGIBLE',              // 요건 충족
  INELIGIBLE_LISTED:     'INELIGIBLE_LISTED',     // 상장법인 (비적용)
  INELIGIBLE_LARGE_CORP: 'INELIGIBLE_LARGE_CORP', // 중소·중견기업 외 대기업
  INELIGIBLE_NO_TAX:     'INELIGIBLE_NO_TAX',     // 납부세액 없음
  INELIGIBLE_ZERO_START: 'INELIGIBLE_ZERO_START', // 시작연도 미입력
  WARNING_UNVERIFIED:    'WARNING_UNVERIFIED',     // 요건 미확인 (참고용 계산)
});

// ─────────────────────────────────────────────
// 핵심 계산 함수 (Core Calculation Functions)
// ─────────────────────────────────────────────

/**
 * 만원 단위 절사 (Floor to nearest 만원)
 * @param {number} won - 금액 (원)
 * @returns {number} 만원 단위 절사 금액 (원)
 */
function _floorToManwon(won) {
  return Math.floor(won / 10_000) * 10_000;
}

/**
 * 5년 분할납부 일정 계산 (핵심 로직)
 *
 * 계산 방식:
 *   1. 연간 균등납부액 = floor(총세액 / 5) → 만원 단위 절사
 *   2. 1~4년차: 연간 균등납부액 적용
 *   3. 5년차: 총세액 - (1~4년차 합계) → 잔여액 일괄 납부 (반올림 오차 흡수)
 *
 * @param {number} totalTaxWon  - 분할납부 대상 총 납부세액 (원, 만원 단위)
 * @param {number} startYear    - 분할납부 시작 연도 (행사일이 속하는 과세기간의 다음 해 납부기한 기준)
 * @returns {InstallmentSchedule}
 *
 * @typedef {object} InstallmentSchedule
 * @property {number}   totalTaxWon       - 분할납부 대상 총세액 (원)
 * @property {number}   totalTaxMan       - 분할납부 대상 총세액 (만원)
 * @property {number}   annualBaseWon     - 연간 기준 납부액 (원, 만원 단위 절사)
 * @property {number}   annualBaseMan     - 연간 기준 납부액 (만원)
 * @property {number}   lastYearWon       - 5년차 납부액 (잔여, 원)
 * @property {number}   lastYearMan       - 5년차 납부액 (잔여, 만원)
 * @property {number}   roundingDiffWon   - 1~4년차 합산과의 차이 (반올림 조정, 원)
 * @property {number}   startYear         - 납부 시작 연도
 * @property {number}   endYear           - 납부 종료 연도
 * @property {InstallmentEntry[]} schedule - 연도별 납부 일정
 *
 * @typedef {object} InstallmentEntry
 * @property {number} year             - 납부 연도
 * @property {number} installmentNo    - 회차 (1~5)
 * @property {number} amountWon        - 납부액 (원)
 * @property {number} amountMan        - 납부액 (만원)
 * @property {number} cumulativeWon    - 누적 납부액 (원)
 * @property {number} cumulativeMan    - 누적 납부액 (만원)
 * @property {boolean} isLastYear      - 5년차(마지막 회차) 여부
 * @property {string}  paymentDeadline - 납부기한 설명 (예: "2026년 5월 31일까지")
 */
function computeInstallmentSchedule(totalTaxWon, startYear) {
  if (typeof totalTaxWon !== 'number' || isNaN(totalTaxWon) || totalTaxWon < 0) {
    throw new Error('분할납부 대상 세액은 0 이상의 숫자여야 합니다.');
  }
  if (typeof startYear !== 'number' || isNaN(startYear) || startYear < 2020 || startYear > 2100) {
    throw new Error('납부 시작 연도를 올바르게 입력해주세요. (2020~2100)');
  }

  // 만원 단위 절사된 총세액
  const totalFlooredWon = _floorToManwon(totalTaxWon);
  const totalMan        = totalFlooredWon / 10_000;

  // 연간 기준 납부액 (1~4년차): 만원 단위 절사
  const annualBaseWon   = _floorToManwon(totalFlooredWon / INSTALLMENT_YEARS);
  const annualBaseMan   = annualBaseWon / 10_000;

  // 5년차 납부액: 잔여액 (만원 단위 이하 절사 오차 흡수)
  const sumYears1to4Won = annualBaseWon * (INSTALLMENT_YEARS - 1);
  const lastYearWon     = Math.max(0, totalFlooredWon - sumYears1to4Won);
  const lastYearMan     = lastYearWon / 10_000;

  // 반올림 조정값 (5년차와 균등분할 차이)
  const roundingDiffWon = lastYearWon - annualBaseWon;

  // 납부 일정 생성
  const schedule = [];
  let cumulativeWon = 0;

  for (let i = 0; i < INSTALLMENT_YEARS; i++) {
    const installmentNo = i + 1;
    const year          = startYear + i;
    const isLastYear    = (installmentNo === INSTALLMENT_YEARS);
    const amountWon     = isLastYear ? lastYearWon : annualBaseWon;
    const amountMan     = amountWon / 10_000;

    cumulativeWon += amountWon;

    // 납부기한: 해당 연도 5월 31일 (종합소득세 확정신고 기한)
    // 행사이익 발생 연도의 다음 해부터 납부가 시작되는 구조이므로,
    // startYear는 이미 신고·납부 연도 기준으로 입력됨
    const paymentDeadline = `${year}년 5월 31일까지`;

    schedule.push(Object.freeze({
      year,
      installmentNo,
      amountWon,
      amountMan,
      cumulativeWon,
      cumulativeMan: cumulativeWon / 10_000,
      isLastYear,
      paymentDeadline,
    }));
  }

  return Object.freeze({
    totalTaxWon:     totalFlooredWon,
    totalTaxMan:     totalMan,
    annualBaseWon,
    annualBaseMan,
    lastYearWon,
    lastYearMan,
    roundingDiffWon,
    startYear,
    endYear:         startYear + INSTALLMENT_YEARS - 1,
    schedule,
  });
}

// ─────────────────────────────────────────────
// 요건 검증 (Eligibility Validation)
// ─────────────────────────────────────────────

/**
 * 5년 분할납부 적용 가능 여부 확인
 *
 * 조세특례제한법 제16조의2 적용 요건:
 *   ① 중소기업기본법 §2 에 따른 중소기업 또는 중견기업이 부여한 스톡옵션
 *   ② 비상장 법인 (상장법인은 적용 불가)
 *   ③ 행사이익에 대한 근로소득세가 발생할 것
 *
 * 본 계산기는 사용자 자기 신고 기반이므로 ①②③ 모두 사용자 확인 필요.
 * 이 함수는 입력값 기반의 참고용 검증만 수행함.
 *
 * @param {object} params
 * @param {boolean} params.isListed           - 상장 여부 (true=상장)
 * @param {boolean} params.isSmallMediumCorp  - 중소·중견기업 여부
 * @param {number}  params.totalEarnedTaxWon  - 분할 대상 근로소득세 (원)
 * @param {number}  params.startYear          - 납부 시작 연도
 * @returns {{ eligible: boolean, conditionCode: string, conditionMessage: string }}
 */
function checkInstallmentEligibility({
  isListed,
  isSmallMediumCorp,
  totalEarnedTaxWon,
  startYear,
}) {
  if (!startYear || startYear < 2020) {
    return {
      eligible:         false,
      conditionCode:    ELIGIBILITY_CONDITION.INELIGIBLE_ZERO_START,
      conditionMessage: '납부 시작 연도를 입력해주세요.',
    };
  }

  if (totalEarnedTaxWon <= 0) {
    return {
      eligible:         false,
      conditionCode:    ELIGIBILITY_CONDITION.INELIGIBLE_NO_TAX,
      conditionMessage: '분할납부 대상 세액이 없습니다.',
    };
  }

  if (isListed) {
    return {
      eligible:         false,
      conditionCode:    ELIGIBILITY_CONDITION.INELIGIBLE_LISTED,
      conditionMessage: '상장법인은 5년 분할납부 특례 적용 대상이 아닙니다.',
    };
  }

  if (!isSmallMediumCorp) {
    return {
      eligible:         false,
      conditionCode:    ELIGIBILITY_CONDITION.INELIGIBLE_LARGE_CORP,
      conditionMessage: '중소기업 또는 중견기업이 아닌 법인의 스톡옵션에는 본 특례가 적용되지 않습니다.',
    };
  }

  return {
    eligible:         true,
    conditionCode:    ELIGIBILITY_CONDITION.ELIGIBLE,
    conditionMessage: '5년 분할납부 특례 적용 가능 (중소·중견기업 비상장 법인)',
  };
}

// ─────────────────────────────────────────────
// 통합 계산 (Combined Computation)
// ─────────────────────────────────────────────

/**
 * 분할납부 특례 전체 계산 (요건 검증 + 일정 산출)
 *
 * @param {object} params
 * @param {number}  params.totalEarnedTaxWon  - 분할 대상 근로소득세 합계 (원)
 *   주의: 근로소득세만 분할납부 대상이며, 양도소득세는 별도 납부
 * @param {number}  params.startYear          - 납부 시작 연도
 *   (스톡옵션 행사연도의 다음 해가 첫 번째 납부연도가 됨)
 *   예) 2026년 행사 → 2027년 5월 31일이 1차 납부기한
 * @param {boolean} [params.isListed=false]          - 상장 여부
 * @param {boolean} [params.isSmallMediumCorp=true]  - 중소·중견기업 여부
 *
 * @returns {{
 *   eligibility: object,
 *   schedule: InstallmentSchedule | null,
 *   summary: object,
 * }}
 */
function computeInstallmentPlan({
  totalEarnedTaxWon,
  startYear,
  isListed = false,
  isSmallMediumCorp = true,
}) {
  // 1. 요건 검증
  const eligibility = checkInstallmentEligibility({
    isListed,
    isSmallMediumCorp,
    totalEarnedTaxWon,
    startYear,
  });

  if (!eligibility.eligible) {
    return {
      eligibility,
      schedule: null,
      summary:  null,
    };
  }

  // 2. 분할납부 일정 계산
  const schedule = computeInstallmentSchedule(totalEarnedTaxWon, startYear);

  // 3. 요약 정보 생성
  const summary = Object.freeze({
    totalTaxMan:    schedule.totalTaxMan,
    annualBaseMan:  schedule.annualBaseMan,
    lastYearMan:    schedule.lastYearMan,
    startYear:      schedule.startYear,
    endYear:        schedule.endYear,
    isEven:         schedule.roundingDiffWon === 0,
    roundingNote:   schedule.roundingDiffWon !== 0
      ? `5년차 납부액이 1~4년차보다 ${Math.abs(schedule.roundingDiffWon / 10_000)}만원 ${schedule.roundingDiffWon > 0 ? '많음' : '적음'} (만원 단위 절사 처리)`
      : '5개년 균등 분할 (차이 없음)',
    legalBasis: '조세특례제한법 제16조의2, 동법 시행령 제14조의2',
  });

  return { eligibility, schedule, summary };
}

// ─────────────────────────────────────────────
// 포맷팅 유틸리티 (Formatting Utilities)
// ─────────────────────────────────────────────

/**
 * 분할납부 일정을 HTML 테이블 행으로 렌더링
 *
 * @param {InstallmentEntry[]} scheduleEntries - schedule 배열
 * @param {function} formatManFn - 만원 포맷 함수 (예: n => n.toLocaleString('ko-KR') + '만원')
 * @returns {string} HTML string of <tr> rows
 */
function renderInstallmentTableRows(scheduleEntries, formatManFn) {
  return scheduleEntries.map(entry => {
    const noteHtml = entry.isLastYear && entry.amountMan !== scheduleEntries[0].amountMan
      ? ' <span style="color:#d97706;font-size:0.75rem;">(잔여)</span>'
      : '';
    return `<tr>
      <td style="text-align:center;font-weight:500;">${entry.installmentNo}차 (${entry.year}년)</td>
      <td style="text-align:right;">${formatManFn(entry.amountMan)}${noteHtml}</td>
      <td style="text-align:right;color:#6b7280;font-size:0.82rem;">${formatManFn(entry.cumulativeMan)}</td>
      <td style="text-align:center;font-size:0.78rem;color:#6b7280;">${entry.paymentDeadline}</td>
    </tr>`;
  }).join('');
}

// ─────────────────────────────────────────────
// Public API Export
// ─────────────────────────────────────────────

window.InstallmentCalculator = Object.freeze({
  // 상수
  INSTALLMENT_YEARS,
  ELIGIBILITY_CONDITION,

  // 핵심 계산
  computeInstallmentSchedule,
  computeInstallmentPlan,

  // 요건 검증
  checkInstallmentEligibility,

  // 렌더링 유틸리티
  renderInstallmentTableRows,
});
