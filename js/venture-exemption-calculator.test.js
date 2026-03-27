/**
 * venture-exemption-calculator.test.js
 * 벤처기업 주식매수선택권 행사이익 비과세 특례 계산 모듈 단위 테스트
 *
 * 근거: 조세특례제한법 제16조의3 (2026년 국세청 기준)
 *   - 연간 비과세 한도: 5,000만원 (50,000,000원)
 *   - 누적 비과세 한도: 2억원 (200,000,000원)
 *
 * Node.js 환경에서 실행:
 *   node js/venture-exemption-calculator.test.js
 */

'use strict';

// Node.js 환경에서 window 모의 (mock)
if (typeof window === 'undefined') {
  global.window = {};
}

const VentureExemptionCalculator = require('./venture-exemption-calculator.js');

const {
  VENTURE_ANNUAL_EXEMPTION_LIMIT,
  VENTURE_CUMULATIVE_EXEMPTION_LIMIT,
  computeVentureExemption,
  computeVentureExemptionForMultipleEntries,
} = VentureExemptionCalculator;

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

function assertNear(actual, expected, tolerance = 10_000, msg = '') {
  if (Math.abs(actual - expected) > tolerance) {
    throw new Error(
      `Expected ~${expected.toLocaleString()} (±${tolerance.toLocaleString()}), ` +
      `got ${actual.toLocaleString()}. ${msg}`
    );
  }
}

function assertThrows(fn, expectedMsgPart = '') {
  let threw = false;
  try { fn(); } catch (e) {
    threw = true;
    if (expectedMsgPart && !e.message.includes(expectedMsgPart)) {
      throw new Error(
        `Expected error containing "${expectedMsgPart}", got "${e.message}"`
      );
    }
  }
  if (!threw) throw new Error('Expected an error to be thrown but none was.');
}

// ─── 상수 검증 ──────────────────────────────────────────────────────────────
console.log('\n[1] 세법 상수 (Tax Law Constants)');

test('연간 비과세 한도는 5,000만원 (50,000,000원)이어야 한다', () => {
  assertEqual(VENTURE_ANNUAL_EXEMPTION_LIMIT, 50_000_000);
});

test('누적 비과세 한도는 2억원 (200,000,000원)이어야 한다', () => {
  assertEqual(VENTURE_CUMULATIVE_EXEMPTION_LIMIT, 200_000_000);
});

// ─── computeVentureExemption: 기본 케이스 ───────────────────────────────────
console.log('\n[2] computeVentureExemption — 기본 케이스');

test('행사이익 0원: 비과세 0원, 과세이익 0원', () => {
  const r = computeVentureExemption({ exerciseGainWon: 0 });
  assertEqual(r.exemptionAmountWon, 0);
  assertEqual(r.taxableGainWon, 0);
  assertEqual(r.isFullyExempt, false);
});

test('행사이익 3,000만원 (한도 이하): 전액 비과세', () => {
  const r = computeVentureExemption({ exerciseGainWon: 30_000_000 });
  assertEqual(r.exemptionAmountWon, 30_000_000, '비과세 금액');
  assertEqual(r.taxableGainWon, 0, '과세이익');
  assertEqual(r.isFullyExempt, true, '전액 비과세');
});

test('행사이익 5,000만원 (한도와 동일): 전액 비과세', () => {
  const r = computeVentureExemption({ exerciseGainWon: 50_000_000 });
  assertEqual(r.exemptionAmountWon, 50_000_000);
  assertEqual(r.taxableGainWon, 0);
  assertEqual(r.isFullyExempt, true);
});

test('행사이익 7,000만원 (한도 초과): 비과세 5,000만원, 과세이익 2,000만원', () => {
  const r = computeVentureExemption({ exerciseGainWon: 70_000_000 });
  assertEqual(r.exemptionAmountWon, 50_000_000, '비과세 5,000만원');
  assertEqual(r.taxableGainWon, 20_000_000, '과세이익 2,000만원');
  assertEqual(r.isFullyExempt, false);
});

