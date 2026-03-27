/**
 * installment-calculator.test.js
 * 5년 분할납부 계산 모듈 단위 테스트
 *
 * Node.js 환경에서 실행:
 *   node js/installment-calculator.test.js
 */

'use strict';

// Node.js 환경에서 window 모의 (mock)
if (typeof window === 'undefined') {
  global.window = {};
}

require('./installment-calculator.js');

const {
  INSTALLMENT_YEARS,
  ELIGIBILITY_CONDITION,
  computeInstallmentSchedule,
  computeInstallmentPlan,
  checkInstallmentEligibility,
  renderInstallmentTableRows,
} = window.InstallmentCalculator;

// ─── 간단한 테스트 러너 ─────────────────────────────────────────────────────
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
    throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}. ${msg}`);
  }
}

function assertApprox(actual, expected, toleranceWon = 10_000, msg = '') {
  if (Math.abs(actual - expected) > toleranceWon) {
    throw new Error(`Expected ~${expected}, got ${actual} (tolerance: ${toleranceWon}원). ${msg}`);
  }
}

function assertThrows(fn, msg = '') {
  let threw = false;
  try { fn(); } catch (e) { threw = true; }
  if (!threw) throw new Error(`Expected an error to be thrown. ${msg}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. computeInstallmentSchedule - 기본 동작
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[1] computeInstallmentSchedule — 기본 계산');

test('총세액 100만원을 2027년부터 5년 분할 → 각 20만원', () => {
  const s = computeInstallmentSchedule(1_000_000, 2027);
  assertEqual(s.totalTaxMan, 100, '총세액 100만원');
  assertEqual(s.annualBaseMan, 20, '연간 20만원');
  assertEqual(s.lastYearMan, 20, '5년차도 20만원');
  assertEqual(s.schedule.length, 5, '5개 항목');
  assertEqual(s.startYear, 2027);
  assertEqual(s.endYear, 2031);
});

test('총세액 110만원 → 연간 22만원, 5년차 22만원 (균등)', () => {
  const s = computeInstallmentSchedule(1_100_000, 2027);
  assertEqual(s.annualBaseMan, 22);
  assertEqual(s.lastYearMan, 22);
  assertEqual(s.roundingDiffWon, 0);
});

test('총세액 113만원 → 연간 22만원, 5년차 25만원 (잔여)', () => {
  const s = computeInstallmentSchedule(1_130_000, 2027);
  assertEqual(s.annualBaseMan, 22, '1~4년차 22만원');
  assertEqual(s.lastYearMan, 25, '5년차 잔여 25만원');
  // 합계 검증: 22×4 + 25 = 113
  const total = s.schedule.reduce((sum, e) => sum + e.amountMan, 0);
  assertEqual(total, 113, '합계 113만원');
});

test('누적 납부액이 올바르게 누적됨', () => {
  const s = computeInstallmentSchedule(5_000_000, 2026);  // 500만원
  assertEqual(s.annualBaseMan, 100);
  assertEqual(s.schedule[0].cumulativeMan, 100, '1차 후 100만원');
  assertEqual(s.schedule[1].cumulativeMan, 200, '2차 후 200만원');
  assertEqual(s.schedule[2].cumulativeMan, 300, '3차 후 300만원');
  assertEqual(s.schedule[3].cumulativeMan, 400, '4차 후 400만원');
  assertEqual(s.schedule[4].cumulativeMan, 500, '5차 후 500만원');
});

test('연도가 startYear부터 순서대로 배정됨', () => {
  const s = computeInstallmentSchedule(5_000_000, 2026);
  for (let i = 0; i < 5; i++) {
    assertEqual(s.schedule[i].year, 2026 + i, `${i+1}차 연도`);
    assertEqual(s.schedule[i].installmentNo, i + 1, `${i+1}차 회차`);
  }
});

test('5년차 isLastYear가 true', () => {
  const s = computeInstallmentSchedule(1_000_000, 2027);
  assertEqual(s.schedule[4].isLastYear, true);
  assertEqual(s.schedule[3].isLastYear, false);
});

test('납부기한 텍스트가 포함됨', () => {
  const s = computeInstallmentSchedule(1_000_000, 2027);
  if (!s.schedule[0].paymentDeadline.includes('2027')) {
    throw new Error('납부기한에 연도 포함 안됨');
  }
  if (!s.schedule[0].paymentDeadline.includes('5월 31일')) {
    throw new Error('납부기한에 5월 31일 포함 안됨');
  }
});

test('총세액 0원 → 모든 납부액 0', () => {
  const s = computeInstallmentSchedule(0, 2027);
  assertEqual(s.totalTaxMan, 0);
  assertEqual(s.annualBaseMan, 0);
  s.schedule.forEach(e => assertEqual(e.amountMan, 0));
});

