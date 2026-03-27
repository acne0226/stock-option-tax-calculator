/**
 * capital-gains-calculator.js
 * 주식 양도소득세 계산 모듈 (Capital Gains Tax on Share Disposal)
 *
 * 2026년 국세청 세율 기준 (Based on National Tax Service 2026 rates)
 * 소득세법 제94조, 제96조, 제104조, 조세특례제한법 제14조
 *
 * 계산 구조:
 *   양도차익 = 양도가액 - 취득가액 - 필요경비
 *   과세표준 = 양도차익 - 기본공제(250만원)
 *   산출세액 = 과세표준 × 세율 (누진세율 또는 단일세율)
 *   납부세액 = 산출세액 + 지방소득세 (산출세액의 10%)
 */

'use strict';

// ─────────────────────────────────────────────
// 2026년 세율 상수 (Hardcoded 2026 NTS Tax Rates)
// ─────────────────────────────────────────────

/**
 * 주식 유형 분류 (Share Classification)
 * 소득세법 시행령 제157조, 제167조의 8
 */
const SHARE_TYPE = Object.freeze({
  /** 중소기업 비상장주식 소액주주 (SME unlisted, small shareholder) */
  SME_UNLISTED_MINOR: 'SME_UNLISTED_MINOR',
  /** 중소기업 비상장주식 대주주 (SME unlisted, major shareholder) */
  SME_UNLISTED_MAJOR: 'SME_UNLISTED_MAJOR',
  /** 일반 비상장주식 소액주주 (General unlisted, small shareholder) */
  GENERAL_UNLISTED_MINOR: 'GENERAL_UNLISTED_MINOR',
  /** 일반 비상장주식 대주주 (General unlisted, major shareholder) */
  GENERAL_UNLISTED_MAJOR: 'GENERAL_UNLISTED_MAJOR',
  /** 상장주식 소액주주 (Listed, small shareholder) */
  LISTED_MINOR: 'LISTED_MINOR',
  /** 상장주식 대주주 (Listed, major shareholder) */
  LISTED_MAJOR: 'LISTED_MAJOR',
  /** 벤처기업 주식 (Venture enterprise shares) */
  VENTURE: 'VENTURE',
});

/**
 * 양도소득 기본공제 (Annual basic deduction for capital gains)
 * 소득세법 제103조 제1항 - 연간 250만원
 */
const CAPITAL_GAINS_BASIC_DEDUCTION = 2_500_000; // 250만원

/**
 * 지방소득세율 (Local income tax rate)
 * 지방세법 제91조 - 소득세의 10%
 */
const LOCAL_TAX_RATE = 0.10;

/**
 * 주식 양도소득세 세율 테이블 (Capital Gains Tax Rate Table for Shares)
 * 소득세법 제104조 제1항 (2026년 기준)
 *
 * 구조: { 세율(rate), 누진과세여부(progressive), 구간(brackets) }
 *
 * 누진 구조 (비상장 일반 / 대주주):
 *   과세표준 3억원 이하: 20%
 *   과세표준 3억원 초과: 25%
 */
const CAPITAL_GAINS_TAX_RATES = Object.freeze({
  [SHARE_TYPE.SME_UNLISTED_MINOR]: {
    label: '중소기업 비상장 소액주주',
    progressive: false,
    rate: 0.10,           // 10% 단일세율
    brackets: null,
  },
  [SHARE_TYPE.SME_UNLISTED_MAJOR]: {
    label: '중소기업 비상장 대주주',
    progressive: true,
    rate: null,
    brackets: [
      { upTo: 300_000_000, rate: 0.20 }, // 3억원 이하 20%
      { upTo: Infinity,    rate: 0.25 }, // 3억원 초과 25%
    ],
  },
  [SHARE_TYPE.GENERAL_UNLISTED_MINOR]: {
    label: '일반 비상장 소액주주',
    progressive: true,
    rate: null,
    brackets: [
      { upTo: 300_000_000, rate: 0.20 }, // 3억원 이하 20%
      { upTo: Infinity,    rate: 0.25 }, // 3억원 초과 25%
    ],
  },
  [SHARE_TYPE.GENERAL_UNLISTED_MAJOR]: {
    label: '일반 비상장 대주주',
    progressive: true,
    rate: null,
    brackets: [
      { upTo: 300_000_000, rate: 0.20 }, // 3억원 이하 20%
      { upTo: Infinity,    rate: 0.25 }, // 3억원 초과 25%
    ],
  },
  [SHARE_TYPE.LISTED_MINOR]: {
    label: '상장주식 소액주주',
    progressive: false,
    rate: 0.00,           // 비과세 (금융투자소득세 폐지로 2026년 비과세 유지)
    brackets: null,
    exempt: true,
  },
  [SHARE_TYPE.LISTED_MAJOR]: {
    label: '상장주식 대주주',
    progressive: true,
    rate: null,
    brackets: [
      { upTo: 300_000_000, rate: 0.20 }, // 3억원 이하 20%
      { upTo: Infinity,    rate: 0.25 }, // 3억원 초과 25%
    ],
  },
  [SHARE_TYPE.VENTURE]: {
    label: '벤처기업 주식 (비상장)',
    progressive: true,
    rate: null,
    brackets: [
      { upTo: 300_000_000, rate: 0.20 }, // 3억원 이하 20%
      { upTo: Infinity,    rate: 0.25 }, // 3억원 초과 25%
    ],
  },
});

