import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ESTIMATE_MESSAGES,
  computeServiceStats,
  estimateForWaitingList,
  estimateFromPublicStatus,
  estimateWaitTime,
  formatWaitEstimateMessage,
  toBanglaDigits,
} from '../../lib/domain';

test('UNIT-01 Worked Example: serving 3 min, ahead 5, default 7 min -> point 39 min, 25-55 min rough estimate', () => {
  const est = estimateWaitTime({
    sessionStatus: 'open',
    tokenStatus: 'waiting',
    peopleAhead: 5,
    servingNumber: 1,
    servingElapsedSeconds: 180,
    defaultServiceSeconds: 420,
    recentServiceDurationsSec: [],
  });

  assert.deepEqual(est, {
    kind: 'range',
    loMin: 25,
    hiMin: 55,
    source: 'default',
  });

  const enMsg = formatWaitEstimateMessage(est, 'en');
  assert.equal(enMsg.headline, 'Estimated wait: 25–55 minutes');
  assert.equal(enMsg.noteKey, 'rough_estimate_note');
  assert.match(enMsg.note ?? '', /Rough estimate/);

  const bnMsg = formatWaitEstimateMessage(est, 'bn');
  assert.equal(bnMsg.headline, 'আনুমানিক অপেক্ষা: ২৫–৫৫ মিনিট');
  assert.equal(bnMsg.noteKey, 'rough_estimate_note');
});

test('UNIT-01 Sample size progression N=0,1,2 (default) vs N=3,5 (observed) and outlier trim', () => {
  const defaultSec = 420; // 7 min

  // N = 0, 1, 2 -> falls back to default (rough +-30%)
  for (const samples of [[], [300], [300, 360]]) {
    const stats = computeServiceStats(samples, defaultSec);
    assert.equal(stats.source, 'default');
    assert.equal(stats.muSeconds, 420);
  }

  // N = 3 -> observed (outlier trim NOT applied below 4)
  const n3 = computeServiceStats([300, 360, 420], defaultSec);
  assert.equal(n3.source, 'observed');
  assert.equal(n3.sampleSize, 3);
  assert.equal(n3.muSeconds, 360);
  assert.equal(Math.round(n3.sigmaSeconds), 60);

  // N = 4 with extreme outlier (3600s > 3*median) -> outlier trimmed, leaves 3 -> observed
  const n4Trim = computeServiceStats([300, 310, 320, 3600], defaultSec);
  assert.equal(n4Trim.source, 'observed');
  assert.equal(n4Trim.sampleSize, 3);
  assert.equal(n4Trim.muSeconds, 310);

  // N = 4 where outlier trim leaves < 3 valid -> reverts to default
  const n4DropBelow3 = computeServiceStats([300, 310, 3000, 3200], defaultSec);
  assert.equal(n4DropBelow3.source, 'default');
  assert.equal(n4DropBelow3.muSeconds, defaultSec);

  // N = 5 normal samples -> observed mean & stddev
  const n5 = computeServiceStats([360, 420, 480, 400, 440], defaultSec);
  assert.equal(n5.source, 'observed');
  assert.equal(n5.sampleSize, 5);
  assert.equal(n5.muSeconds, 420);
  assert.equal(n5.sigmaSeconds > 0, true);
});

test('UNIT-01 Edge cases: identical samples (10% floor), nobody serving, elapsed > mu, people_ahead 0, large ahead, <5 min rounding', () => {
  // Identical samples (sigma = 0) still produce non-degenerate range via 10% floor
  const identical = estimateWaitTime({
    sessionStatus: 'open',
    tokenStatus: 'waiting',
    peopleAhead: 4,
    servingNumber: 1,
    servingElapsedSeconds: 0,
    defaultServiceSeconds: 420,
    recentServiceDurationsSec: [600, 600, 600, 600],
  });
  assert.equal(identical.kind, 'range');
  assert.equal(identical.source, 'observed');
  assert.ok((identical.hiMin ?? 0) > (identical.loMin ?? 0));

  // Nobody serving & people_ahead = 0 -> point = 0 -> less_than_5
  const nobodyServingFirst = estimateWaitTime({
    sessionStatus: 'open',
    tokenStatus: 'waiting',
    peopleAhead: 0,
    servingNumber: null,
    servingElapsedSeconds: null,
    defaultServiceSeconds: 420,
  });
  assert.deepEqual(nobodyServingFirst, {
    kind: 'less_than_5',
    loMin: 0,
    hiMin: 5,
    source: 'default',
  });

  // Nobody serving & people_ahead = 2, observed mu = 10 min -> remaining_current = 0, point = 20 min
  const nobodyServingAhead2 = estimateWaitTime({
    sessionStatus: 'open',
    tokenStatus: 'waiting',
    peopleAhead: 2,
    servingNumber: null,
    servingElapsedSeconds: null,
    defaultServiceSeconds: 420,
    recentServiceDurationsSec: [600, 600, 600],
  });
  assert.deepEqual(nobodyServingAhead2, {
    kind: 'range',
    loMin: 15,
    hiMin: 25,
    source: 'observed',
  });

  // elapsed > mu triggers 0.25 * mu floor (e.g. elapsed 900s > mu 420s -> 105s = 1.75 min < 5 min)
  const overMu = estimateWaitTime({
    sessionStatus: 'open',
    tokenStatus: 'waiting',
    peopleAhead: 0,
    servingNumber: 1,
    servingElapsedSeconds: 900,
    defaultServiceSeconds: 420,
    recentServiceDurationsSec: [420, 420, 420],
  });
  assert.deepEqual(overMu, {
    kind: 'less_than_5',
    loMin: 0,
    hiMin: 5,
    source: 'observed',
  });

  // Large people_ahead (e.g. 50) computes finite, rounded bounds cleanly
  const largeAhead = estimateWaitTime({
    sessionStatus: 'open',
    tokenStatus: 'waiting',
    peopleAhead: 50,
    servingNumber: 1,
    servingElapsedSeconds: 0,
    defaultServiceSeconds: 420,
    recentServiceDurationsSec: [540, 600, 660, 600, 600],
  });
  assert.equal(largeAhead.kind, 'range');
  assert.equal(largeAhead.source, 'observed');
  assert.ok((largeAhead.loMin ?? 0) >= 450);
  assert.ok((largeAhead.hiMin ?? 0) <= 600);
  assert.equal((largeAhead.loMin ?? 0) % 5, 0);
  assert.equal((largeAhead.hiMin ?? 0) % 5, 0);
});

