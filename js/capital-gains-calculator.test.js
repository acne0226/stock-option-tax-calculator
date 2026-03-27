/**
 * capital-gains-calculator.test.js
 * 양도소득세 계산 모듈 단위 테스트
 *
 * Node.js 환경에서 실행:
 *   node js/capital-gains-calculator.test.js
 *
 * 테스트 케이스는 국세청 2026년 예규 및 세법 해석례를 기반으로 작성
 */

'use strict';

// ─── Node.js 환경에서 window 모의 (mock window for test) ─────────────────────
if (typeof window === 'undefined') {
  global.window = {};
}

// 모듈 로드
require('./capital-gains-calculator.js');

const {
  SHARE_TYPE,
  CAPITAL_GAINS_BASIC_DEDUCTION,
  computeCapitalGain,
  computeTaxableBase,
  computeCapitalGainsTax,
  computeMultipleDisposals,
  determineAcquisitionCost,
  computeStockOptionCapitalGainsTax,
} = window.CapitalGainsCalculator;

// ─── 간단한 테스트 러너 ───────────────────────────────────────────────────────
let passed = 0;
let failed = 0;

function test(description, fn) {
  try {
    fn();
    console.log(`  ✅ ${description}`);
    passed++;
  } catch (err) {
    console.error(`  ❌ ${description}`);
    console.error(`     → ${err.message}`);
    failed++;
  }
}

function assertEqual(actual, expected, msg = '') {
  if (actual !== expected) {
    throw new Error(`Expected ${expected}, got ${actual}. ${msg}`);
  }
}

function assertNear(actual, expected, tolerance = 10_000, msg = '') {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(`Expected ~${expected} (±${tolerance}), got ${actual}. ${msg}`);
  }
}

function assertThrows(fn, msgPart) {
  try {
    fn();
    throw new Error('Expected an error to be thrown, but none was.');
  } catch (err) {
    if (msgPart && !err.message.includes(msgPart)) {
      throw new Error(`Expected error containing "${msgPart}", got: "${err.message}"`);
    }
  }
}

// ─── 테스트 시작 ──────────────────────────────────────────────────────────────

console.log('\n══════════════════════════════════════════════════');
console.log('  양도소득세 계산 모듈 테스트');
console.log('══════════════════════════════════════════════════\n');

// ──────────────────────────────────────────────────────────────────────────────
console.log('① computeCapitalGain — 양도차익 계산');
// ──────────────────────────────────────────────────────────────────────────────

test('양도가액 > 취득가액: 양도차익 발생', () => {
  const gain = computeCapitalGain(50_000_000, 20_000_000);
  assertEqual(gain, 30_000_000, '양도차익 3천만원 기대');
});

test('양도가액 < 취득가액: 양도손실 발생 (음수)', () => {
  const gain = computeCapitalGain(10_000_000, 30_000_000);
  assertEqual(gain, -20_000_000, '양도손실 2천만원 기대');
});

test('필요경비 공제 반영', () => {
  const gain = computeCapitalGain(50_000_000, 20_000_000, 500_000);
  assertEqual(gain, 29_500_000, '필요경비 50만원 공제 후 2,950만원 기대');
});

test('양도가액 = 취득가액: 양도차익 0', () => {
  const gain = computeCapitalGain(20_000_000, 20_000_000);
  assertEqual(gain, 0);
});

test('음수 입력 시 오류 발생', () => {
  assertThrows(() => computeCapitalGain(-1, 1000), '양도가액');
});

// ──────────────────────────────────────────────────────────────────────────────
console.log('\n② computeTaxableBase — 과세표준 계산');
// ──────────────────────────────────────────────────────────────────────────────

test('기본공제 250만원 전액 공제', () => {
  const { taxableBase, deductionUsed } = computeTaxableBase(10_000_000);
  assertEqual(taxableBase, 10_000_000 - CAPITAL_GAINS_BASIC_DEDUCTION);
  assertEqual(deductionUsed, CAPITAL_GAINS_BASIC_DEDUCTION);
});

test('양도차익이 기본공제 이하: 과세표준 0', () => {
  const { taxableBase, deductionUsed } = computeTaxableBase(1_000_000);
  assertEqual(taxableBase, 0);
  assertEqual(deductionUsed, 1_000_000, '공제액 = 양도차익');
});

test('기본공제 이미 사용된 경우 잔여공제만 적용', () => {
  // 이미 200만원 공제 사용 → 잔여 50만원만 공제 가능
  const { taxableBase, deductionUsed } = computeTaxableBase(5_000_000, 2_000_000);
  assertEqual(deductionUsed, 500_000, '잔여 공제 50만원');
  assertEqual(taxableBase, 4_500_000, '4,500만원 과세');
});

test('기본공제 전액 사용된 경우 추가 공제 없음', () => {
  const { taxableBase, deductionUsed } = computeTaxableBase(5_000_000, 2_500_000);
  assertEqual(deductionUsed, 0);
  assertEqual(taxableBase, 5_000_000);
});

