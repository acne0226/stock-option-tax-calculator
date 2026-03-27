/**
 * 한국 주식매수선택권(스톡옵션) 세금 계산기
 * 2026년 세법 기준 (국세청 기준세율 적용)
 * Korean Stock Option Tax Calculator - 2026 Tax Law
 */

'use strict';

// ============================================================
// 세율 상수 (Tax Rate Constants) - 2026년 국세청 기준
// ============================================================

/** 종합소득세 구간세율 (소득세법 제55조) */
const INCOME_TAX_BRACKETS = [
  { upper: 14_000_000,    rate: 0.06 },  // 1,400만원 이하: 6%
  { upper: 50_000_000,    rate: 0.15 },  // 1,400만원~5,000만원: 15%
  { upper: 88_000_000,    rate: 0.24 },  // 5,000만원~8,800만원: 24%
  { upper: 150_000_000,   rate: 0.35 },  // 8,800만원~1.5억원: 35%
  { upper: 300_000_000,   rate: 0.38 },  // 1.5억원~3억원: 38%
  { upper: 500_000_000,   rate: 0.40 },  // 3억원~5억원: 40%
  { upper: 1_000_000_000, rate: 0.42 },  // 5억원~10억원: 42%
  { upper: Infinity,      rate: 0.45 },  // 10억원 초과: 45%
];

/** 지방소득세율: 소득세의 10% */
const LOCAL_INCOME_TAX_RATE = 0.10;

/**
 * 벤처기업 주식매수선택권 행사이익 비과세 한도
 * (조세특례제한법 제16조의3)
 * - 연간 비과세 한도: 5천만원
 * - 누적 비과세 한도: 2억원
 */
const VENTURE_ANNUAL_EXEMPTION_LIMIT = 50_000_000;   // 연간 5천만원
const VENTURE_CUMULATIVE_EXEMPTION_LIMIT = 200_000_000; // 누적 2억원

/**
 * 양도소득세율 (소득세법 제104조)
 * 비상장주식 소액주주: 10%
 * 비상장주식 대주주: 20% (3억 이하), 25% (3억 초과)
 * 상장주식 소액주주: 비과세 (금투세 미적용)
 * 상장주식 대주주: 20% (3억 이하), 25% (3억 초과)
 */
const CAPITAL_GAINS_RATES = {
  unlisted: {
    small:       0.10,
    large_under: 0.20,  // 3억 이하
    large_over:  0.25,  // 3억 초과
  },
  listed: {
    small:       0.00,  // 소액주주 비과세
    large_under: 0.20,
    large_over:  0.25,
  },
};

/** 양도소득 기본공제: 연간 250만원 (소득세법 제103조) */
const CAPITAL_GAINS_BASIC_DEDUCTION = 2_500_000;

/** 대주주 기준: 양도가액 10억원 이상 또는 지분율 1%(코스피)/2%(코스닥)/4%(비상장) */
const LARGE_SHAREHOLDER_VALUE_THRESHOLD = 1_000_000_000; // 10억원

// ============================================================
// 세금 계산 함수 (Tax Calculation Functions)
// ============================================================

/**
 * 누진세율 적용 소득세 계산
 * @param {number} taxableIncome - 과세표준 (원)
 * @returns {number} 산출세액 (원, 만원 단위 절사)
 */
function calculateProgressiveIncomeTax(taxableIncome) {
  if (taxableIncome <= 0) return 0;

  let tax = 0;
  let prevUpper = 0;

  for (const bracket of INCOME_TAX_BRACKETS) {
    if (taxableIncome <= prevUpper) break;
    const taxableInBracket = Math.min(taxableIncome, bracket.upper) - prevUpper;
    tax += taxableInBracket * bracket.rate;
    prevUpper = bracket.upper;
  }

  // 만원 단위 절사 (No sub-만원 precision)
  return Math.floor(tax / 10_000) * 10_000;
}

/**
 * 세율 구간 상세 내역 반환 (결과 표시용)
 * @param {number} taxableIncome - 과세표준 (원)
 * @returns {Array} 구간별 세금 내역
 */
function getTaxBracketDetails(taxableIncome) {
  if (taxableIncome <= 0) return [];

  const details = [];
  let prevUpper = 0;

  for (const bracket of INCOME_TAX_BRACKETS) {
    if (taxableIncome <= prevUpper) break;
    const taxableInBracket = Math.min(taxableIncome, bracket.upper) - prevUpper;
    const tax = taxableInBracket * bracket.rate;
    details.push({
      from: prevUpper,
      to: Math.min(taxableIncome, bracket.upper),
      rate: bracket.rate,
      taxableAmount: taxableInBracket,
      tax: Math.floor(tax / 10_000) * 10_000,
    });
    prevUpper = bracket.upper;
    if (taxableIncome <= bracket.upper) break;
  }

  return details;
}

/**
 * 스톡옵션 행사이익 계산
 * @param {Array} exercises - 행사 내역 배열
 * @returns {number} 총 행사이익 (원)
 */
function calculateExerciseGain(exercises) {
  return exercises.reduce((sum, ex) => {
    const gain = Math.max(0, (ex.marketPrice - ex.exercisePrice) * ex.quantity);
    return sum + gain;
  }, 0);
}

/**
 * 벤처기업 비과세 금액 계산
 * (조세특례제한법 제16조의3)
 * @param {number} exerciseGain - 행사이익 (원)
 * @param {number} priorYearExemptionUsed - 이전 연도 누적 사용 비과세액 (원)
 * @returns {{ exemptionAmount: number, taxableGain: number }}
 */
function calculateVentureExemption(exerciseGain, priorYearExemptionUsed = 0) {
  const remainingCumulativeLimit = Math.max(0, VENTURE_CUMULATIVE_EXEMPTION_LIMIT - priorYearExemptionUsed);
  const effectiveLimit = Math.min(VENTURE_ANNUAL_EXEMPTION_LIMIT, remainingCumulativeLimit);
  const exemptionAmount = Math.min(exerciseGain, effectiveLimit);
  const taxableGain = Math.max(0, exerciseGain - exemptionAmount);

  return { exemptionAmount, taxableGain };
}

/**
 * 근로소득세 계산 (스톡옵션 행사이익 포함)
 * @param {object} params
 * @param {number} params.exerciseGain - 스톡옵션 행사이익
 * @param {number} params.otherEarnedIncome - 기타 근로소득
 * @param {boolean} params.isVentureEnterprise - 벤처기업 여부
 * @param {number} params.priorYearExemptionUsed - 누적 비과세 사용액
 * @returns {object} 근로소득세 계산 결과
 */
