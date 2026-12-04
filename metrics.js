/* PegScope v1: deterministic, venue-synchronized USDC/USD observations. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.PegMetrics = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var HOUR = 3600;
  var ROUND = 1000000;

  function rounded(value) {
    return Math.round((value + Number.EPSILON) * ROUND) / ROUND;
  }

  function iso(seconds) {
    return new Date(seconds * 1000).toISOString();
  }

  function deviation(price) {
    return rounded((price - 1) * 10000);
  }

  function classify(marks, threshold) {
    var above = marks.filter(function (mark) { return mark.deviationBps > threshold; }).length;
    var below = marks.filter(function (mark) { return mark.deviationBps < -threshold; }).length;
    if (above && below) return { state: 'mixed', direction: 'mixed' };
    if (!above && !below) return { state: 'in-band', direction: null };
    return {
      state: above + below >= 2 ? 'broad' : 'local',
      direction: above ? 'above' : 'below'
    };
  }

  function validate(snapshot, options) {
    if (!snapshot || snapshot.version !== 1 || !Array.isArray(snapshot.pools) || snapshot.pools.length !== 3) {
      throw new TypeError('Expected snapshot v1 with exactly three pools');
    }
    if (!options || [24, 48].indexOf(options.windowHours) < 0 || [5, 10, 25].indexOf(options.thresholdBps) < 0) {
      throw new TypeError('Expected windowHours 24 or 48 and thresholdBps 5, 10, or 25');
    }
    var asOfMs = Date.parse(snapshot.capturedAt);
    if (!Number.isFinite(asOfMs) || typeof snapshot.capturedAt !== 'string' || !/^\d{4}-\d\d-\d\dT/.test(snapshot.capturedAt)) {
      throw new TypeError('capturedAt must be an ISO timestamp');
    }
    var interval = snapshot.intervalMinutes;
    if (!Number.isInteger(interval) || interval <= 0 || 60 % interval !== 0) {
      throw new TypeError('intervalMinutes must divide one hour');
    }
    var ids = new Set();
    var dexes = new Set();
    snapshot.pools.forEach(function (pool) {
      if (!pool || typeof pool.id !== 'string' || !pool.id || typeof pool.dex !== 'string' || !pool.dex ||
          typeof pool.name !== 'string' || !Array.isArray(pool.candles)) {
        throw new TypeError('Each pool needs id, dex, name, and candles');
      }
      if (ids.has(pool.id) || dexes.has(pool.dex)) throw new TypeError('Pool ids and DEXs must be unique');
      ids.add(pool.id);
      dexes.add(pool.dex);
      ['liquidityUsd', 'volume24hUsd'].forEach(function (field) {
        if (!Number.isFinite(pool[field]) || pool[field] < 0) throw new TypeError(field + ' must be nonnegative');
      });
      ['poolUrl', 'sourceUrl'].forEach(function (field) {
        if (typeof pool[field] !== 'string') throw new TypeError(field + ' must be a string');
      });
    });
    return { asOfSeconds: asOfMs / 1000, step: interval * 60 };
  }

  function analyze(snapshot, options) {
    var settings = validate(snapshot, options);
    var step = settings.step;
    var end = Math.floor(settings.asOfSeconds / step) * step;
    var expected = options.windowHours * HOUR / step;
    var start = end - expected * step;
    var maps = snapshot.pools.map(function (pool) {
      var map = new Map();
      pool.candles.forEach(function (candle) {
        if (!candle || !Number.isInteger(candle.t) || candle.t % step !== 0 ||
            !Number.isFinite(candle.p) || candle.p <= 0 ||
            !(candle.v === null || (Number.isFinite(candle.v) && candle.v >= 0))) {
          throw new TypeError('Candles need aligned epoch-second t, positive p, and nonnegative or null v');
        }
        if (map.has(candle.t)) throw new TypeError('Duplicate candle timestamp in pool ' + pool.id);
        if (candle.t > start && candle.t <= end) map.set(candle.t, candle.p);
      });
      return map;
    });
    var history = [];
    for (var t = start + step; t <= end; t += step) {
      if (!maps.every(function (map) { return map.has(t); })) continue;
      var marks = snapshot.pools.map(function (pool, i) {
        var price = maps[i].get(t);
        return { id: pool.id, priceUsd: price, deviationBps: deviation(price) };
      });
      var sorted = marks.map(function (mark) { return mark.deviationBps; }).sort(function (a, b) { return a - b; });
      var kind = classify(marks, options.thresholdBps);
      history.push({
        timestamp: iso(t), pools: marks,
        spreadBps: rounded((Math.max.apply(null, marks.map(function (mark) { return mark.priceUsd; })) -
          Math.min.apply(null, marks.map(function (mark) { return mark.priceUsd; }))) * 10000),
        medianDeviationBps: sorted[1], state: kind.state, direction: kind.direction
      });
    }
    var latestRow = history.length && history[history.length - 1].timestamp === iso(end) ? history[history.length - 1] : null;
    var latestMarks = snapshot.pools.map(function (pool, i) {
      var mark = latestRow ? latestRow.pools[i] : null;
      return {
        id: pool.id, dex: pool.dex, name: pool.name,
        priceUsd: mark ? mark.priceUsd : null,
        deviationBps: mark ? mark.deviationBps : null,
        liquidityUsd: pool.liquidityUsd, volume24hUsd: pool.volume24hUsd,
        poolUrl: pool.poolUrl, sourceUrl: pool.sourceUrl
      };
    });
    var state = latestRow ? latestRow.state : 'insufficient';
    var direction = latestRow ? latestRow.direction : null;
    var eventRow = null;
    for (var j = history.length - 1; j >= 0; j--) {
      if (history[j].state !== 'in-band') { eventRow = history[j]; break; }
    }
    if (!eventRow && history.length) eventRow = history[history.length - 1];
    var label = {
      'in-band': 'All three venues are within the selected band.',
      local: 'One venue is outside the selected band.',
      broad: 'At least two venues move beyond the band in the same direction.',
      mixed: 'Venues show opposite-direction moves beyond the band.',
      insufficient: 'No fully aligned observation in the latest expected bucket.'
    };
    var aligned = history.length;
    return {
      version: 1,
      status: aligned === 0 ? 'insufficient' : aligned === expected ? 'ok' : 'partial',
      asOf: new Date(settings.asOfSeconds * 1000).toISOString(),
      window: {
        hours: options.windowHours, thresholdBps: options.thresholdBps,
        start: iso(start), end: iso(end), intervalMinutes: snapshot.intervalMinutes,
        expectedBars: expected, alignedBars: aligned
      },
      headline: { state: state, text: label[state], timestamp: latestRow ? latestRow.timestamp : null, direction: direction },
      latest: {
        timestamp: latestRow ? latestRow.timestamp : null,
        pools: latestMarks,
        spreadBps: latestRow ? latestRow.spreadBps : null,
        medianDeviationBps: latestRow ? latestRow.medianDeviationBps : null
      },
      history: history,
      event: {
        timestamp: eventRow ? eventRow.timestamp : null,
        state: eventRow ? eventRow.state : 'insufficient',
        direction: eventRow ? eventRow.direction : null,
        spreadBps: eventRow ? eventRow.spreadBps : null,
        medianDeviationBps: eventRow ? eventRow.medianDeviationBps : null
      },
      coverage: {
        expectedBars: expected, alignedBars: aligned,
        missingBars: expected - aligned, ratio: rounded(aligned / expected)
      }
    };
  }

  return { analyze: analyze };
});
