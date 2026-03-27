/**
 * venture-exemption-calculator.js
 * 벤처기업 주식매수선택권(스톡옵션) 행사이익 비과세 특례 계산 모듈
 *
 * 근거 법령: 조세특례제한법 제16조의3
 * (벤처기업 주식매수선택권 행사이익 비과세 특례, 2026년 국세청 기준)
 *
 * 주요 규정:
 *   - 연간 비과세 한도: 5,000만원 (50,000,000원)
 *   - 누적 비과세 한도: 2억원 (200,000,000원) — 전 재직기간 합산
 *   - 벤처기업 확인일로부터 2년 이내 부여받은 스톡옵션에 한함
 *   - 행사일 기준 벤처기업이어야 함
 *
 * 단위: 모든 계산 입출력은 원(KRW) 단위 사용
 *       만원(10,000원) 단위 절사는 호출자 책임
 *
 * Usage (browser):
 *   window.VentureExemptionCalculator.computeVentureExemption(...)
 *
 * Usage (Node.js / tests):
 *   require('./venture-exemption-calculator.js');
 *   const { computeVentureExemption } = window.VentureExemptionCalculator;
 */

'use strict';

(function (global) {

  // ============================================================
  // 세법 상수 (Tax Law Constants) — 조세특례제한법 제16조의3
  // ============================================================

  /** 연간 비과세 한도: 5,000만원 (원 단위) */
  const VENTURE_ANNUAL_EXEMPTION_LIMIT = 50_000_000;   // 50,000,000원

  /** 누적 비과세 한도: 2억원 (원 단위) */
  const VENTURE_CUMULATIVE_EXEMPTION_LIMIT = 200_000_000; // 200,000,000원

  // ============================================================
  // 핵심 계산 함수
  // ============================================================

  /**
   * 단일 행사 이익에 대한 벤처기업 비과세 금액 계산
   *
   * 연간 한도(5,000만원)와 누적 잔여 한도(2억원 − 이전 사용액) 중
   * 작은 값을 실효 한도로 적용합니다.
   *
   * @param {object} params
   * @param {number} params.exerciseGainWon          - 이번 행사이익 (원)
   * @param {number} [params.priorCumulativeUsedWon=0] - 이전 과세연도까지 누적 사용액 (원)
   * @param {number} [params.currentYearUsedWon=0]   - 같은 연도 이전 행사에서 이미 사용한 비과세액 (원)
   *                                                    (복수 행사 시 연간 한도 공유 적용)
   *
   * @returns {{
   *   exemptionAmountWon: number,   비과세 적용 금액 (원)
   *   taxableGainWon: number,       과세 행사이익 (원) = exerciseGainWon − exemptionAmountWon
   *   effectiveAnnualLimitWon: number, 실효 연간 한도 (원) — min(연간한도, 누적잔여)
   *   remainingAnnualLimitWon: number, 이번 사용 후 남은 연간 한도 (원)
   *   remainingCumulativeLimitWon: number, 이번 사용 후 남은 누적 한도 (원)
   *   isFullyExempt: boolean,       행사이익 전액 비과세 여부
   * }}
   */
  function computeVentureExemption({
    exerciseGainWon,
    priorCumulativeUsedWon = 0,
    currentYearUsedWon = 0,
  }) {
    if (exerciseGainWon < 0) {
      throw new RangeError('exerciseGainWon must be >= 0');
    }
    if (priorCumulativeUsedWon < 0) {
      throw new RangeError('priorCumulativeUsedWon must be >= 0');
    }
    if (currentYearUsedWon < 0) {
      throw new RangeError('currentYearUsedWon must be >= 0');
    }

    // 1. 누적 잔여 한도 (이전 연도까지 사용한 금액 고려)
    const remainingCumulativeBeforeThisWon = Math.max(
      0,
      VENTURE_CUMULATIVE_EXEMPTION_LIMIT - priorCumulativeUsedWon
    );

    // 2. 실효 연간 한도 = min(연간 한도, 누적 잔여 한도)
    const effectiveAnnualLimitWon = Math.min(
      VENTURE_ANNUAL_EXEMPTION_LIMIT,
      remainingCumulativeBeforeThisWon
    );

    // 3. 이번 행사에 실제 적용 가능한 남은 연간 한도
    //    (같은 연도 이전 행사에서 이미 사용한 비과세액 차감)
    const remainingAnnualLimitBeforeThisWon = Math.max(
      0,
      effectiveAnnualLimitWon - currentYearUsedWon
    );

    // 4. 비과세 적용 금액 = min(행사이익, 남은 연간 한도)
    const exemptionAmountWon = Math.min(exerciseGainWon, remainingAnnualLimitBeforeThisWon);

    // 5. 과세 행사이익 = 행사이익 − 비과세 금액
    const taxableGainWon = Math.max(0, exerciseGainWon - exemptionAmountWon);

    // 6. 이번 사용 후 남은 한도들
    const remainingAnnualLimitWon = Math.max(0, remainingAnnualLimitBeforeThisWon - exemptionAmountWon);
    const remainingCumulativeLimitWon = Math.max(
      0,
      remainingCumulativeBeforeThisWon - exemptionAmountWon
    );

    return {
      exemptionAmountWon,
      taxableGainWon,
      effectiveAnnualLimitWon,
      remainingAnnualLimitWon,
      remainingCumulativeLimitWon,
      isFullyExempt: taxableGainWon === 0 && exerciseGainWon > 0,
    };
  }

  /**
   * 복수 행사 내역에 대해 연간 50M KRW 한도를 공유하며 비과세 계산
   *
   * 같은 과세연도에 여러 번 행사한 경우, 연간 한도(5,000만원)를
   * 행사 순서대로 적용합니다. 연간 한도를 모두 소진하면 이후
   * 행사이익은 전액 과세됩니다.
   *
   * @param {object[]} entries - 행사 내역 배열
   * @param {number}   entries[].exerciseGainWon - 각 행사이익 (원)
   * @param {number}   [priorCumulativeUsedWon=0] - 이전 연도까지 누적 사용액 (원)
   *
   * @returns {{
   *   results: Array<ReturnType<computeVentureExemption>>,
   *   totalExemptionWon: number,   연도 총 비과세 금액
   *   totalTaxableGainWon: number, 연도 총 과세 이익
   *   annualLimitExhausted: boolean, 연간 한도 소진 여부
   *   remainingCumulativeLimitWon: number, 이번 연도 후 잔여 누적 한도
   * }}
   */
  function computeVentureExemptionForMultipleEntries(entries, priorCumulativeUsedWon = 0) {
    if (!Array.isArray(entries) || entries.length === 0) {
      throw new TypeError('entries must be a non-empty array');
    }

    let currentYearUsedWon = 0;
    const results = [];

    for (const entry of entries) {
      const result = computeVentureExemption({
        exerciseGainWon: entry.exerciseGainWon,
        priorCumulativeUsedWon,
        currentYearUsedWon,
      });
      results.push(result);
      currentYearUsedWon += result.exemptionAmountWon;
    }

    const totalExemptionWon = results.reduce((s, r) => s + r.exemptionAmountWon, 0);
    const totalTaxableGainWon = results.reduce((s, r) => s + r.taxableGainWon, 0);

    // 잔여 누적 한도 = 이번 연도 후 남은 누적 한도
    const remainingCumulativeLimitWon = Math.max(
      0,
      VENTURE_CUMULATIVE_EXEMPTION_LIMIT - priorCumulativeUsedWon - totalExemptionWon
    );

    // 연간 한도 소진 여부 (이번 연도 사용액 >= 연간 한도)
    const effectiveAnnualLimitWon = Math.min(
      VENTURE_ANNUAL_EXEMPTION_LIMIT,
      Math.max(0, VENTURE_CUMULATIVE_EXEMPTION_LIMIT - priorCumulativeUsedWon)
    );
    const annualLimitExhausted = totalExemptionWon >= effectiveAnnualLimitWon && effectiveAnnualLimitWon > 0;

    return {
      results,
      totalExemptionWon,
      totalTaxableGainWon,
      annualLimitExhausted,
      remainingCumulativeLimitWon,
    };
  }

  // ============================================================
  // 공개 API
  // ============================================================

  const VentureExemptionCalculator = {
    // 상수
    VENTURE_ANNUAL_EXEMPTION_LIMIT,
    VENTURE_CUMULATIVE_EXEMPTION_LIMIT,

    // 핵심 함수
    computeVentureExemption,
    computeVentureExemptionForMultipleEntries,
  };

  // 브라우저 / Node.js 양쪽 지원
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = VentureExemptionCalculator;
  } else {
    global.VentureExemptionCalculator = VentureExemptionCalculator;
  }

}(typeof window !== 'undefined' ? window : global));