// ─────────────────────────────────────────────
// 핵심 계산 함수 (Core Calculation Functions)
// ─────────────────────────────────────────────

/**
 * 누진세율 적용 세액 계산 (Progressive tax with brackets)
 *
 * @param {number} taxableBase - 과세표준 (원)
 * @param {Array}  brackets    - 세율 구간 배열 [{ upTo, rate }, ...]
 * @returns {number} 산출세액 (원, 만원 미만 절사 전)
 */
function _calcProgressiveTax(taxableBase, brackets) {
  if (taxableBase <= 0) return 0;

  let tax = 0;
  let remaining = taxableBase;
  let prevLimit = 0;

  for (const bracket of brackets) {
    const bandSize = Math.min(remaining, bracket.upTo - prevLimit);
    if (bandSize <= 0) break;
    tax += bandSize * bracket.rate;
    remaining -= bandSize;
    prevLimit = bracket.upTo;
    if (remaining <= 0) break;
  }

  return tax;
}

/**
 * 양도차익 계산 (Capital gain computation)
 * 양도차익 = 양도가액 − 취득가액 − 필요경비
 *
 * @param {number} disposalPrice     - 양도가액 (원): 주식 처분 시 실제 매도금액
 * @param {number} acquisitionCost   - 취득가액 (원): 스톡옵션 행사 시 취득 원가
 *   - 근로소득 과세 방식: 행사 당시 시가 (FMV at exercise)
 *   - 벤처 과세이연 방식: 행사가격 (exercise price)
 * @param {number} [transactionCosts=0] - 필요경비 (원): 증권거래세, 수수료 등
 * @returns {number} 양도차익 (원)
 */
function computeCapitalGain(disposalPrice, acquisitionCost, transactionCosts = 0) {
  if (typeof disposalPrice !== 'number' || disposalPrice < 0) {
    throw new Error('양도가액은 0 이상의 숫자여야 합니다.');
  }
  if (typeof acquisitionCost !== 'number' || acquisitionCost < 0) {
    throw new Error('취득가액은 0 이상의 숫자여야 합니다.');
  }
  if (typeof transactionCosts !== 'number' || transactionCosts < 0) {
    throw new Error('필요경비는 0 이상의 숫자여야 합니다.');
  }

  return disposalPrice - acquisitionCost - transactionCosts;
}

/**
 * 양도소득 과세표준 계산 (Taxable base after basic deduction)
 *
 * @param {number} capitalGain        - 양도차익 (원)
 * @param {number} [usedDeduction=0]  - 해당 과세연도에 이미 사용된 기본공제액 (원)
 *   (동일 연도 다른 양도소득에 250만원을 이미 공제한 경우 0으로 입력)
 * @returns {{ taxableBase: number, deductionUsed: number }}
 */
function computeTaxableBase(capitalGain, usedDeduction = 0) {
  if (capitalGain <= 0) {
    return { taxableBase: 0, deductionUsed: 0 };
  }

  const remainingDeduction = Math.max(0, CAPITAL_GAINS_BASIC_DEDUCTION - usedDeduction);
  const deductionUsed = Math.min(capitalGain, remainingDeduction);
  const taxableBase = Math.max(0, capitalGain - deductionUsed);

  return { taxableBase, deductionUsed };
}