test('행사이익 1억원 (한도의 2배): 비과세 5,000만원, 과세이익 5,000만원', () => {
  const r = computeVentureExemption({ exerciseGainWon: 100_000_000 });
  assertEqual(r.exemptionAmountWon, 50_000_000);
  assertEqual(r.taxableGainWon, 50_000_000);
});

// ─── computeVentureExemption: 누적 한도 적용 ────────────────────────────────
console.log('\n[3] computeVentureExemption — 누적 한도 (priorCumulativeUsedWon)');

test('이전 연도 누적 사용액 1억원: 실효 연간 한도 여전히 5,000만원', () => {
  // 누적 잔여 = 2억 - 1억 = 1억  →  min(5,000만, 1억) = 5,000만
  const r = computeVentureExemption({
    exerciseGainWon: 70_000_000,
    priorCumulativeUsedWon: 100_000_000,
  });
  assertEqual(r.exemptionAmountWon, 50_000_000);
  assertEqual(r.effectiveAnnualLimitWon, 50_000_000);
});

test('이전 연도 누적 사용액 1억6,000만원: 실효 연간 한도 4,000만원으로 감소', () => {
  // 누적 잔여 = 2억 - 1.6억 = 4,000만  →  min(5,000만, 4,000만) = 4,000만
  const r = computeVentureExemption({
    exerciseGainWon: 70_000_000,
    priorCumulativeUsedWon: 160_000_000,
  });
  assertEqual(r.exemptionAmountWon, 40_000_000, '비과세 4,000만원');
  assertEqual(r.taxableGainWon, 30_000_000, '과세이익 3,000만원');
  assertEqual(r.effectiveAnnualLimitWon, 40_000_000, '실효 연간 한도 4,000만원');
});

test('이전 연도 누적 사용액 2억원 (한도 소진): 비과세 없음', () => {
  const r = computeVentureExemption({
    exerciseGainWon: 50_000_000,
    priorCumulativeUsedWon: 200_000_000,
  });
  assertEqual(r.exemptionAmountWon, 0, '비과세 없음');
  assertEqual(r.taxableGainWon, 50_000_000, '전액 과세');
  assertEqual(r.effectiveAnnualLimitWon, 0, '실효 연간 한도 0');
});

test('이전 연도 누적 사용액 2억 초과 시에도 음수가 되지 않아야 한다', () => {
  const r = computeVentureExemption({
    exerciseGainWon: 50_000_000,
    priorCumulativeUsedWon: 250_000_000, // 한도 초과
  });
  assertEqual(r.exemptionAmountWon, 0);
  assertEqual(r.taxableGainWon, 50_000_000);
  assertEqual(r.remainingCumulativeLimitWon, 0);
});

// ─── computeVentureExemption: 복수 행사 (연간 한도 공유) ────────────────────
console.log('\n[4] computeVentureExemption — 연간 한도 공유 (currentYearUsedWon)');

test('같은 연도 이전 행사에서 3,000만원 사용: 남은 연간 한도 2,000만원', () => {
  // 이번 행사 5,000만원이지만 한도 2,000만원만 남음
  const r = computeVentureExemption({
    exerciseGainWon: 50_000_000,
    currentYearUsedWon: 30_000_000,
  });
  assertEqual(r.exemptionAmountWon, 20_000_000, '비과세 2,000만원');
  assertEqual(r.taxableGainWon, 30_000_000, '과세이익 3,000만원');
});

test('같은 연도 이전 행사에서 5,000만원 모두 사용: 이번 행사는 전액 과세', () => {
  const r = computeVentureExemption({
    exerciseGainWon: 30_000_000,
    currentYearUsedWon: 50_000_000,
  });
  assertEqual(r.exemptionAmountWon, 0, '비과세 없음');
  assertEqual(r.taxableGainWon, 30_000_000, '전액 과세');
});

