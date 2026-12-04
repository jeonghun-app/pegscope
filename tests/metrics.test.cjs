const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const { analyze } = require('../metrics.js');

const end = Date.parse('2026-12-04T12:05:00.000Z') / 1000;
const step = 300;

function snapshot(candlesByPool, capturedAt = '2026-12-04T12:05:30.000Z') {
  return {
    version: 1, capturedAt, intervalMinutes: 5,
    pools: ['A', 'B', 'C'].map((id, i) => ({
      id, dex: `DEX${id}`, name: `Pool ${id}`,
      liquidityUsd: 1000 + i, volume24hUsd: 100 + i,
      poolUrl: `https://example.test/${id}`, sourceUrl: 'https://example.test/source',
      candles: candlesByPool[i].map(([t, p]) => ({ t, p, v: null }))
    }))
  };
}

const opts = { windowHours: 24, thresholdBps: 5 };

test('signed deviations, spread, median, and an isolated outlier', () => {
  const result = analyze(snapshot([
    [[end, 1.0001]], [[end, 1.0002]], [[end, 0.998]]
  ]), opts);
  assert.deepEqual(result.latest.pools.map((p) => p.deviationBps), [1, 2, -20]);
  assert.equal(result.latest.spreadBps, 22);
  assert.equal(result.latest.medianDeviationBps, 1);
  assert.equal(result.headline.state, 'local');
  assert.equal(result.headline.direction, 'below');
  assert.equal(result.coverage.alignedBars, 1);
  assert.equal(result.coverage.expectedBars, 288);
});

test('broad same-direction moves and mixed moves are distinct', () => {
  const broad = analyze(snapshot([
    [[end, 1.0006]], [[end, 1.0008]], [[end, 1]]
  ]), opts);
  assert.deepEqual([broad.headline.state, broad.headline.direction], ['broad', 'above']);
  const mixed = analyze(snapshot([
    [[end, 1.0006]], [[end, 0.9994]], [[end, 1]]
  ]), opts);
  assert.deepEqual([mixed.headline.state, mixed.headline.direction], ['mixed', 'mixed']);
});

test('only exactly aligned timestamps count; stale history never populates latest', () => {
  const result = analyze(snapshot([
    [[end - step, 1.001], [end, 1.002]],
    [[end - step, 1.001], [end - step * 2, 1.002]],
    [[end - step, 1.001], [end, 1.002]]
  ]), opts);
  assert.equal(result.coverage.alignedBars, 1);
  assert.equal(result.history[0].timestamp, '2026-12-04T12:00:00.000Z');
  assert.equal(result.latest.timestamp, null);
  assert.equal(result.latest.spreadBps, null);
  assert.ok(result.latest.pools.every((p) => p.priceUsd === null));
  assert.equal(result.headline.state, 'insufficient');
  assert.equal(result.event.timestamp, '2026-12-04T12:00:00.000Z');
});

test('empty synchronized coverage has explicit insufficient state', () => {
  const result = analyze(snapshot([[], [[end, 1]], [[end, 1]]]), opts);
  assert.equal(result.status, 'insufficient');
  assert.deepEqual(result.history, []);
  assert.equal(result.event.timestamp, null);
  assert.equal(result.coverage.missingBars, 288);
});

test('exact threshold is in-band; a small excess is out-of-band', () => {
  const within = analyze(snapshot([
    [[end, 1.0005]], [[end, 1]], [[end, 1]]
  ]), opts);
  assert.equal(within.latest.pools[0].deviationBps, 5);
  assert.equal(within.headline.state, 'in-band');
  const beyond = analyze(snapshot([
    [[end, 1.00050001]], [[end, 1]], [[end, 1]]
  ]), opts);
  assert.equal(beyond.headline.state, 'local');
});

test('window boundaries and 48-hour coverage exclude the start and future bars', () => {
  const start = end - 48 * 3600;
  const result = analyze(snapshot([
    [[start, 1.1], [start + step, 1], [end, 1], [end + step, 1.1]],
    [[start, 1.1], [start + step, 1], [end, 1], [end + step, 1.1]],
    [[start, 1.1], [start + step, 1], [end, 1], [end + step, 1.1]]
  ]), { windowHours: 48, thresholdBps: 25 });
  assert.equal(result.coverage.expectedBars, 576);
  assert.equal(result.coverage.alignedBars, 2);
  assert.deepEqual(result.history.map((row) => row.timestamp), [
    '2026-12-02T12:10:00.000Z', '2026-12-04T12:05:00.000Z'
  ]);
  assert.equal(result.latest.timestamp, '2026-12-04T12:05:00.000Z');
});

test('duplicate and off-grid candles fail instead of silently merging data', () => {
  assert.throws(() => analyze(snapshot([
    [[end, 1], [end, 1]], [[end, 1]], [[end, 1]]
  ]), opts), /Duplicate/);
  assert.throws(() => analyze(snapshot([
    [[end + 1, 1]], [[end, 1]], [[end, 1]]
  ]), opts), /aligned/);
});

test('browser script exposes window.PegMetrics without dependencies', () => {
  const context = { window: {} };
  context.globalThis = context.window;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'metrics.js'), 'utf8'), context);
  assert.equal(typeof context.window.PegMetrics.analyze, 'function');
});
