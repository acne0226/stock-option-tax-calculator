/**
 * 스톡옵션 행사 내역 상태 관리 모듈
 * Stock Option Exercise Entry — Data Model & State Management
 *
 * 최대 10건의 행사 내역을 중앙화된 데이터 모델로 관리합니다.
 * 2026년 한국 세법 기준
 *
 * @module ExerciseState
 */

'use strict';

// ============================================================
// 상수 (Constants)
// ============================================================

/** 최대 행사 내역 수 (Maximum exercise entries) */
const MAX_EXERCISE_ENTRIES = 10;

/** 행사 연도 기본값 */
const DEFAULT_EXERCISE_YEAR = 2026;

// ============================================================
// 데이터 모델 (Data Model)
// ============================================================

/**
 * @typedef {Object} ExerciseEntry
 * @property {number}  id            - 고유 식별자 (양수 정수, 단조 증가)
 * @property {number}  exercisePrice - 행사가격 (원/주, >= 0; 0 = 미입력)
 * @property {number}  marketPrice   - 행사일 기준 시가 (원/주; 0 = 미입력)
 * @property {number}  shares        - 행사 주식수 (주; 0 = 미입력)
 * @property {number}  exerciseYear  - 행사연도 (예: 2026)
 * @property {boolean} isVenture     - 벤처기업 비과세 특례 적용 여부
 * @property {boolean} isListed      - 상장주식 여부 (false = 비상장)
 * @property {number}  salePrice     - 매각가격 (원/주; 0 = 미입력 → 시가로 대체)
 */

/**
 * 기본값이 설정된 새 ExerciseEntry 객체를 생성합니다.
 *
 * @param {number} id - 고유 식별자
 * @returns {ExerciseEntry}
 */
function createDefaultEntry(id) {
  return {
    id,
    exercisePrice: 0,              // 행사가격 (원/주) — 미입력 시 0
    marketPrice:   0,              // 행사일 시가 (원/주) — 필수 입력
    shares:        0,              // 행사 주식수 — 필수 입력
    exerciseYear:  DEFAULT_EXERCISE_YEAR,
    isVenture:     false,          // 벤처기업 비과세 특례: 기본 미적용
    isListed:      false,          // 상장 여부: 기본 비상장
    salePrice:     0,              // 매각가격 — 0이면 시가로 대체
  };
}

// ============================================================
// 내부 상태 (Internal State)
// ============================================================

/** @type {ExerciseEntry[]} */
let _entries = [];

/** 단조 증가 ID 카운터 (삭제 후 재사용 없음) */
let _nextId = 1;

// ============================================================
// 공개 CRUD 함수 (Public CRUD Functions)
// ============================================================

/**
 * 현재 상태의 읽기 전용 스냅샷을 반환합니다.
 *
 * @returns {{ entries: ExerciseEntry[], count: number, maxReached: boolean }}
 */
function getState() {
  return {
    entries:    _entries.map(shallowCopy),
    count:      _entries.length,
    maxReached: _entries.length >= MAX_EXERCISE_ENTRIES,
  };
}

/**
 * 새 행사 내역을 추가합니다. (최대 10건 제한)
 *
 * @param {Partial<ExerciseEntry>} [overrides={}] - 기본값 덮어쓰기 (선택적)
 * @returns {{ success: boolean, entry?: ExerciseEntry, error?: string }}
 */
function addEntry(overrides) {
  if (_entries.length >= MAX_EXERCISE_ENTRIES) {
    return {
      success: false,
      error:   '최대 ' + MAX_EXERCISE_ENTRIES + '건까지만 입력할 수 있습니다.',
    };
  }

  const id    = _nextId++;
  const entry = Object.assign(createDefaultEntry(id), overrides || {});
  _entries.push(entry);

  _notify('add', shallowCopy(entry));
  return { success: true, entry: shallowCopy(entry) };
}

/**
 * 지정 ID의 행사 내역을 삭제합니다.
 *
 * @param {number} id
 * @returns {{ success: boolean, error?: string }}
 */
function deleteEntry(id) {
  const idx = _entries.findIndex(function(e) { return e.id === id; });
  if (idx === -1) {
    return { success: false, error: 'ID ' + id + ' 항목을 찾을 수 없습니다.' };
  }

  var removed = _entries.splice(idx, 1)[0];
  _notify('delete', { id: removed.id });
  return { success: true };
}

/**
 * 행사 내역의 특정 필드를 업데이트합니다.
 * 숫자 필드는 자동으로 정수로 변환되며, 불리언 필드는 Boolean()으로 변환됩니다.
 *
 * @param {number} id    - 대상 항목 ID
 * @param {string} field - 업데이트할 필드명
 * @param {*}      value - 새 값
 * @returns {{ success: boolean, entry?: ExerciseEntry, error?: string }}
 */
function updateEntry(id, field, value) {
  var entry = _entries.find(function(e) { return e.id === id; });
  if (!entry) {
    return { success: false, error: 'ID ' + id + ' 항목을 찾을 수 없습니다.' };
  }

  if (!_VALID_FIELDS.has(field)) {
    return { success: false, error: '알 수 없는 필드: ' + field };
  }

  entry[field] = _coerce(field, value);
  _notify('update', shallowCopy(entry));
  return { success: true, entry: shallowCopy(entry) };
}

/**
 * 특정 ID의 행사 내역을 읽습니다. (복사본 반환)
 *
 * @param {number} id
 * @returns {ExerciseEntry|null}
 */
function getEntry(id) {
  var entry = _entries.find(function(e) { return e.id === id; });
  return entry ? shallowCopy(entry) : null;
}