test('UNIT-01 Session & terminal token states take precedence and return deterministic message keys', () => {
  assert.deepEqual(
    estimateWaitTime({
      sessionStatus: 'paused',
      tokenStatus: 'waiting',
      peopleAhead: 3,
      defaultServiceSeconds: 420,
    }),
    { kind: 'session_paused' },
  );

  assert.deepEqual(
    estimateWaitTime({
      sessionStatus: 'closed',
      tokenStatus: 'waiting',
      peopleAhead: 3,
      defaultServiceSeconds: 420,
    }),
    { kind: 'session_closed' },
  );

  assert.deepEqual(
    estimateWaitTime({
      sessionStatus: 'open',
      tokenStatus: 'serving',
      peopleAhead: 0,
      defaultServiceSeconds: 420,
    }),
    { kind: 'serving_now' },
  );

  assert.deepEqual(
    estimateWaitTime({
      sessionStatus: 'closed',
      tokenStatus: 'completed',
      peopleAhead: 0,
      defaultServiceSeconds: 420,
    }),
    { kind: 'completed' },
  );

  assert.deepEqual(
    estimateWaitTime({
      sessionStatus: 'open',
      tokenStatus: 'skipped',
      peopleAhead: 0,
      defaultServiceSeconds: 420,
    }),
    { kind: 'skipped' },
  );

  assert.deepEqual(
    estimateWaitTime({
      sessionStatus: 'closed',
      tokenStatus: 'cancelled',
      peopleAhead: 0,
      defaultServiceSeconds: 420,
    }),
    { kind: 'cancelled' },
  );
});

test('estimateForWaitingList orders by sort_seq, avoids double-counting serving token, and matches estimateFromPublicStatus', () => {
  const nowMs = Date.parse('2026-11-27T08:33:00.000Z');
  const startedAt = '2026-11-27T08:30:00.000Z'; // 180s elapsed

  const list = estimateForWaitingList({
    sessionStatus: 'open',
    servingToken: { token_number: 1, serving_started_at: startedAt },
    waitingTokens: [
      { id: 't3', token_number: 3, sort_seq: 3 },
      { id: 't2', token_number: 2, sort_seq: 2 },
      { id: 't4', token_number: 7, sort_seq: 7 },
    ],
    defaultServiceSeconds: 420,
    recentServiceDurationsSec: [],
    nowMs,
  });

  assert.deepEqual(
    list.map((i) => ({ id: i.tokenId, ahead: i.peopleAhead })),
    [
      { id: 't2', ahead: 0 },
      { id: 't3', ahead: 1 },
      { id: 't4', ahead: 2 },
    ],
  );

  // Verify estimateFromPublicStatus with people_ahead=2 matches list[2] (same elapsed 180s)
  const pubEst = estimateFromPublicStatus(
    {
      found: true,
      org_name: 'Test Clinic',
      channel: '00001111222233334444555566667777',
      session_status: 'open',
      session_version: 5,
      token_number: 7,
      token_status: 'waiting',
      serving_number: 1,
      serving_elapsed_seconds: 180,
      people_ahead: 2,
      sample_size: 0,
      avg_service_seconds: null,
      service_stddev_seconds: 0,
      default_service_seconds: 420,
      near_turn_threshold: 3,
      server_time: '2026-11-27T08:33:00.000Z',
    },
    nowMs,
  );
  assert.deepEqual(list[2].estimate, pubEst);
});

test('Bangla numerals helper and EN/BN message dictionaries provide complete keyed UI copy', () => {
  assert.equal(toBanglaDigits(0), '০');
  assert.equal(toBanglaDigits('25–55'), '২৫–৫৫');
  assert.equal(toBanglaDigits('Token #1904'), 'Token #১৯০৪');

  assert.equal(
    ESTIMATE_MESSAGES.en.near_turn_alert(2),
    'Almost your turn — only 2 people ahead.',
  );
  assert.equal(
    ESTIMATE_MESSAGES.bn.near_turn_alert(2),
    'আপনার পালা প্রায় চলে এসেছে — সামনে মাত্র ২ জন।',
  );
  assert.equal(ESTIMATE_MESSAGES.en.people_ahead(0), 'No one ahead of you');
  assert.equal(ESTIMATE_MESSAGES.bn.people_ahead(0), 'আপনার সামনে কেউ নেই');
  assert.equal(
    formatWaitEstimateMessage({ kind: 'less_than_5', loMin: 0, hiMin: 5, source: 'observed' }, 'bn')
      .headline,
    'আনুমানিক অপেক্ষা: ৫ মিনিটের কম',
  );
});
