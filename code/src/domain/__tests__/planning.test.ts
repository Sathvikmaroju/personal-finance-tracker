import * as planning from '../planning';

describe('Phase 5 contracts (Phase 5 Task 2)', () => {
  it('CADENCE_MONTHS covers exactly the three cadences (G-45)', () => {
    expect(planning.CADENCE_MONTHS).toEqual({ monthly: 1, quarterly: 3, annual: 12 });
  });

  it('pins every constant to its decision', () => {
    expect({ ...planning }).toEqual({
      CADENCE_MONTHS: { monthly: 1, quarterly: 3, annual: 12 },
      MAX_DUE_DAY: 28,
      HORIZON_MONTHS: 12,
      MATCH_WINDOW_DAYS: 7,
      MATCH_TOLERANCE_PCT: 20,
      CARD_WINDOW_BEFORE_DAYS: 5,
      CARD_WINDOW_AFTER_DAYS: 7,
      PRICE_CHANGE_MIN_PCT: 5,
      PRICE_CHANGE_MIN_PAISE: 10_000,
      LINK_LOOKBACK_DAYS: 31,
      LINK_MAX: 20,
      PACE_FROM_DAY: 5,
      WARN_AFTER_DAY: 10,
      WARN_PACE_PCT: 125,
      WARN_OVERRUN_PAISE: 30_000,
      TYPICAL_MONTHS: 6,
      TYPICAL_LOOKBACK_MONTHS: 12,
      TYPICAL_MIN_MONTHS: 3,
      SUGGESTED_FIXED_PAISE: [500_000, 1_000_000],
      BUFFER_PRESETS_PAISE: [0, 100_000, 200_000, 500_000, 1_000_000],
      MOVE_TO_CARD_USES_CARD_TEST: true,
    });
  });
});