/**
 * 주식 양도소득세 산출 (Capital gains tax computation — main function)
 *
 * @param {object} params
 * @param {number} params.disposalPrice       - 양도가액 (원)
 * @param {number} params.acquisitionCost     - 취득가액 (원)
 * @param {number} [params.transactionCosts]  - 필요경비 (원, 기본값 0)
 * @param {string} params.shareType           - 주식 유형 (SHARE_TYPE 상수)
 * @param {number} [params.usedDeduction]     - 기 사용 기본공제액 (원, 기본값 0)
 *
 * @returns {CapitalGainsTaxResult}
 *
 * @typedef {object} CapitalGainsTaxResult
 * @property {number} disposalPrice         - 양도가액
 * @property {number} acquisitionCost       - 취득가액
 * @property {number} transactionCosts      - 필요경비
 * @property {number} capitalGain           - 양도차익
 * @property {number} basicDeduction        - 기본공제액 (실제 공제된 금액)
 * @property {number} taxableBase           - 과세표준
 * @property {string} shareType             - 주식 유형 코드
 * @property {string} shareTypeLabel        - 주식 유형 명칭
 * @property {number} appliedRate           - 실효세율 (단일세율의 경우)
 * @property {number} incomeTax             - 양도소득세 (원)
 * @property {number} localTax              - 지방소득세 (원)
 * @property {number} totalTax              - 총 세액 (양도소득세 + 지방소득세)
 * @property {boolean} isExempt             - 비과세 여부
 * @property {string} exemptReason          - 비과세 사유 (해당 시)
 */
function computeCapitalGainsTax({
  disposalPrice,
  acquisitionCost,
  transactionCosts = 0,
  shareType,
  usedDeduction = 0,
}) {
  // ── 유효성 검사 ──────────────────────────────
  if (!CAPITAL_GAINS_TAX_RATES[shareType]) {
    throw new Error(`유효하지 않은 주식 유형입니다: ${shareType}`);
  }

  const rateConfig = CAPITAL_GAINS_TAX_RATES[shareType];

  // ── 양도차익 계산 ────────────────────────────
  const capitalGain = computeCapitalGain(disposalPrice, acquisitionCost, transactionCosts);

  // ── 손실 또는 비과세 처리 ─────────────────────
  if (capitalGain <= 0) {
    return _buildResult({
      disposalPrice, acquisitionCost, transactionCosts, capitalGain,
      basicDeduction: 0, taxableBase: 0,
      shareType, shareTypeLabel: rateConfig.label,
      appliedRate: 0, incomeTax: 0, localTax: 0, totalTax: 0,
      isExempt: true,
      exemptReason: capitalGain < 0 ? '양도손실 (손실 발생)' : '양도차익 없음',
    });
  }

  if (rateConfig.exempt) {
    return _buildResult({
      disposalPrice, acquisitionCost, transactionCosts, capitalGain,
      basicDeduction: 0, taxableBase: 0,
      shareType, shareTypeLabel: rateConfig.label,
      appliedRate: 0, incomeTax: 0, localTax: 0, totalTax: 0,
      isExempt: true,
      exemptReason: '상장주식 소액주주 비과세 (소득세법 제94조 제1항 제3호)',
    });
  }

  // ── 과세표준 계산 ────────────────────────────
  const { taxableBase, deductionUsed } = computeTaxableBase(capitalGain, usedDeduction);

  if (taxableBase <= 0) {
    return _buildResult({
      disposalPrice, acquisitionCost, transactionCosts, capitalGain,
      basicDeduction: deductionUsed, taxableBase: 0,
      shareType, shareTypeLabel: rateConfig.label,
      appliedRate: 0, incomeTax: 0, localTax: 0, totalTax: 0,
      isExempt: true,
      exemptReason: '기본공제 적용으로 과세표준 없음',
    });
  }

  // ── 세액 계산 ────────────────────────────────
  let incomeTax;
  let appliedRate;

  if (rateConfig.progressive) {
    incomeTax = _calcProgressiveTax(taxableBase, rateConfig.brackets);
    // 실효세율 (산출세액 / 과세표준)
    appliedRate = taxableBase > 0 ? incomeTax / taxableBase : 0;
  } else {
    appliedRate = rateConfig.rate;
    incomeTax = taxableBase * appliedRate;
  }

  // ── 만원 미만 절사 (truncate to 만원) ──────────
  incomeTax = Math.floor(incomeTax / 10_000) * 10_000;

  const localTax = Math.floor((incomeTax * LOCAL_TAX_RATE) / 10_000) * 10_000;
  const totalTax = incomeTax + localTax;

  return _buildResult({
    disposalPrice, acquisitionCost, transactionCosts, capitalGain,
    basicDeduction: deductionUsed, taxableBase,
    shareType, shareTypeLabel: rateConfig.label,
    appliedRate, incomeTax, localTax, totalTax,
    isExempt: false,
    exemptReason: '',
  });
}