function calculateEarnedIncomeTax(params) {
  const {
    exerciseGain,
    otherEarnedIncome = 0,
    isVentureEnterprise = false,
    priorYearExemptionUsed = 0,
  } = params;

  // 벤처기업 비과세 적용
  let ventureExemptionAmount = 0;
  let taxableExerciseGain = exerciseGain;

  if (isVentureEnterprise && exerciseGain > 0) {
    const ventureResult = calculateVentureExemption(exerciseGain, priorYearExemptionUsed);
    ventureExemptionAmount = ventureResult.exemptionAmount;
    taxableExerciseGain = ventureResult.taxableGain;
  }

  // 총 근로소득 (기타 근로소득 + 과세 행사이익)
  const totalTaxableIncome = otherEarnedIncome + taxableExerciseGain;

  // 기타 근로소득만에 대한 세금
  const taxOnOtherIncomeOnly = calculateProgressiveIncomeTax(otherEarnedIncome);

  // 전체 근로소득에 대한 세금
  const taxOnTotalIncome = calculateProgressiveIncomeTax(totalTaxableIncome);

  // 스톡옵션 행사이익에 귀속되는 세금 (차액)
  const taxOnExerciseGain = taxOnTotalIncome - taxOnOtherIncomeOnly;

  // 지방소득세
  const localTaxOnExercise = Math.floor((taxOnExerciseGain * LOCAL_INCOME_TAX_RATE) / 10_000) * 10_000;

  // 총 세금 (소득세 + 지방소득세)
  const totalTax = taxOnExerciseGain + localTaxOnExercise;

  // 세율 구간 상세
  const bracketDetails = getTaxBracketDetails(totalTaxableIncome);

  return {
    exerciseGain,
    ventureExemptionAmount,
    taxableExerciseGain,
    otherEarnedIncome,
    totalTaxableIncome,
    taxOnOtherIncomeOnly,
    taxOnTotalIncome,
    taxOnExerciseGain,
    localTaxOnExercise,
    totalTax,
    bracketDetails,
  };
}

/**
 * 양도소득세 계산
 * @param {object} params
 * @param {number} params.salePrice - 양도가액 (원)
 * @param {number} params.acquisitionPrice - 취득가액 (원, = 행사가격 × 수량)
 * @param {boolean} params.isListed - 상장주식 여부
 * @param {boolean} params.isLargeShareholder - 대주주 여부
 * @returns {object} 양도소득세 계산 결과
 */
function calculateCapitalGainsTax(params) {
  const {
    salePrice,
    acquisitionPrice,
    isListed = false,
    isLargeShareholder = false,
  } = params;

  const grossGain = Math.max(0, salePrice - acquisitionPrice);
  const netGain = Math.max(0, grossGain - CAPITAL_GAINS_BASIC_DEDUCTION);

  // 세율 결정
  let taxRate;
  let taxRateLabel;

  if (!isLargeShareholder && isListed) {
    taxRate = CAPITAL_GAINS_RATES.listed.small;
    taxRateLabel = '비과세 (소액주주 상장주식)';
  } else {
    const rates = isListed ? CAPITAL_GAINS_RATES.listed : CAPITAL_GAINS_RATES.unlisted;
    if (!isLargeShareholder) {
      taxRate = rates.small;
      taxRateLabel = `${(rates.small * 100).toFixed(0)}% (소액주주)`;
    } else if (netGain <= 300_000_000) {
      taxRate = rates.large_under;
      taxRateLabel = `${(rates.large_under * 100).toFixed(0)}% (대주주, 3억 이하)`;
    } else {
      taxRate = rates.large_over;
      taxRateLabel = `${(rates.large_over * 100).toFixed(0)}% (대주주, 3억 초과)`;
    }
  }

  const capitalGainsTax = Math.floor((netGain * taxRate) / 10_000) * 10_000;
  const localTax = Math.floor((capitalGainsTax * LOCAL_INCOME_TAX_RATE) / 10_000) * 10_000;
  const totalTax = capitalGainsTax + localTax;

  return {
    salePrice,
    acquisitionPrice,
    grossGain,
    basicDeduction: CAPITAL_GAINS_BASIC_DEDUCTION,
    netGain,
    taxRate,
    taxRateLabel,
    capitalGainsTax,
    localTax,
    totalTax,
  };
}

/**
 * 만원(10,000원) 단위 절사 유틸리티
 * No sub-만원 precision required (AC 8)
 * @param {number} won - 금액 (원)
 * @returns {number} 만원 단위 절사 금액 (원)
 */
function roundToManwon(won) {
  return Math.floor(won / 10_000) * 10_000;
}

/**
 * 5년 분할납부 계산 (조세특례제한법)
 * @param {number} totalTax - 총 세액 (원)
 * @returns {object} 분할납부 계획
 */
function calculateInstallmentPlan(totalTax) {
  // 만원 단위 절사: 연간 납부액은 floor(총세액 / 5, 만원 단위) - AC 8 준수
  const annualPayment = roundToManwon(totalTax / 5);
  const lastPayment = totalTax - annualPayment * 4;

  const schedule = [];
  const currentYear = 2026;
  for (let i = 0; i < 5; i++) {
    schedule.push({
      year: currentYear + i,
      payment: i < 4 ? annualPayment : Math.max(0, lastPayment),
    });
  }

  return {
    totalTax,
    annualPayment,
    schedule,
  };
}

// ============================================================
// UI 렌더링 함수 (UI Rendering Functions)
// ============================================================

/** 숫자를 한국식 금액 형식으로 포맷 (원, 만원 단위) */
function formatKRW(amount) {
  if (amount === 0) return '0원';
  if (Math.abs(amount) >= 100_000_000) {
    const eok = Math.floor(Math.abs(amount) / 100_000_000);
    const man = Math.floor((Math.abs(amount) % 100_000_000) / 10_000);
    const sign = amount < 0 ? '-' : '';
    if (man > 0) {
      return `${sign}${eok}억 ${man.toLocaleString()}만원`;
    }
    return `${sign}${eok}억원`;
  }
  if (Math.abs(amount) >= 10_000) {
    const sign = amount < 0 ? '-' : '';
    return `${sign}${Math.floor(Math.abs(amount) / 10_000).toLocaleString()}만원`;
  }
  return `${amount.toLocaleString()}원`;
}

/** 숫자를 % 형식으로 포맷 */
function formatPercent(rate) {
  return `${(rate * 100).toFixed(0)}%`;
}

/** 입력값을 원화 숫자로 파싱 */
function parseWon(str) {
  const n = parseInt(str.replace(/[^0-9]/g, ''), 10);
  return isNaN(n) ? 0 : n;
}

// ============================================================
// 행사 내역 관리 (Exercise Entry Management)
// ============================================================