test('만원 미만 금액은 절사됨', () => {
  // 5만5천원 → 5만원으로 절사 후 계산
  const s = computeInstallmentSchedule(55_000, 2027);
  // totalFlooredWon = 50_000 (5만원)
  assertEqual(s.totalTaxMan, 5);
  assertEqual(s.annualBaseMan, 1);  // floor(5/5) = 1만원
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. 대규모 금액 테스트 (NTS 참고 케이스)
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[2] computeInstallmentSchedule — 대규모 금액');

test('총세액 1억원 → 연간 2천만원', () => {
  const s = computeInstallmentSchedule(100_000_000, 2027);
  assertEqual(s.totalTaxMan, 10_000, '1억원 = 10,000만원');
  assertEqual(s.annualBaseMan, 2_000, '연간 2,000만원');
  assertEqual(s.lastYearMan, 2_000);
  assertEqual(s.roundingDiffWon, 0, '균등 분할');
});

test('총세액 5억원 → 연간 1억원', () => {
  const s = computeInstallmentSchedule(500_000_000, 2027);
  assertEqual(s.annualBaseMan, 10_000);
  assertEqual(s.lastYearMan, 10_000);
  const total = s.schedule.reduce((sum, e) => sum + e.amountMan, 0);
  assertEqual(total, 50_000);
});

test('총세액 1억2천3백만원 → 올바른 분할', () => {
  const total = 123_000_000; // 1억2300만원
  const s = computeInstallmentSchedule(total, 2027);
  assertEqual(s.totalTaxMan, 12_300);
  // floor(12300 / 5) = 2460
  assertEqual(s.annualBaseMan, 2_460);
  // 5년차 = 12300 - 2460*4 = 12300 - 9840 = 2460
  assertEqual(s.lastYearMan, 2_460);
  const sum = s.schedule.reduce((a, e) => a + e.amountMan, 0);
  assertEqual(sum, 12_300);
});

test('총세액 1억2천3백7십만원 → 잔여 5년차', () => {
  // 12370만원 / 5 = 2474 (floor), 잔여 = 12370 - 2474×4 = 12370 - 9896 = 2474
  const s = computeInstallmentSchedule(123_700_000, 2027);
  assertEqual(s.totalTaxMan, 12_370);
  assertEqual(s.annualBaseMan, 2_474);
  assertEqual(s.lastYearMan, 2_474);
  const sum = s.schedule.reduce((a, e) => a + e.amountMan, 0);
  assertEqual(sum, 12_370);
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. 입력 유효성 검사
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[3] 입력 유효성 검사');

test('음수 세액 → 오류 발생', () => {
  assertThrows(() => computeInstallmentSchedule(-1_000, 2027));
});

test('NaN 세액 → 오류 발생', () => {
  assertThrows(() => computeInstallmentSchedule(NaN, 2027));
});

test('잘못된 연도 (1990) → 오류 발생', () => {
  assertThrows(() => computeInstallmentSchedule(1_000_000, 1990));
});

test('잘못된 연도 (2200) → 오류 발생', () => {
  assertThrows(() => computeInstallmentSchedule(1_000_000, 2200));
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. checkInstallmentEligibility
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[4] checkInstallmentEligibility — 요건 검증');

test('중소기업 비상장 → 요건 충족', () => {
  const r = checkInstallmentEligibility({
    isListed: false,
    isSmallMediumCorp: true,
    totalEarnedTaxWon: 10_000_000,
    startYear: 2027,
  });
  assertEqual(r.eligible, true);
  assertEqual(r.conditionCode, ELIGIBILITY_CONDITION.ELIGIBLE);
});

test('상장법인 → 요건 불충족', () => {
  const r = checkInstallmentEligibility({
    isListed: true,
    isSmallMediumCorp: true,
    totalEarnedTaxWon: 10_000_000,
    startYear: 2027,
  });
  assertEqual(r.eligible, false);
  assertEqual(r.conditionCode, ELIGIBILITY_CONDITION.INELIGIBLE_LISTED);
});

test('대기업 (isSmallMediumCorp=false) → 요건 불충족', () => {
  const r = checkInstallmentEligibility({
    isListed: false,
    isSmallMediumCorp: false,
    totalEarnedTaxWon: 10_000_000,
    startYear: 2027,
  });
  assertEqual(r.eligible, false);
  assertEqual(r.conditionCode, ELIGIBILITY_CONDITION.INELIGIBLE_LARGE_CORP);
});

test('납부세액 0 → 요건 불충족', () => {
  const r = checkInstallmentEligibility({
    isListed: false,
    isSmallMediumCorp: true,
    totalEarnedTaxWon: 0,
    startYear: 2027,
  });
  assertEqual(r.eligible, false);
  assertEqual(r.conditionCode, ELIGIBILITY_CONDITION.INELIGIBLE_NO_TAX);
});

test('시작연도 미입력 → 요건 불충족', () => {
  const r = checkInstallmentEligibility({
    isListed: false,
    isSmallMediumCorp: true,
    totalEarnedTaxWon: 10_000_000,
    startYear: 0,
  });
  assertEqual(r.eligible, false);
  assertEqual(r.conditionCode, ELIGIBILITY_CONDITION.INELIGIBLE_ZERO_START);
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. computeInstallmentPlan — 통합 계산
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[5] computeInstallmentPlan — 통합 계산');

test('요건 충족 시 schedule과 summary가 반환됨', () => {
  const plan = computeInstallmentPlan({
    totalEarnedTaxWon: 50_000_000,
    startYear: 2027,
    isListed: false,
    isSmallMediumCorp: true,
  });
  if (!plan.eligibility.eligible) throw new Error('eligible이어야 함');
  if (!plan.schedule) throw new Error('schedule이 반환되어야 함');
  if (!plan.summary) throw new Error('summary가 반환되어야 함');
  assertEqual(plan.schedule.totalTaxMan, 5_000);
  assertEqual(plan.schedule.annualBaseMan, 1_000);
});

test('요건 불충족 시 schedule이 null', () => {
  const plan = computeInstallmentPlan({
    totalEarnedTaxWon: 50_000_000,
    startYear: 2027,
    isListed: true,        // 상장법인 → 불가
    isSmallMediumCorp: true,
  });
  if (plan.eligibility.eligible) throw new Error('불가여야 함');
  if (plan.schedule !== null) throw new Error('schedule이 null이어야 함');
});

test('summary.legalBasis에 법령이 포함됨', () => {
  const plan = computeInstallmentPlan({
    totalEarnedTaxWon: 10_000_000,
    startYear: 2027,
    isListed: false,
    isSmallMediumCorp: true,
  });
  if (!plan.summary.legalBasis.includes('조세특례제한법')) {
    throw new Error('법령 명 포함되어야 함');
  }
});

test('isSmallMediumCorp 기본값은 true (비상장)', () => {
  const plan = computeInstallmentPlan({
    totalEarnedTaxWon: 10_000_000,
    startYear: 2027,
    // isSmallMediumCorp 생략 → 기본 true
  });
  assertEqual(plan.eligibility.eligible, true);
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. renderInstallmentTableRows — 렌더링 유틸리티
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[6] renderInstallmentTableRows — HTML 렌더링');

test('5행이 생성됨', () => {
  const s = computeInstallmentSchedule(10_000_000, 2027);
  const fmt = n => n.toLocaleString('ko-KR') + '만원';
  const html = renderInstallmentTableRows(s.schedule, fmt);
  const rowCount = (html.match(/<tr>/g) || []).length;
  assertEqual(rowCount, 5, '5개 <tr> 태그');
});

test('납부기한이 HTML에 포함됨', () => {
  const s = computeInstallmentSchedule(10_000_000, 2027);
  const fmt = n => n.toLocaleString('ko-KR') + '만원';
  const html = renderInstallmentTableRows(s.schedule, fmt);
  if (!html.includes('5월 31일')) throw new Error('납부기한 미포함');
});

test('1차 연도가 HTML에 포함됨', () => {
  const s = computeInstallmentSchedule(10_000_000, 2027);
  const fmt = n => n.toLocaleString('ko-KR') + '만원';
  const html = renderInstallmentTableRows(s.schedule, fmt);
  if (!html.includes('2027년')) throw new Error('시작연도 미포함');
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. 엣지 케이스 (Edge Cases)
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n[7] 엣지 케이스');

test('총세액 10,000원 (1만원) → 각 0만원(절사) + 5년차에 1만원', () => {
  const s = computeInstallmentSchedule(10_000, 2027);
  assertEqual(s.totalTaxMan, 1);
  assertEqual(s.annualBaseMan, 0);   // floor(1/5) = 0
  assertEqual(s.lastYearMan, 1);     // 잔여 1만원이 5년차에 배정
});

test('총세액이 5의 배수가 아닐 때 합계는 항상 총세액과 일치', () => {
  // 여러 금액 검증
  [13, 17, 23, 99, 101, 1001, 9999].forEach(man => {
    const s = computeInstallmentSchedule(man * 10_000, 2027);
    const sum = s.schedule.reduce((a, e) => a + e.amountMan, 0);
    assertEqual(sum, man, `총세액 ${man}만원 합계`);
  });
});

test('INSTALLMENT_YEARS 상수가 5임', () => {
  assertEqual(INSTALLMENT_YEARS, 5);
});

// ─────────────────────────────────────────────────────────────────────────────
// 결과 출력
// ─────────────────────────────────────────────────────────────────────────────
console.log('\n' + '─'.repeat(50));
console.log(`테스트 결과: ${passed}개 통과 / ${failed}개 실패`);
if (failed > 0) {
  process.exit(1);
} else {
  console.log('🎉 모든 테스트 통과!');
}