/** @private Result object factory */
function _buildResult(fields) {
  return Object.freeze({ ...fields });
}

// ─────────────────────────────────────────────
// 복수 거래 합산 계산 (Multiple Disposal Aggregation)
// ─────────────────────────────────────────────

/**
 * 동일 과세연도 복수 주식 양도 합산 계산
 * (Multiple share disposals in the same tax year)
 *
 * 기본공제 250만원은 과세연도 합산 기준으로 1회 적용
 *
 * @param {Array<object>} disposals - 각 양도 건별 파라미터 배열
 *   각 항목은 computeCapitalGainsTax의 params와 동일 구조
 * @returns {{
 *   disposalResults: CapitalGainsTaxResult[],
 *   summary: {
 *     totalCapitalGain: number,
 *     totalBasicDeduction: number,
 *     totalTaxableBase: number,
 *     totalIncomeTax: number,
 *     totalLocalTax: number,
 *     totalTax: number,
 *   }
 * }}
 */
function computeMultipleDisposals(disposals) {
  if (!Array.isArray(disposals) || disposals.length === 0) {
    throw new Error('양도 건별 목록을 배열로 입력하세요.');
  }

  const results = [];
  let cumulativeDeductionUsed = 0;
  let totalCapitalGain = 0;
  let totalIncomeTax = 0;
  let totalLocalTax = 0;
  let totalBasicDeduction = 0;
  let totalTaxableBase = 0;

  for (const disposal of disposals) {
    const result = computeCapitalGainsTax({
      ...disposal,
      usedDeduction: cumulativeDeductionUsed,
    });
    results.push(result);

    if (!result.isExempt) {
      cumulativeDeductionUsed += result.basicDeduction;
    }

    totalCapitalGain += result.capitalGain;
    totalBasicDeduction += result.basicDeduction;
    totalTaxableBase += result.taxableBase;
    totalIncomeTax += result.incomeTax;
    totalLocalTax += result.localTax;
  }

  return {
    disposalResults: results,
    summary: Object.freeze({
      totalCapitalGain,
      totalBasicDeduction,
      totalTaxableBase,
      totalIncomeTax,
      totalLocalTax,
      totalTax: totalIncomeTax + totalLocalTax,
    }),
  };
}

// ─────────────────────────────────────────────
// 스톡옵션 취득가액 결정 로직
// (Acquisition Cost Determination for Stock Options)
// ─────────────────────────────────────────────

/**
 * 스톡옵션 행사에 따른 주식 취득가액 결정
 * (Determine acquisition cost based on stock option exercise method)
 *
 * 소득세법 제97조의 2:
 *   ① 근로소득 과세 방식: 취득가액 = 행사 당시 시가 (FMV at exercise)
 *      → 양도소득세 과세표준 = 양도가액 - 시가 기준 취득가액
 *   ② 벤처기업 과세이연/분할납부: 취득가액 = 행사가격 (exercise price)
 *      → 양도소득세 과세표준 = 양도가액 - 행사가격
 *
 * @param {object} params
 * @param {number} params.exercisePrice        - 행사가격 (원/주)
 * @param {number} params.fmvAtExercise        - 행사 당시 시가 (원/주)
 * @param {number} params.numberOfShares       - 행사 주식 수
 * @param {'EARNED_INCOME'|'VENTURE_DEFERRED'} params.taxTreatmentMethod
 *   - 'EARNED_INCOME'      : 행사 시 근로소득 과세 (일반 방식)
 *   - 'VENTURE_DEFERRED'   : 벤처기업 과세이연 / 분할납부
 * @returns {{ acquisitionCostPerShare: number, totalAcquisitionCost: number, method: string }}
 */