let exerciseEntries = [];

function addExerciseEntry() {
  if (exerciseEntries.length >= 10) {
    alert('최대 10건까지 입력 가능합니다.');
    return;
  }
  const id = Date.now();
  exerciseEntries.push({ id, marketPrice: 0, exercisePrice: 0, quantity: 0 });
  renderExerciseEntries();
}

function removeExerciseEntry(id) {
  exerciseEntries = exerciseEntries.filter(e => e.id !== id);
  renderExerciseEntries();
}

function updateExerciseEntry(id, field, value) {
  const entry = exerciseEntries.find(e => e.id === id);
  if (entry) {
    entry[field] = parseWon(value);
  }
}

function renderExerciseEntries() {
  const container = document.getElementById('exercise-entries');
  if (!container) return;

  if (exerciseEntries.length === 0) {
    container.innerHTML = `
      <div class="text-center py-6 text-gray-400 text-sm">
        아래 버튼을 클릭하여 행사 내역을 추가하세요.
      </div>
    `;
    return;
  }

  container.innerHTML = exerciseEntries.map((entry, index) => `
    <div class="exercise-entry border border-gray-200 rounded-lg p-4 mb-3 bg-white" data-id="${entry.id}">
      <div class="flex justify-between items-center mb-3">
        <h4 class="font-semibold text-gray-700 text-sm">행사 ${index + 1}번</h4>
        <button
          onclick="removeExerciseEntry(${entry.id})"
          class="text-red-400 hover:text-red-600 text-xs px-2 py-1 rounded border border-red-200 hover:border-red-400 transition-colors"
        >삭제</button>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label class="block text-xs text-gray-500 mb-1">행사가격 (원/주)</label>
          <input
            type="text"
            inputmode="numeric"
            placeholder="예: 10,000"
            value="${entry.exercisePrice ? entry.exercisePrice.toLocaleString() : ''}"
            onchange="updateExerciseEntry(${entry.id}, 'exercisePrice', this.value); formatInput(this)"
            oninput="formatInput(this)"
            class="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
          />
        </div>
        <div>
          <label class="block text-xs text-gray-500 mb-1">행사시 시가 (원/주)</label>
          <input
            type="text"
            inputmode="numeric"
            placeholder="예: 50,000"
            value="${entry.marketPrice ? entry.marketPrice.toLocaleString() : ''}"
            onchange="updateExerciseEntry(${entry.id}, 'marketPrice', this.value); formatInput(this)"
            oninput="formatInput(this)"
            class="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
          />
        </div>
        <div>
          <label class="block text-xs text-gray-500 mb-1">행사 수량 (주)</label>
          <input
            type="text"
            inputmode="numeric"
            placeholder="예: 1,000"
            value="${entry.quantity ? entry.quantity.toLocaleString() : ''}"
            onchange="updateExerciseEntry(${entry.id}, 'quantity', this.value); formatInput(this)"
            oninput="formatInput(this)"
            class="w-full border border-gray-300 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
          />
        </div>
      </div>
      ${(entry.marketPrice > 0 && entry.exercisePrice > 0 && entry.quantity > 0) ? `
        <div class="mt-2 text-xs text-blue-600 bg-blue-50 rounded px-3 py-1">
          행사이익: ${formatKRW(Math.max(0, (entry.marketPrice - entry.exercisePrice) * entry.quantity))}
          (${entry.marketPrice > entry.exercisePrice ? '이익' : entry.marketPrice < entry.exercisePrice ? '손실 (행사이익 0원 적용)' : '이익 없음'})
        </div>
      ` : ''}
    </div>
  `).join('');
}

/** 숫자 입력 자동 콤마 포맷 */
function formatInput(input) {
  const raw = input.value.replace(/[^0-9]/g, '');
  if (raw) {
    input.value = parseInt(raw, 10).toLocaleString();
  }
}

// ============================================================
// 메인 계산 실행 함수
// ============================================================

function calculate() {
  // 입력값 수집
  const isVenture = document.getElementById('is-venture').checked;
  const otherIncome = parseWon(document.getElementById('other-income').value);
  const priorExemption = parseWon(document.getElementById('prior-exemption').value);
  const isListed = document.getElementById('is-listed').value === 'listed';
  const isLargeShareholder = document.getElementById('is-large-shareholder').checked;
  const salePrice = parseWon(document.getElementById('sale-price').value);
  const saleQuantity = parseWon(document.getElementById('sale-quantity').value);
  const useInstallment = document.getElementById('use-installment').checked;

  // 유효성 검사
  if (exerciseEntries.length === 0) {
    alert('주식매수선택권 행사 내역을 1건 이상 입력해 주세요.');
    return;
  }

  const validEntries = exerciseEntries.filter(e =>
    e.exercisePrice > 0 && e.marketPrice > 0 && e.quantity > 0
  );

  if (validEntries.length === 0) {
    alert('행사 내역의 가격과 수량을 올바르게 입력해 주세요.');
    return;
  }

  // 1. 행사이익 계산
  const exerciseGain = calculateExerciseGain(validEntries);

  // 2. 근로소득세 계산
  const earnedTaxResult = calculateEarnedIncomeTax({
    exerciseGain,
    otherEarnedIncome: otherIncome,
    isVentureEnterprise: isVenture,
    priorYearExemptionUsed: priorExemption,
  });

  // 3. 양도소득세 계산 (주식 처분 시)
  let capitalGainsResult = null;
  const totalAcquisitionCost = validEntries.reduce((sum, e) => sum + e.exercisePrice * e.quantity, 0);
  const totalSaleProceeds = salePrice * saleQuantity;

  if (salePrice > 0 && saleQuantity > 0) {
    capitalGainsResult = calculateCapitalGainsTax({
      salePrice: totalSaleProceeds,
      acquisitionPrice: totalAcquisitionCost,
      isListed,
      isLargeShareholder,
    });
  }

  // 4. 5년 분할납부 계획
  const installmentPlan = useInstallment
    ? calculateInstallmentPlan(earnedTaxResult.totalTax)
    : null;

  // 결과 렌더링
  renderResults({
    exerciseEntries: validEntries,
    exerciseGain,
    isVenture,
    priorExemptionUsed: priorExemption,
    earnedTaxResult,
    capitalGainsResult,
    installmentPlan,
    useInstallment,
  });

  // 결과 섹션으로 스크롤
  document.getElementById('results-section').scrollIntoView({ behavior: 'smooth' });
}

// ============================================================
// 결과 렌더링 함수
// ============================================================