test('양도차익 0 이하: 공제 없음', () => {
  const { taxableBase, deductionUsed } = computeTaxableBase(0);
  assertEqual(taxableBase, 0);
  assertEqual(deductionUsed, 0);
});

// ──────────────────────────────────────────────────────────────────────────────
console.log('\n③ computeCapitalGainsTax — 세율 적용 세액 계산');
// ──────────────────────────────────────────────────────────────────────────────

test('중소기업 비상장 소액주주: 10% 단일세율', () => {
  // 양도차익 1,000만원 → 과세표준 750만원 → 세액 75만원
  // 만원 미만 절사: 750,000원
  const result = computeCapitalGainsTax({
    disposalPrice: 30_000_000,
    acquisitionCost: 20_000_000,
    shareType: SHARE_TYPE.SME_UNLISTED_MINOR,
  });
  assertEqual(result.capitalGain, 10_000_000);
  assertEqual(result.taxableBase, 7_500_000);
  assertEqual(result.incomeTax, 750_000, '75만원 산출세액');
  assertEqual(result.localTax, 70_000, '7만원 지방소득세 (만원 절사)');
  assertEqual(result.totalTax, 820_000);
  assertEqual(result.isExempt, false);
});

test('일반 비상장 소액주주: 3억 이하 20% 세율', () => {
  // 양도차익 1억원 → 과세표준 97,500,000원 → 세액 19,500,000원
  const result = computeCapitalGainsTax({
    disposalPrice: 200_000_000,
    acquisitionCost: 100_000_000,
    shareType: SHARE_TYPE.GENERAL_UNLISTED_MINOR,
  });
  assertEqual(result.capitalGain, 100_000_000);
  assertEqual(result.taxableBase, 97_500_000);
  assertNear(result.incomeTax, 19_500_000, 10_000);
  assertEqual(result.isExempt, false);
});

test('비상장 주식 3억 초과 누진세율 적용', () => {
  // 양도차익 5억원 → 과세표준 497,500,000원
  // 3억원 × 20% + 197,500,000 × 25% = 60,000,000 + 49,375,000 = 109,375,000
  // 만원 절사 → 109,370,000
  const result = computeCapitalGainsTax({
    disposalPrice: 700_000_000,
    acquisitionCost: 200_000_000,
    shareType: SHARE_TYPE.GENERAL_UNLISTED_MINOR,
  });
  assertEqual(result.capitalGain, 500_000_000);
  assertNear(result.incomeTax, 109_370_000, 10_000, '3억 초과 누진세율');
});

test('상장주식 소액주주: 비과세', () => {
  const result = computeCapitalGainsTax({
    disposalPrice: 100_000_000,
    acquisitionCost: 50_000_000,
    shareType: SHARE_TYPE.LISTED_MINOR,
  });
  assertEqual(result.totalTax, 0);
  assertEqual(result.isExempt, true);
});

test('양도손실: 세액 0, isExempt=true, 손실사유 표시', () => {
  const result = computeCapitalGainsTax({
    disposalPrice: 10_000_000,
    acquisitionCost: 20_000_000,
    shareType: SHARE_TYPE.GENERAL_UNLISTED_MINOR,
  });
  assertEqual(result.capitalGain, -10_000_000);
  assertEqual(result.totalTax, 0);
  assertEqual(result.isExempt, true);
});

test('유효하지 않은 주식 유형: 오류 발생', () => {
  assertThrows(
    () => computeCapitalGainsTax({ disposalPrice: 1e7, acquisitionCost: 5e6, shareType: 'INVALID' }),
    '유효하지 않은 주식 유형'
  );
});

// ──────────────────────────────────────────────────────────────────────────────
console.log('\n④ computeMultipleDisposals — 복수 거래 합산');
// ──────────────────────────────────────────────────────────────────────────────

test('2건 양도 합산: 기본공제 1회만 적용', () => {
  const { disposalResults, summary } = computeMultipleDisposals([
    {
      disposalPrice: 20_000_000,
      acquisitionCost: 10_000_000,
      shareType: SHARE_TYPE.GENERAL_UNLISTED_MINOR,
    },
    {
      disposalPrice: 20_000_000,
      acquisitionCost: 10_000_000,
      shareType: SHARE_TYPE.GENERAL_UNLISTED_MINOR,
    },
  ]);

  // 1건: 양도차익 1천만, 공제 250만 → 과세표준 750만 → 세액 150만
  // 2건: 양도차익 1천만, 공제 0 (이미 250만 소진) → 과세표준 1천만 → 세액 200만
  assertNear(summary.totalCapitalGain, 20_000_000, 0);
  assertEqual(summary.totalBasicDeduction, CAPITAL_GAINS_BASIC_DEDUCTION, '기본공제 총액 250만원');
  assertNear(summary.totalIncomeTax, 3_500_000, 50_000, '합산 세액 약 350만원');
});

test('빈 배열 입력: 오류 발생', () => {
  assertThrows(() => computeMultipleDisposals([]), '배열로 입력');
});

// ──────────────────────────────────────────────────────────────────────────────
console.log('\n⑤ determineAcquisitionCost — 취득가액 결정');
// ──────────────────────────────────────────────────────────────────────────────