test('연간 한도 + 이전 연도 누적 동시 제약', () => {
  // 이전 연도 1억7천만원 사용 → 누적 잔여 3,000만원
  // 연간 한도 5,000만원  →  실효 한도 min(5,000, 3,000) = 3,000만원
  // 같은 연도 이미 1,000만원 사용 → 남은 한도 2,000만원
  // 행사이익 4,000만원 → 비과세 2,000만원, 과세 2,000만원
  const r = computeVentureExemption({
    exerciseGainWon: 40_000_000,
    priorCumulativeUsedWon: 170_000_000,
    currentYearUsedWon: 10_000_000,
  });
  assertEqual(r.exemptionAmountWon, 20_000_000, '비과세 2,000만원');
  assertEqual(r.taxableGainWon, 20_000_000, '과세이익 2,000만원');
});

// ─── computeVentureExemption: 잔여 한도 반환값 검증 ─────────────────────────
console.log('\n[5] computeVentureExemption — 잔여 한도 반환값');

test('행사이익 2,000만원 후 남은 연간 한도는 3,000만원이어야 한다', () => {
  const r = computeVentureExemption({ exerciseGainWon: 20_000_000 });
  assertEqual(r.remainingAnnualLimitWon, 30_000_000);
});

test('행사이익 5,000만원 후 남은 연간 한도는 0이어야 한다', () => {
  const r = computeVentureExemption({ exerciseGainWon: 50_000_000 });
  assertEqual(r.remainingAnnualLimitWon, 0);
});

test('행사이익 7,000만원 후 남은 누적 한도는 1억5,000만원이어야 한다', () => {
  // 비과세 5,000만원 적용, 누적 잔여 = 2억 - 5,000만 = 1억5,000만
  const r = computeVentureExemption({ exerciseGainWon: 70_000_000 });
  assertEqual(r.remainingCumulativeLimitWon, 150_000_000);
});

test('이전 연도 1억 사용 후 3,000만원 행사 → 누적 잔여 7,000만원', () => {
  // 이전 1억 + 이번 3,000만 = 1억3,000만 사용
  // 잔여 = 2억 - 1억3,000만 = 7,000만원
  const r = computeVentureExemption({
    exerciseGainWon: 30_000_000,
    priorCumulativeUsedWon: 100_000_000,
  });
  assertEqual(r.remainingCumulativeLimitWon, 70_000_000);
});

// ─── computeVentureExemption: 입력 유효성 ───────────────────────────────────
console.log('\n[6] computeVentureExemption — 입력 유효성 검사');

test('exerciseGainWon 음수 시 RangeError', () => {
  assertThrows(
    () => computeVentureExemption({ exerciseGainWon: -1 }),
    'exerciseGainWon'
  );
});

test('priorCumulativeUsedWon 음수 시 RangeError', () => {
  assertThrows(
    () => computeVentureExemption({ exerciseGainWon: 0, priorCumulativeUsedWon: -1 }),
    'priorCumulativeUsedWon'
  );
});

test('currentYearUsedWon 음수 시 RangeError', () => {
  assertThrows(
    () => computeVentureExemption({ exerciseGainWon: 0, currentYearUsedWon: -1 }),
    'currentYearUsedWon'
  );
});

// ─── computeVentureExemptionForMultipleEntries ───────────────────────────────
console.log('\n[7] computeVentureExemptionForMultipleEntries — 복수 행사 내역');

test('단일 행사 3,000만원: 전액 비과세, 합계 정상', () => {
  const r = computeVentureExemptionForMultipleEntries([
    { exerciseGainWon: 30_000_000 },
  ]);
  assertEqual(r.totalExemptionWon, 30_000_000);
  assertEqual(r.totalTaxableGainWon, 0);
  assertEqual(r.results.length, 1);
  assertEqual(r.annualLimitExhausted, false);
});

test('두 건 행사: 합산 5,000만원 이하 — 전액 비과세', () => {
  // 2,000만원 + 2,000만원 = 4,000만원  →  전액 비과세
  const r = computeVentureExemptionForMultipleEntries([
    { exerciseGainWon: 20_000_000 },
    { exerciseGainWon: 20_000_000 },
  ]);
  assertEqual(r.totalExemptionWon, 40_000_000, '총 비과세 4,000만원');
  assertEqual(r.totalTaxableGainWon, 0, '총 과세이익 0');
  assertEqual(r.annualLimitExhausted, false);
});