/**
 * 시가와 주식수가 모두 입력된 유효한 항목만 반환합니다.
 * 계산 실행 시 이 함수를 사용합니다.
 *
 * @returns {ExerciseEntry[]}
 */
function getValidEntries() {
  return _entries
    .filter(function(e) { return e.marketPrice > 0 && e.shares > 0; })
    .map(shallowCopy);
}

/**
 * 모든 항목의 벤처기업 비과세 여부를 일괄 설정합니다.
 * (벤처기업 전역 체크박스 동기화에 사용)
 *
 * @param {boolean} isVenture
 */
function setAllVenture(isVenture) {
  var flag = Boolean(isVenture);
  _entries.forEach(function(e) { e.isVenture = flag; });
  _notify('bulk-venture', { isVenture: flag });
}

/**
 * 모든 항목을 삭제하고 카운터를 초기화합니다.
 */
function clearAll() {
  _entries = [];
  _nextId  = 1;
  _notify('clear', null);
}

// ============================================================
// 유효성 검사 (Validation)
// ============================================================

/**
 * 계산 실행 전 입력 유효성을 검사합니다.
 *
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validate() {
  var errors = [];

  if (_entries.length === 0) {
    errors.push('행사 내역을 1건 이상 입력해 주세요.');
    return { valid: false, errors: errors };
  }

  _entries.forEach(function(e, i) {
    var label = '행사 내역 #' + (i + 1);
    if (e.marketPrice <= 0) {
      errors.push(label + ': 행사일 시가를 입력해 주세요.');
    }
    if (e.shares <= 0) {
      errors.push(label + ': 행사 주식수를 입력해 주세요.');
    }
  });

  return { valid: errors.length === 0, errors: errors };
}

// ============================================================
// 타입 변환 유틸 (Type Coercion Utilities)
// ============================================================

/** 숫자 필드 집합 */
var _NUMERIC_FIELDS  = new Set(['exercisePrice', 'marketPrice', 'shares', 'exerciseYear', 'salePrice']);
/** 불리언 필드 집합 */
var _BOOLEAN_FIELDS  = new Set(['isVenture', 'isListed']);
/** 모든 유효 필드 집합 */
var _VALID_FIELDS    = new Set([
  'exercisePrice', 'marketPrice', 'shares', 'exerciseYear',
  'isVenture', 'isListed', 'salePrice',
]);

/**
 * 필드 타입에 맞게 값을 변환합니다.
 *
 * @param {string} field
 * @param {*}      value
 * @returns {number|boolean}
 */
function _coerce(field, value) {
  if (_BOOLEAN_FIELDS.has(field)) {
    return Boolean(value);
  }
  // Numeric fields: strip non-digits (commas etc.) then parse
  var raw = (typeof value === 'string')
    ? parseInt(value.replace(/[^0-9]/g, ''), 10)
    : Math.trunc(Number(value));
  return isNaN(raw) ? 0 : Math.max(0, raw);
}

// ============================================================
// 변경 알림 — 구독/발행 (Change Notification — Pub/Sub)
// ============================================================

/** @type {Array<function({type: string, payload: *, state: object}): void>} */
var _listeners = [];

/**
 * 상태 변경 리스너를 등록합니다.
 *
 * @param {function} listener - 이벤트 핸들러 ({ type, payload, state })
 * @returns {function} 구독 해제 함수
 */
function subscribe(listener) {
  _listeners.push(listener);
  return function unsubscribe() {
    var idx = _listeners.indexOf(listener);
    if (idx !== -1) { _listeners.splice(idx, 1); }
  };
}

/**
 * 내부 변경 알림 발행
 *
 * @param {string} type
 * @param {*}      payload
 */
function _notify(type, payload) {
  var event = { type: type, payload: payload, state: getState() };
  _listeners.forEach(function(fn) {
    try { fn(event); } catch (err) { console.error('[ExerciseState] listener error:', err); }
  });
}

// ============================================================
// 유틸 (Utilities)
// ============================================================

/**
 * 얕은 복사 (Shallow Copy)
 * @param {object} obj
 * @returns {object}
 */
function shallowCopy(obj) {
  return Object.assign({}, obj);
}

// ============================================================
// 공개 API (Public API)
// ============================================================

/**
 * ExerciseState — 전역 스톡옵션 행사 내역 상태 관리 모듈
 *
 * 사용 예:
 *   ExerciseState.addEntry();
 *   ExerciseState.updateEntry(id, 'marketPrice', 50000);
 *   ExerciseState.deleteEntry(id);
 *   var valid = ExerciseState.getValidEntries();
 *
 * 이벤트 구독:
 *   var unsub = ExerciseState.subscribe(function(event) {
 *     console.log(event.type, event.state.entries);
 *   });
 *   unsub(); // 구독 해제
 */
window.ExerciseState = Object.freeze({
  // 상수
  MAX_EXERCISE_ENTRIES:  MAX_EXERCISE_ENTRIES,
  DEFAULT_EXERCISE_YEAR: DEFAULT_EXERCISE_YEAR,

  // 팩토리
  createDefaultEntry: createDefaultEntry,

  // CRUD
  addEntry:        addEntry,
  deleteEntry:     deleteEntry,
  updateEntry:     updateEntry,
  getEntry:        getEntry,
  getState:        getState,
  getValidEntries: getValidEntries,
  clearAll:        clearAll,

  // 일괄 업데이트
  setAllVenture: setAllVenture,

  // 유효성 검사
  validate: validate,

  // 구독
  subscribe: subscribe,
});