test('근로소득 과세 방식: 취득가액 = 시가', () => {
  const info = determineAcquisitionCost({
    exercisePrice: 10_000,
    fmvAtExercise: 50_000,
    numberOfShares: 1000,
    taxTreatmentMethod: 'EARNED_INCOME',
  });
  assertEqual(info.acquisitionCostPerShare, 50_000, '시가 기준');
  assertEqual(info.totalAcquisitionCost, 50_000_000, '총 취득가액 5천만원');
});

test('벤처 과세이연 방식: 취득가액 = 행사가격', () => {
  const info = determineAcquisitionCost({
    exercisePrice: 10_000,
    fmvAtExercise: 50_000,
    numberOfShares: 1000,
    taxTreatmentMethod: 'VENTURE_DEFERRED',
  });
  assertEqual(info.acquisitionCostPerShare, 10_000, '행사가격 기준');
  assertEqual(info.totalAcquisitionCost, 10_000_000, '총 취득가액 1천만원');
});

test('주식수 0 입력: 오류 발생', () => {
  assertThrows(
    () => determineAcquisitionCost({ exercisePrice: 1e4, fmvAtExercise: 5e4, numberOfShares: 0, taxTreatmentMethod: 'EARNED_INCOME' }),
    '0보다 커야'
  );
});

// ──────────────────────────────────────────────────────────────────────────────
console.log('\n⑥ computeStockOptionCapitalGainsTax — 스톡옵션 전체 파이프라인');
// ──────────────────────────────────────────────────────────────────────────────

test('벤처 방식: 취득가액=행사가격, 더 많은 양도차익 → 더 많은 세액', () => {
  // 행사가격 1만원, 시가 5만원, 양도 10만원, 1000주
  // 근로소득 방식: 취득가액 5천만 → 양도차익 5천만 (=1억 - 5천만)
  // 벤처 방식:     취득가액 1천만 → 양도차익 9천만 (=1억 - 1천만)

  const earnedIncomeResult = computeStockOptionCapitalGainsTax({
    exercisePrice: 10_000,
    fmvAtExercise: 50_000,
    disposalPricePerShare: 100_000,
    numberOfShares: 1000,
    shareType: SHARE_TYPE.GENERAL_UNLISTED_MINOR,
    taxTreatmentMethod: 'EARNED_INCOME',
  });

  const ventureResult = computeStockOptionCapitalGainsTax({
    exercisePrice: 10_000,
    fmvAtExercise: 50_000,
    disposalPricePerShare: 100_000,
    numberOfShares: 1000,
    shareType: SHARE_TYPE.VENTURE,
    taxTreatmentMethod: 'VENTURE_DEFERRED',
  });

  assertEqual(earnedIncomeResult.taxResult.capitalGain, 50_000_000, '근로소득 방식 양도차익 5천만');
  assertEqual(ventureResult.taxResult.capitalGain, 90_000_000, '벤처 방식 양도차익 9천만');

  if (ventureResult.taxResult.totalTax <= earnedIncomeResult.taxResult.totalTax) {
    throw new Error('벤처 방식의 양도소득세가 더 높아야 합니다.');
  }
});

test('비상장 주식 정확한 세액 검증 (NTS 예시 기준)', () => {
  // 행사가격: 주당 5,000원, 행사 당시 시가: 30,000원
  // 양도가격: 50,000원, 주식 수: 10,000주
  // 과세방식: 근로소득 과세 (취득가액 = 시가 30,000원)
  // 양도가액: 500,000,000원
  // 취득가액: 300,000,000원
  // 양도차익: 200,000,000원
  // 기본공제: 2,500,000원
  // 과세표준: 197,500,000원
  // 세액(20%): 39,500,000원 → 만원 절사: 39,500,000
  // 지방소득세(10%): 3,950,000원 → 만원 절사: 3,950,000
  // 합계: 43,450,000원

  const { taxResult } = computeStockOptionCapitalGainsTax({
    exercisePrice: 5_000,
    fmvAtExercise: 30_000,
    disposalPricePerShare: 50_000,
    numberOfShares: 10_000,
    shareType: SHARE_TYPE.GENERAL_UNLISTED_MINOR,
    taxTreatmentMethod: 'EARNED_INCOME',
  });

  assertNear(taxResult.capitalGain, 200_000_000, 0, '양도차익 2억원');
  assertNear(taxResult.taxableBase, 197_500_000, 0, '과세표준 1억9750만원');
  assertNear(taxResult.incomeTax, 39_500_000, 10_000, '양도소득세 약 3,950만원');
  assertNear(taxResult.totalTax, 43_450_000, 10_000, '총 세액 약 4,345만원');
});

// ──────────────────────────────────────────────────────────────────────────────
// 결과 출력
// ──────────────────────────────────────────────────────────────────────────────

console.log('\n══════════════════════════════════════════════════');
console.log(`  결과: ${passed}개 통과 / ${failed}개 실패 (총 ${passed + failed}개)`);
console.log('══════════════════════════════════════════════════\n');

if (failed > 0) {
  process.exit(1);
}