test('두 건 행사: 합산 7,000만원 — 연간 한도 5,000만원 정확히 적용', () => {
  // 3,000만원 + 4,000만원 = 7,000만원
  // 첫 번째: 3,000만원 전액 비과세 → 남은 연간 한도: 2,000만원
  // 두 번째: 4,000만원 중 2,000만원 비과세, 2,000만원 과세
  const r = computeVentureExemptionForMultipleEntries([
    { exerciseGainWon: 30_000_000 },
    { exerciseGainWon: 40_000_000 },
  ]);
  assertEqual(r.totalExemptionWon, 50_000_000, '총 비과세 5,000만원 (연간 한도)');
  assertEqual(r.totalTaxableGainWon, 20_000_000, '총 과세이익 2,000만원');
  assertEqual(r.results[0].exemptionAmountWon, 30_000_000, '1차 비과세 3,000만원');
  assertEqual(r.results[1].exemptionAmountWon, 20_000_000, '2차 비과세 2,000만원');
  assertEqual(r.annualLimitExhausted, true, '연간 한도 소진');
});

test('세 건 행사: 합산 1억2,000만원 — 연간 한도 5,000만원 초과 후 나머지 전액 과세', () => {
  // 2,000만원 + 4,000만원 + 6,000만원
  // 1차: 2,000만원 전액 비과세, 잔여 연간: 3,000만원
  // 2차: 4,000만원 중 3,000만원 비과세, 1,000만원 과세, 잔여 연간: 0
  // 3차: 6,000만원 전액 과세
  const r = computeVentureExemptionForMultipleEntries([
    { exerciseGainWon: 20_000_000 },
    { exerciseGainWon: 40_000_000 },
    { exerciseGainWon: 60_000_000 },
  ]);
  assertEqual(r.totalExemptionWon, 50_000_000, '총 비과세 5,000만원');
  assertEqual(r.totalTaxableGainWon, 70_000_000, '총 과세이익 7,000만원');
  assertEqual(r.results[0].exemptionAmountWon, 20_000_000);
  assertEqual(r.results[1].exemptionAmountWon, 30_000_000);
  assertEqual(r.results[2].exemptionAmountWon, 0, '3차 비과세 없음');
  assertEqual(r.results[2].taxableGainWon, 60_000_000, '3차 전액 과세');
  assertEqual(r.annualLimitExhausted, true);
});

test('이전 연도 누적 사용액 1억7,000만원: 실효 연간 한도 3,000만원으로 감소', () => {
  // 누적 잔여 = 2억 - 1억7,000만 = 3,000만원
  // 행사이익 5,000만원 → 비과세 3,000만원, 과세 2,000만원
  const r = computeVentureExemptionForMultipleEntries(
    [{ exerciseGainWon: 50_000_000 }],
    170_000_000
  );
  assertEqual(r.totalExemptionWon, 30_000_000, '비과세 3,000만원');
  assertEqual(r.totalTaxableGainWon, 20_000_000, '과세이익 2,000만원');
  assertEqual(r.remainingCumulativeLimitWon, 0, '누적 한도 소진');
});

test('이전 연도 누적 사용액 2억원 (한도 소진): 모든 행사이익 전액 과세', () => {
  const r = computeVentureExemptionForMultipleEntries(
    [
      { exerciseGainWon: 30_000_000 },
      { exerciseGainWon: 20_000_000 },
    ],
    200_000_000
  );
  assertEqual(r.totalExemptionWon, 0, '총 비과세 없음');
  assertEqual(r.totalTaxableGainWon, 50_000_000, '전액 과세');
  assertEqual(r.annualLimitExhausted, false, '한도는 처음부터 0이므로 "소진" 아님');
});