function renderResults(data) {
  const {
    exerciseEntries: entries,
    exerciseGain,
    isVenture,
    priorExemptionUsed = 0,
    earnedTaxResult,
    capitalGainsResult,
    installmentPlan,
    useInstallment,
  } = data;

  const section = document.getElementById('results-section');
  section.classList.remove('hidden');

  // 요약 카드
  document.getElementById('result-exercise-gain').textContent = formatKRW(exerciseGain);
  document.getElementById('result-earned-tax').textContent = formatKRW(earnedTaxResult.totalTax);

  if (capitalGainsResult) {
    document.getElementById('result-capital-tax').textContent = formatKRW(capitalGainsResult.totalTax);
    document.getElementById('result-capital-tax-row').classList.remove('hidden');
  } else {
    document.getElementById('result-capital-tax-row').classList.add('hidden');
  }

  // 전체 세금 부담
  const totalBurden = earnedTaxResult.totalTax + (capitalGainsResult ? capitalGainsResult.totalTax : 0);
  document.getElementById('result-total-burden').textContent = formatKRW(totalBurden);

  // ── 탭1: 근로소득세 상세 ──
  renderEarnedTaxDetail(earnedTaxResult, isVenture);

  // ── 탭2: 벤처기업 비과세 ──
  renderVentureExemptionDetail(earnedTaxResult, isVenture, priorExemptionUsed);

  // ── 탭3: 양도소득세 ──
  renderCapitalGainsDetail(capitalGainsResult);

  // ── 탭4: 5년 분할납부 ──
  renderInstallmentDetail(installmentPlan, earnedTaxResult.totalTax, useInstallment);

  // 첫 번째 탭 활성화
  switchTab('earned-tab');
}

function renderEarnedTaxDetail(result, isVenture) {
  const el = document.getElementById('detail-earned-tax');
  if (!el) return;

  const rows = result.bracketDetails.map(b => `
    <tr class="border-t border-gray-100">
      <td class="py-2 px-3 text-sm text-gray-600">${formatKRW(b.from)} ~ ${b.to === Infinity ? '초과' : formatKRW(b.to)}</td>
      <td class="py-2 px-3 text-sm text-center">${formatPercent(b.rate)}</td>
      <td class="py-2 px-3 text-sm text-right">${formatKRW(b.taxableAmount)}</td>
      <td class="py-2 px-3 text-sm text-right font-medium">${formatKRW(b.tax)}</td>
    </tr>
  `).join('');

  el.innerHTML = `
    <div class="space-y-4">
      <div class="grid grid-cols-2 gap-3">
        <div class="bg-gray-50 rounded-lg p-3">
          <div class="text-xs text-gray-500">스톡옵션 행사이익</div>
          <div class="text-base font-bold text-gray-800 mt-1">${formatKRW(result.exerciseGain)}</div>
        </div>
        ${isVenture ? `
        <div class="bg-green-50 rounded-lg p-3 border border-green-200">
          <div class="text-xs text-green-600">벤처기업 비과세 차감</div>
          <div class="text-base font-bold text-green-700 mt-1">- ${formatKRW(result.ventureExemptionAmount)}</div>
        </div>
        ` : '<div></div>'}
        <div class="bg-gray-50 rounded-lg p-3">
          <div class="text-xs text-gray-500">기타 근로소득</div>
          <div class="text-base font-bold text-gray-800 mt-1">${formatKRW(result.otherEarnedIncome)}</div>
        </div>
        <div class="bg-blue-50 rounded-lg p-3 border border-blue-200">
          <div class="text-xs text-blue-600">과세 대상 총 소득</div>
          <div class="text-base font-bold text-blue-700 mt-1">${formatKRW(result.totalTaxableIncome)}</div>
        </div>
      </div>

      <div>
        <h4 class="text-sm font-semibold text-gray-600 mb-2">구간별 세율 적용 내역</h4>
        <div class="overflow-x-auto">
          <table class="w-full text-left">
            <thead>
              <tr class="bg-gray-50">
                <th class="py-2 px-3 text-xs text-gray-500">구간</th>
                <th class="py-2 px-3 text-xs text-gray-500 text-center">세율</th>
                <th class="py-2 px-3 text-xs text-gray-500 text-right">과세액</th>
                <th class="py-2 px-3 text-xs text-gray-500 text-right">산출세액</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>

      <div class="border-t border-gray-200 pt-3 space-y-2">
        <div class="flex justify-between text-sm">
          <span class="text-gray-600">스톡옵션 귀속 소득세</span>
          <span class="font-semibold">${formatKRW(result.taxOnExerciseGain)}</span>
        </div>
        <div class="flex justify-between text-sm">
          <span class="text-gray-600">지방소득세 (소득세의 10%)</span>
          <span class="font-semibold">${formatKRW(result.localTaxOnExercise)}</span>
        </div>
        <div class="flex justify-between text-base font-bold border-t border-gray-200 pt-2">
          <span class="text-gray-800">납부세액 합계</span>
          <span class="text-red-600">${formatKRW(result.totalTax)}</span>
        </div>
      </div>
    </div>
  `;
}