function determineAcquisitionCost({
  exercisePrice,
  fmvAtExercise,
  numberOfShares,
  taxTreatmentMethod,
}) {
  if (numberOfShares <= 0) {
    throw new Error('행사 주식 수는 0보다 커야 합니다.');
  }

  let acquisitionCostPerShare;
  let method;

  if (taxTreatmentMethod === 'EARNED_INCOME') {
    // 근로소득 과세 방식: 취득가액 = 행사 당시 시가
    acquisitionCostPerShare = fmvAtExercise;
    method = '근로소득 과세 방식 (취득가액 = 행사 당시 시가)';
  } else if (taxTreatmentMethod === 'VENTURE_DEFERRED') {
    // 벤처 과세이연 방식: 취득가액 = 행사가격
    acquisitionCostPerShare = exercisePrice;
    method = '벤처기업 과세이연 방식 (취득가액 = 행사가격)';
  } else {
    throw new Error(`유효하지 않은 과세 방식입니다: ${taxTreatmentMethod}`);
  }

  return {
    acquisitionCostPerShare,
    totalAcquisitionCost: acquisitionCostPerShare * numberOfShares,
    method,
  };
}

// ─────────────────────────────────────────────
// 완전한 스톡옵션 양도소득 계산 (Full Pipeline)
// ─────────────────────────────────────────────

/**
 * 스톡옵션 행사 후 주식 양도에 따른 양도소득세 전체 계산
 *
 * @param {object} params
 * @param {number} params.exercisePrice        - 행사가격 (원/주)
 * @param {number} params.fmvAtExercise        - 행사 당시 시가 (원/주)
 * @param {number} params.disposalPricePerShare - 양도가액 (원/주)
 * @param {number} params.numberOfShares       - 주식 수
 * @param {number} [params.transactionCosts]   - 필요경비 합계 (원)
 * @param {string} params.shareType            - 주식 유형 (SHARE_TYPE 상수)
 * @param {'EARNED_INCOME'|'VENTURE_DEFERRED'} params.taxTreatmentMethod
 * @param {number} [params.usedDeduction]      - 기 사용 기본공제액
 *
 * @returns {{
 *   acquisitionInfo: object,
 *   taxResult: CapitalGainsTaxResult,
 * }}
 */
function computeStockOptionCapitalGainsTax({
  exercisePrice,
  fmvAtExercise,
  disposalPricePerShare,
  numberOfShares,
  transactionCosts = 0,
  shareType,
  taxTreatmentMethod,
  usedDeduction = 0,
}) {
  // 1. 취득가액 결정
  const acquisitionInfo = determineAcquisitionCost({
    exercisePrice,
    fmvAtExercise,
    numberOfShares,
    taxTreatmentMethod,
  });

  // 2. 양도가액 계산
  const disposalPrice = disposalPricePerShare * numberOfShares;

  // 3. 양도소득세 계산
  const taxResult = computeCapitalGainsTax({
    disposalPrice,
    acquisitionCost: acquisitionInfo.totalAcquisitionCost,
    transactionCosts,
    shareType,
    usedDeduction,
  });

  return { acquisitionInfo, taxResult };
}

// ─────────────────────────────────────────────
// 유틸리티 (Utility)
// ─────────────────────────────────────────────

/**
 * 원화 포맷팅 (Format number as Korean won)
 * @param {number} amount
 * @returns {string}
 */
function formatKRW(amount) {
  if (typeof amount !== 'number') return '—';
  return amount.toLocaleString('ko-KR') + '원';
}

/**
 * 만원 단위 포맷팅
 * @param {number} amount
 * @returns {string}
 */
function formatManwon(amount) {
  if (typeof amount !== 'number') return '—';
  const manwon = Math.round(amount / 10_000);
  return manwon.toLocaleString('ko-KR') + '만원';
}

/**
 * 세율 퍼센트 포맷팅
 * @param {number} rate - 0.0 ~ 1.0
 * @returns {string}
 */
function formatRate(rate) {
  return (rate * 100).toFixed(1) + '%';
}

// ─────────────────────────────────────────────
// Public API Export
// ─────────────────────────────────────────────

window.CapitalGainsCalculator = Object.freeze({
  // 상수
  SHARE_TYPE,
  CAPITAL_GAINS_TAX_RATES,
  CAPITAL_GAINS_BASIC_DEDUCTION,
  LOCAL_TAX_RATE,

  // 핵심 계산
  computeCapitalGain,
  computeTaxableBase,
  computeCapitalGainsTax,
  computeMultipleDisposals,

  // 스톡옵션 전용
  determineAcquisitionCost,
  computeStockOptionCapitalGainsTax,

  // 유틸리티
  formatKRW,
  formatManwon,
  formatRate,
});