test('두 건, 두 번째 행사가 누적 한도를 소진', () => {
  // 이전 1억9,000만 사용 → 누적 잔여 1,000만원
  // 1차 행사 600만원: 전액 비과세, 잔여 400만원
  // 2차 행사 800만원: 400만원만 비과세, 400만원 과세
  const r = computeVentureExemptionForMultipleEntries(
    [
      { exerciseGainWon: 6_000_000 },
      { exerciseGainWon: 8_000_000 },
    ],
    190_000_000
  );
  assertEqual(r.totalExemptionWon, 10_000_000, '총 비과세 1,000만원');
  assertEqual(r.totalTaxableGainWon, 4_000_000, '총 과세이익 400만원');
  assertEqual(r.remainingCumulativeLimitWon, 0, '누적 한도 소진');
});

test('입력 배열이 비어있으면 TypeError', () => {
  assertThrows(
    () => computeVentureExemptionForMultipleEntries([]),
    'non-empty array'
  );
});

test('입력이 배열이 아니면 TypeError', () => {
  assertThrows(
    () => computeVentureExemptionForMultipleEntries(null),
    'non-empty array'
  );
});

// ─── 경계값 테스트 ─────────────────────────────────────────────────────────
console.log('\n[8] 경계값 및 극단 케이스');

test('행사이익이 정확히 연간 한도(5,000만원)의 4배: 비과세 5,000만원, 과세 1억5,000만원', () => {
  const r = computeVentureExemption({ exerciseGainWon: 200_000_000 });
  assertEqual(r.exemptionAmountWon, 50_000_000);
  assertEqual(r.taxableGainWon, 150_000_000);
});

test('누적 한도 정확히 2억원 사용 후 이번 연도 한도는 0', () => {
  const r = computeVentureExemption({
    exerciseGainWon: 1,
    priorCumulativeUsedWon: 200_000_000,
  });
  assertEqual(r.effectiveAnnualLimitWon, 0);
  assertEqual(r.exemptionAmountWon, 0);
  assertEqual(r.taxableGainWon, 1);
});

test('매우 큰 행사이익 (10억원): 비과세 5,000만원으로 상한 유지', () => {
  const r = computeVentureExemption({ exerciseGainWon: 1_000_000_000 });
  assertEqual(r.exemptionAmountWon, 50_000_000, '비과세 상한 5,000만원');
  assertEqual(r.taxableGainWon, 950_000_000, '과세이익 9억5,000만원');
});

test('10건 최대 입력: 총 비과세 5,000만원 초과 안 됨', () => {
  // 각 500만원씩 10건 = 5,000만원 총 행사이익
  const entries = Array.from({ length: 10 }, () => ({ exerciseGainWon: 5_000_000 }));
  const r = computeVentureExemptionForMultipleEntries(entries);
  assertEqual(r.totalExemptionWon, 50_000_000, '총 비과세 5,000만원');
  assertEqual(r.totalTaxableGainWon, 0, '전액 비과세');
});

test('10건: 각 1,000만원 → 총 1억원, 비과세 5,000만원 과세 5,000만원', () => {
  const entries = Array.from({ length: 10 }, () => ({ exerciseGainWon: 10_000_000 }));
  const r = computeVentureExemptionForMultipleEntries(entries);
  assertEqual(r.totalExemptionWon, 50_000_000, '총 비과세 5,000만원');
  assertEqual(r.totalTaxableGainWon, 50_000_000, '총 과세 5,000만원');
  // 처음 5건: 각 1,000만원 전액 비과세, 이후 5건: 전액 과세
  for (let i = 0; i < 5; i++) {
    assertEqual(r.results[i].exemptionAmountWon, 10_000_000, `${i + 1}번째 비과세`);
  }
  for (let i = 5; i < 10; i++) {
    assertEqual(r.results[i].exemptionAmountWon, 0, `${i + 1}번째 비과세 없음`);
  }
});

// ─── 최종 결과 ─────────────────────────────────────────────────────────────
console.log('\n' + '─'.repeat(60));
const total = passed + failed;
if (failed === 0) {
  console.log(`✅ 모든 테스트 통과 (${total}/${total})`);
} else {
  console.log(`결과: ${passed} 통과 / ${failed} 실패 (총 ${total}건)`);
  process.exit(1);
}