function renderVentureExemptionDetail(result, isVenture, priorExemptionUsed) {
  const el = document.getElementById('detail-venture');
  if (!el) return;

  // 비과세 미적용 시나리오 세액 계산 (비교용)
  const taxOnExerciseWithoutExemption =
    calculateProgressiveIncomeTax(result.otherEarnedIncome + result.exerciseGain)
    - calculateProgressiveIncomeTax(result.otherEarnedIncome);
  const localTaxWithout = Math.floor(taxOnExerciseWithoutExemption * LOCAL_INCOME_TAX_RATE / 10_000) * 10_000;
  const totalTaxWithoutExemption = taxOnExerciseWithoutExemption + localTaxWithout;

  if (!isVenture) {
    // 비과세 미적용 상태: 잠재 절세액 미리보기 표시
    const hypotheticalExemption = Math.min(result.exerciseGain, VENTURE_ANNUAL_EXEMPTION_LIMIT);
    const hypotheticalTaxableGain = result.exerciseGain - hypotheticalExemption;
    const taxWithHypothetical =
      calculateProgressiveIncomeTax(result.otherEarnedIncome + hypotheticalTaxableGain)
      - calculateProgressiveIncomeTax(result.otherEarnedIncome);
    const localWithHypothetical = Math.floor(taxWithHypothetical * LOCAL_INCOME_TAX_RATE / 10_000) * 10_000;
    const totalWithHypothetical = taxWithHypothetical + localWithHypothetical;
    const potentialSavings = totalTaxWithoutExemption - totalWithHypothetical;

    el.innerHTML = `
      <div class="space-y-4">
        <!-- 미적용 배너 -->
        <div class="bg-gray-50 border border-gray-200 rounded-lg p-4 flex items-start gap-3">
          <div class="text-2xl">🏢</div>
          <div>
            <h4 class="font-semibold text-gray-700">벤처기업 비과세 특례 미적용</h4>
            <p class="text-xs text-gray-500 mt-1">벤처기업 여부 체크박스를 선택하면 세금 감면 혜택을 계산합니다.</p>
          </div>
        </div>

        <!-- 적격 요건 안내 -->
        <div>
          <h4 class="text-sm font-semibold text-gray-600 mb-2">📋 비과세 특례 적격 요건 (조세특례제한법 제16조의3)</h4>
          <div class="space-y-2">
            ${[
              ['벤처기업육성에 관한 특별조치법에 따른 벤처기업', '벤처기업 확인서 보유 필요'],
              ['벤처기업 확인일로부터 2년 이내에 부여된 스톡옵션', '부여 계약서 날짜 기준'],
              ['행사일 현재 해당 기업이 벤처기업 요건 유지', '행사 시점 벤처기업 지위 확인'],
              ['임직원(대표이사 포함) 자격으로 부여받은 경우', '주요주주 등 일부 제외 가능'],
            ].map(([req, note]) => `
              <div class="flex items-start gap-2 bg-gray-50 rounded-lg p-3 border border-gray-200">
                <span class="text-gray-300 text-base mt-0.5 flex-shrink-0">☐</span>
                <div>
                  <div class="text-sm text-gray-700">${req}</div>
                  <div class="text-xs text-gray-400 mt-0.5">${note}</div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>

        <!-- 잠재 절세액 미리보기 -->
        ${result.exerciseGain > 0 ? `
        <div class="bg-green-50 border border-green-200 rounded-lg p-4">
          <h4 class="text-sm font-semibold text-green-800 mb-3">💡 벤처기업 해당 시 절세 효과 예상 (참고용)</h4>
          <div class="space-y-2">
            <div class="flex justify-between text-sm">
              <span class="text-gray-600">현재 세액 (비과세 미적용)</span>
              <span class="font-semibold text-red-600">${formatKRW(totalTaxWithoutExemption)}</span>
            </div>
            <div class="flex justify-between text-sm">
              <span class="text-gray-600">비과세 적용 시 예상 세액</span>
              <span class="font-semibold text-blue-700">${formatKRW(totalWithHypothetical)}</span>
            </div>
            <div class="flex justify-between text-sm border-t border-green-200 pt-2">
              <span class="text-green-700 font-medium">예상 절세액 (연간 5,000만원 한도 기준)</span>
              <span class="font-bold text-green-700">${formatKRW(potentialSavings)}</span>
            </div>
          </div>
          <p class="text-xs text-green-700 mt-2 opacity-80">※ 이전 누적 사용액 미고려. 실제 절세액은 조건에 따라 달라집니다.</p>
        </div>
        ` : ''}
      </div>
    `;
    return;
  }

  // ── 비과세 적용 시나리오 ──

  // 한도 계산
  const priorUsed = priorExemptionUsed || 0;
  const remainingCumulativeBeforeThis = Math.max(0, VENTURE_CUMULATIVE_EXEMPTION_LIMIT - priorUsed);
  const effectiveAnnualLimit = Math.min(VENTURE_ANNUAL_EXEMPTION_LIMIT, remainingCumulativeBeforeThis);
  const remainingCumulativeAfter = Math.max(0, remainingCumulativeBeforeThis - result.ventureExemptionAmount);
  const remainingAnnualAfter = Math.max(0, effectiveAnnualLimit - result.ventureExemptionAmount);
  const isFullyExempt = result.taxableExerciseGain === 0 && result.exerciseGain > 0;
  const annualLimitExhausted = result.ventureExemptionAmount >= effectiveAnnualLimit && effectiveAnnualLimit > 0;

  // 세액 비교
  const taxWithExemption = result.taxOnExerciseGain;
  const localWithExemption = result.localTaxOnExercise;
  const totalTaxWithExemption = result.totalTax;
  const incomeTaxSaved = taxOnExerciseWithoutExemption - taxWithExemption;
  const localTaxSaved = localTaxWithout - localWithExemption;
  const totalTaxSaved = totalTaxWithoutExemption - totalTaxWithExemption;
  const effectiveSavingsRate = result.exerciseGain > 0
    ? Math.round((totalTaxSaved / result.exerciseGain) * 1000) / 10
    : 0;

  el.innerHTML = `
    <div class="space-y-5">

      <!-- ① 적격 요건 확인 -->
      <div>
        <h4 class="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
          <span class="bg-green-100 text-green-800 rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold">1</span>
          적격 요건 확인
        </h4>
        <div class="space-y-2">
          ${[
            { label: '벤처기업육성에 관한 특별조치법에 따른 벤처기업', note: '사용자 확인됨', confirmed: true },
            { label: '조세특례제한법 제16조의3 비과세 특례 적용 대상', note: '사용자 확인됨', confirmed: true },
            { label: '벤처기업 확인일로부터 2년 이내에 부여된 스톡옵션', note: '직접 확인 필요 (부여 계약서 날짜 기준)', confirmed: null },
            { label: '행사일 현재 벤처기업 지위 유지', note: '직접 확인 필요 (행사 시점 기준)', confirmed: null },
          ].map(item => `
            <div class="flex items-start gap-2 rounded-lg p-3 border ${item.confirmed === true ? 'bg-green-50 border-green-200' : 'bg-amber-50 border-amber-200'}">
              <span class="text-base mt-0.5 flex-shrink-0">${item.confirmed === true ? '✅' : '⚠️'}</span>
              <div>
                <div class="text-sm ${item.confirmed === true ? 'text-green-800' : 'text-amber-800'}">${item.label}</div>
                <div class="text-xs mt-0.5 ${item.confirmed === true ? 'text-green-600' : 'text-amber-600'}">${item.note}</div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <!-- ② 비과세 금액 산출 근거 -->
      <div>
        <h4 class="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
          <span class="bg-green-100 text-green-800 rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold">2</span>
          비과세 금액 산출 근거
        </h4>
        <div class="bg-white border border-gray-200 rounded-lg overflow-hidden">
          <table class="w-full text-sm">
            <tbody>
              <tr class="border-b border-gray-100">
                <td class="py-2.5 px-4 text-gray-500">연간 비과세 한도</td>
                <td class="py-2.5 px-4 text-right font-medium text-gray-800">${formatKRW(VENTURE_ANNUAL_EXEMPTION_LIMIT)}</td>
              </tr>
              <tr class="border-b border-gray-100">
                <td class="py-2.5 px-4 text-gray-500">누적 비과세 한도 (전 재직기간)</td>
                <td class="py-2.5 px-4 text-right font-medium text-gray-800">${formatKRW(VENTURE_CUMULATIVE_EXEMPTION_LIMIT)}</td>
              </tr>
              <tr class="border-b border-gray-100 bg-gray-50">
                <td class="py-2.5 px-4 text-gray-500">이전 연도까지 사용한 누적 비과세액</td>
                <td class="py-2.5 px-4 text-right font-medium ${priorUsed > 0 ? 'text-orange-600' : 'text-gray-800'}">${priorUsed > 0 ? '- ' : ''}${formatKRW(priorUsed)}</td>
              </tr>
              <tr class="border-b border-gray-100">
                <td class="py-2.5 px-4 text-gray-500">이번 연도 적용 가능 누적 잔여</td>
                <td class="py-2.5 px-4 text-right font-medium text-blue-700">${formatKRW(remainingCumulativeBeforeThis)}</td>
              </tr>
              <tr class="border-b border-gray-100 bg-blue-50">
                <td class="py-2.5 px-4 text-blue-700 font-medium">실효 연간 한도 (min(연간, 누적잔여))</td>
                <td class="py-2.5 px-4 text-right font-bold text-blue-700">${formatKRW(effectiveAnnualLimit)}</td>
              </tr>
              <tr class="border-b border-gray-100">
                <td class="py-2.5 px-4 text-gray-500">이번 행사이익</td>
                <td class="py-2.5 px-4 text-right font-medium text-gray-800">${formatKRW(result.exerciseGain)}</td>
              </tr>
              <tr class="bg-green-50">
                <td class="py-2.5 px-4 text-green-700 font-semibold">적용된 비과세 금액 (min(행사이익, 실효한도))</td>
                <td class="py-2.5 px-4 text-right font-bold text-green-700 text-base">${formatKRW(result.ventureExemptionAmount)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        ${isFullyExempt ? `
          <div class="mt-2 bg-green-100 border border-green-300 rounded-lg px-3 py-2 text-xs text-green-800 font-medium">
            ✅ 행사이익 전액 비과세 적용됩니다.
          </div>
        ` : annualLimitExhausted ? `
          <div class="mt-2 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2 text-xs text-amber-800">
            ⚠️ 연간 비과세 한도(${formatKRW(VENTURE_ANNUAL_EXEMPTION_LIMIT)})가 소진되었습니다.
            초과분 <strong>${formatKRW(result.taxableExerciseGain)}</strong>은 과세됩니다.
          </div>
        ` : ''}
      </div>

      <!-- ③ 과세표준 계산 흐름 -->
      <div>
        <h4 class="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
          <span class="bg-green-100 text-green-800 rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold">3</span>
          과세 행사이익 (과세 대상 잔액)
        </h4>
        <div class="space-y-1">
          <div class="flex justify-between items-center bg-gray-50 rounded-lg px-4 py-2.5 border border-gray-200">
            <span class="text-sm text-gray-600">총 행사이익</span>
            <span class="font-semibold text-gray-800">${formatKRW(result.exerciseGain)}</span>
          </div>
          <div class="flex justify-between items-center bg-green-50 rounded-lg px-4 py-2.5 border border-green-200">
            <span class="text-sm text-green-700">비과세 차감액 (−)</span>
            <span class="font-semibold text-green-700">− ${formatKRW(result.ventureExemptionAmount)}</span>
          </div>
          <div class="flex justify-between items-center bg-orange-50 rounded-lg px-4 py-2.5 border border-orange-200">
            <span class="text-sm text-orange-700 font-medium">과세 행사이익 (잔액)</span>
            <span class="font-bold text-orange-700">${formatKRW(result.taxableExerciseGain)}</span>
          </div>
          ${result.otherEarnedIncome > 0 ? `
          <div class="flex justify-between items-center bg-gray-50 rounded-lg px-4 py-2.5 border border-gray-200">
            <span class="text-sm text-gray-600">기타 근로소득 (+)</span>
            <span class="font-semibold text-gray-800">+ ${formatKRW(result.otherEarnedIncome)}</span>
          </div>
          <div class="flex justify-between items-center bg-blue-50 rounded-lg px-4 py-2.5 border border-blue-200">
            <span class="text-sm text-blue-700 font-medium">총 과세 근로소득 (과세표준)</span>
            <span class="font-bold text-blue-700">${formatKRW(result.totalTaxableIncome)}</span>
          </div>
          ` : ''}
        </div>
      </div>

      <!-- ④ 세액 비교: 비과세 적용 전후 -->
      <div>
        <h4 class="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
          <span class="bg-green-100 text-green-800 rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold">4</span>
          세액 비교: 비과세 특례 적용 전후
        </h4>
        <div class="bg-white border border-gray-200 rounded-lg overflow-hidden">
          <table class="w-full text-sm">
            <thead>
              <tr class="bg-gray-50 border-b border-gray-200">
                <th class="py-2 px-4 text-left text-xs text-gray-500 font-medium">항목</th>
                <th class="py-2 px-4 text-right text-xs text-red-500 font-medium">비과세 미적용</th>
                <th class="py-2 px-4 text-right text-xs text-green-600 font-medium">비과세 적용</th>
              </tr>
            </thead>
            <tbody>
              <tr class="border-b border-gray-100">
                <td class="py-2.5 px-4 text-gray-600">과세 행사이익</td>
                <td class="py-2.5 px-4 text-right text-red-600">${formatKRW(result.exerciseGain)}</td>
                <td class="py-2.5 px-4 text-right text-green-700">${formatKRW(result.taxableExerciseGain)}</td>
              </tr>
              <tr class="border-b border-gray-100 bg-gray-50">
                <td class="py-2.5 px-4 text-gray-600">소득세 (스톡옵션 귀속분)</td>
                <td class="py-2.5 px-4 text-right text-red-600">${formatKRW(taxOnExerciseWithoutExemption)}</td>
                <td class="py-2.5 px-4 text-right text-green-700">${formatKRW(taxWithExemption)}</td>
              </tr>
              <tr class="border-b border-gray-100">
                <td class="py-2.5 px-4 text-gray-600">지방소득세 (10%)</td>
                <td class="py-2.5 px-4 text-right text-red-600">${formatKRW(localTaxWithout)}</td>
                <td class="py-2.5 px-4 text-right text-green-700">${formatKRW(localWithExemption)}</td>
              </tr>
              <tr class="bg-gray-50 border-t-2 border-gray-300">
                <td class="py-3 px-4 font-semibold text-gray-700">납부세액 합계</td>
                <td class="py-3 px-4 text-right font-bold text-red-600">${formatKRW(totalTaxWithoutExemption)}</td>
                <td class="py-3 px-4 text-right font-bold text-green-700">${formatKRW(totalTaxWithExemption)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- 절세 효과 강조 -->
        <div class="mt-3 bg-gradient-to-r from-green-50 to-emerald-50 border border-green-300 rounded-lg p-4">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <div>
              <div class="text-xs text-green-600 font-medium">비과세 특례 적용으로 절감된 세액</div>
              <div class="text-2xl font-extrabold text-green-700 mt-0.5">${formatKRW(totalTaxSaved)}</div>
            </div>
            <div class="text-right">
              <div class="text-xs text-green-600">행사이익 대비 절세율</div>
              <div class="text-lg font-bold text-green-700">${effectiveSavingsRate.toFixed(1)}%</div>
            </div>
          </div>
          <div class="mt-2 text-xs text-green-700 opacity-80">
            소득세 절감 ${formatKRW(incomeTaxSaved)} + 지방소득세 절감 ${formatKRW(localTaxSaved)}
          </div>
        </div>
      </div>

      <!-- ⑤ 잔여 한도 현황 -->
      <div>
        <h4 class="text-sm font-semibold text-gray-700 mb-2 flex items-center gap-2">
          <span class="bg-green-100 text-green-800 rounded-full w-5 h-5 flex items-center justify-center text-xs font-bold">5</span>
          비과세 한도 사용 현황 (이번 연도 후)
        </h4>
        <div class="grid grid-cols-2 gap-3">
          <div class="bg-white border border-gray-200 rounded-lg p-3">
            <div class="text-xs text-gray-500 mb-1">연간 한도 잔여</div>
            <div class="text-base font-bold ${remainingAnnualAfter === 0 ? 'text-red-600' : 'text-gray-800'}">${formatKRW(remainingAnnualAfter)}</div>
            <div class="text-xs text-gray-400 mt-1">한도 ${formatKRW(effectiveAnnualLimit)} 중 사용 ${formatKRW(result.ventureExemptionAmount)}</div>
          </div>
          <div class="bg-white border border-gray-200 rounded-lg p-3">
            <div class="text-xs text-gray-500 mb-1">누적 한도 잔여 (향후 연도)</div>
            <div class="text-base font-bold ${remainingCumulativeAfter === 0 ? 'text-red-600' : 'text-blue-700'}">${formatKRW(remainingCumulativeAfter)}</div>
            <div class="text-xs text-gray-400 mt-1">총 ${formatKRW(VENTURE_CUMULATIVE_EXEMPTION_LIMIT)} 중 누적 사용 ${formatKRW(priorUsed + result.ventureExemptionAmount)}</div>
          </div>
        </div>
        ${remainingCumulativeAfter > 0 ? `
        <p class="text-xs text-blue-700 mt-2 bg-blue-50 rounded-lg px-3 py-2 border border-blue-200">
          💡 향후 벤처기업 재직 중 스톡옵션을 추가 행사할 경우, 누적 잔여 한도
          <strong>${formatKRW(remainingCumulativeAfter)}</strong> 내에서 추가 비과세 혜택을 받을 수 있습니다.
        </p>
        ` : `
        <p class="text-xs text-red-700 mt-2 bg-red-50 rounded-lg px-3 py-2 border border-red-200">
          ⚠️ 전 재직기간 누적 비과세 한도(${formatKRW(VENTURE_CUMULATIVE_EXEMPTION_LIMIT)})가 모두 소진되었습니다.
          이후 행사이익은 전액 과세됩니다.
        </p>
        `}
      </div>

      <!-- ⑥ 법적 근거 -->
      <div class="bg-gray-50 rounded-lg p-3 border border-gray-200">
        <p class="text-xs text-gray-600">
          <strong>📜 근거 법령:</strong> 조세특례제한법 제16조의3 (벤처기업 주식매수선택권 행사이익 비과세 특례)<br/>
          벤처기업의 임직원이 주식매수선택권을 행사하여 얻는 이익 중 연간 5천만원 한도(전 재직기간 누적 2억원 한도) 이내
          금액은 근로소득에서 제외됩니다.
          벤처기업 확인일로부터 2년 이내에 부여된 스톡옵션에 한하며, 행사일 기준으로 해당 기업이
          벤처기업이어야 합니다. (2026년 국세청 기준)
        </p>
      </div>
    </div>
  `;
}

function renderCapitalGainsDetail(result) {
  const el = document.getElementById('detail-capital-gains');
  if (!el) return;

  if (!result) {
    el.innerHTML = `
      <div class="text-center py-8">
        <div class="text-4xl mb-3">📈</div>
        <p class="text-gray-500 text-sm">주식 양도 정보를 입력하면 양도소득세를 계산합니다.</p>
        <p class="text-gray-400 text-xs mt-2">양도가액과 양도 수량을 입력해 주세요.</p>
      </div>
    `;
    return;
  }

  el.innerHTML = `
    <div class="space-y-4">
      <div class="grid grid-cols-2 gap-3">
        <div class="bg-gray-50 rounded-lg p-3">
          <div class="text-xs text-gray-500">총 양도가액</div>
          <div class="text-base font-bold text-gray-800 mt-1">${formatKRW(result.salePrice)}</div>
        </div>
        <div class="bg-gray-50 rounded-lg p-3">
          <div class="text-xs text-gray-500">취득가액 (행사가격 합계)</div>
          <div class="text-base font-bold text-gray-800 mt-1">${formatKRW(result.acquisitionPrice)}</div>
        </div>
        <div class="bg-blue-50 rounded-lg p-3 border border-blue-200">
          <div class="text-xs text-blue-600">양도차익</div>
          <div class="text-base font-bold text-blue-700 mt-1">${formatKRW(result.grossGain)}</div>
        </div>
        <div class="bg-gray-50 rounded-lg p-3">
          <div class="text-xs text-gray-500">기본공제 (-)</div>
          <div class="text-base font-bold text-gray-800 mt-1">- ${formatKRW(result.basicDeduction)}</div>
        </div>
      </div>

      <div class="space-y-2">
        <div class="flex justify-between text-sm">
          <span class="text-gray-600">과세표준 (양도소득)</span>
          <span class="font-semibold">${formatKRW(result.netGain)}</span>
        </div>
        <div class="flex justify-between text-sm">
          <span class="text-gray-600">적용 세율</span>
          <span class="font-semibold">${result.taxRateLabel}</span>
        </div>
        <div class="flex justify-between text-sm">
          <span class="text-gray-600">양도소득세</span>
          <span class="font-semibold">${formatKRW(result.capitalGainsTax)}</span>
        </div>
        <div class="flex justify-between text-sm">
          <span class="text-gray-600">지방소득세 (10%)</span>
          <span class="font-semibold">${formatKRW(result.localTax)}</span>
        </div>
        <div class="flex justify-between text-base font-bold border-t border-gray-200 pt-2">
          <span class="text-gray-800">양도소득세 합계</span>
          <span class="text-red-600">${formatKRW(result.totalTax)}</span>
        </div>
      </div>

      ${result.taxRate === 0 ? `
      <div class="bg-green-50 border border-green-200 rounded-lg p-3">
        <p class="text-xs text-green-700">
          ✅ <strong>비과세 적용:</strong> 상장주식 소액주주는 양도소득세가 비과세됩니다.
          (단, 대주주 요건 해당 시 과세됩니다.)
        </p>
      </div>
      ` : ''}
    </div>
  `;
}

function renderInstallmentDetail(plan, totalTax, useInstallment) {
  const el = document.getElementById('detail-installment');
  if (!el) return;

  if (!useInstallment || !plan) {
    el.innerHTML = `
      <div class="text-center py-8">
        <div class="text-4xl mb-3">📅</div>
        <p class="text-gray-500 text-sm">5년 분할납부를 선택하면 납부 일정을 확인할 수 있습니다.</p>
        <p class="text-gray-400 text-xs mt-2">"5년 분할납부 선택" 옵션을 체크해 주세요.</p>
      </div>
    `;
    return;
  }

  const rows = plan.schedule.map((s, i) => `
    <tr class="border-t border-gray-100 ${i === 0 ? 'bg-blue-50' : ''}">
      <td class="py-2 px-3 text-sm text-center">${i + 1}차</td>
      <td class="py-2 px-3 text-sm text-center">${s.year}년</td>
      <td class="py-2 px-3 text-sm text-right font-medium">${formatKRW(s.payment)}</td>
    </tr>
  `).join('');

  el.innerHTML = `
    <div class="space-y-4">
      <div class="bg-blue-50 border border-blue-200 rounded-lg p-4">
        <div class="flex items-start gap-3">
          <div class="text-2xl">📅</div>
          <div>
            <h4 class="font-semibold text-blue-800">5년 분할납부 특례 적용</h4>
            <p class="text-xs text-blue-600 mt-1">조세특례제한법 적용 (벤처기업 임직원)</p>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-2 gap-3">
        <div class="bg-gray-50 rounded-lg p-3">
          <div class="text-xs text-gray-500">총 납부세액</div>
          <div class="text-base font-bold text-gray-800 mt-1">${formatKRW(totalTax)}</div>
        </div>
        <div class="bg-blue-50 rounded-lg p-3 border border-blue-200">
          <div class="text-xs text-blue-600">연간 납부액 (1~4차)</div>
          <div class="text-base font-bold text-blue-700 mt-1">${formatKRW(plan.annualPayment)}</div>
        </div>
      </div>

      <div>
        <h4 class="text-sm font-semibold text-gray-600 mb-2">납부 일정</h4>
        <table class="w-full text-left">
          <thead>
            <tr class="bg-gray-50">
              <th class="py-2 px-3 text-xs text-gray-500 text-center">회차</th>
              <th class="py-2 px-3 text-xs text-gray-500 text-center">납부 연도</th>
              <th class="py-2 px-3 text-xs text-gray-500 text-right">납부액</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
          <tfoot>
            <tr class="border-t-2 border-gray-300 bg-gray-50">
              <td colspan="2" class="py-2 px-3 text-sm font-bold">합계</td>
              <td class="py-2 px-3 text-sm font-bold text-right text-red-600">${formatKRW(totalTax)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div class="bg-yellow-50 border border-yellow-200 rounded-lg p-3">
        <p class="text-xs text-yellow-800">
          <strong>⚠️ 주의사항:</strong> 5년 분할납부 특례는 일정 요건을 충족한 경우에만 적용됩니다.
          실제 적용 가능 여부는 세무사 또는 관할 세무서에 확인하시기 바랍니다.
        </p>
      </div>
    </div>
  `;
}

// ============================================================
// 탭 전환
// ============================================================

function switchTab(tabId) {
  const tabs = ['earned-tab', 'venture-tab', 'capital-tab', 'installment-tab'];
  const contents = ['detail-earned-tax', 'detail-venture', 'detail-capital-gains', 'detail-installment'];

  tabs.forEach((tab, i) => {
    const tabEl = document.getElementById(tab);
    const contentEl = document.getElementById(contents[i]);
    if (!tabEl || !contentEl) return;

    if (tab === tabId) {
      tabEl.classList.add('tab-active');
      tabEl.classList.remove('tab-inactive');
      contentEl.classList.remove('hidden');
    } else {
      tabEl.classList.remove('tab-active');
      tabEl.classList.add('tab-inactive');
      contentEl.classList.add('hidden');
    }
  });
}

// ============================================================
// 초기화
// ============================================================

document.addEventListener('DOMContentLoaded', () => {
  // 초기 행사 내역 1건 추가
  addExerciseEntry();

  // 벤처기업 체크박스 이벤트 (라벨 업데이트)
  const ventureCheckbox = document.getElementById('is-venture');
  if (ventureCheckbox) {
    ventureCheckbox.addEventListener('change', () => {
      const ventureSection = document.getElementById('venture-details');
      if (ventureSection) {
        ventureSection.classList.toggle('hidden', !ventureCheckbox.checked);
      }
      updateVentureBadge(ventureCheckbox.checked);
    });
  }
});

function updateVentureBadge(isVenture) {
  const badge = document.getElementById('venture-badge');
  if (!badge) return;

  if (isVenture) {
    badge.textContent = '✅ 벤처기업';
    badge.className = 'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-800';
  } else {
    badge.textContent = '일반기업';
    badge.className = 'inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600';
  }
}

function resetForm() {
  if (!confirm('입력 내용을 모두 초기화하시겠습니까?')) return;

  exerciseEntries = [];
  renderExerciseEntries();
  addExerciseEntry();

  document.getElementById('is-venture').checked = false;
  document.getElementById('other-income').value = '';
  document.getElementById('prior-exemption').value = '';
  document.getElementById('is-listed').value = 'unlisted';
  document.getElementById('is-large-shareholder').checked = false;
  document.getElementById('sale-price').value = '';
  document.getElementById('sale-quantity').value = '';
  document.getElementById('use-installment').checked = false;

  const ventureSection = document.getElementById('venture-details');
  if (ventureSection) ventureSection.classList.add('hidden');

  updateVentureBadge(false);

  document.getElementById('results-section').classList.add('hidden');
  document.getElementById('venture-badge').textContent = '일반기업';
}
