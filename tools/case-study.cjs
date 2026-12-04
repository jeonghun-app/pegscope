// Reproduce the case study from the checked-in capture; no API calls or packages.
const fs = require('node:fs');
const path = require('node:path');
const { analyze } = require('../metrics.js');

const data = path.join(__dirname, '..', 'data');
const read = name => JSON.parse(fs.readFileSync(path.join(data, name), 'utf8'));
const snapshot = read('snapshot.json');
const reference = read('reference.json');
const refs = reference.points.slice().sort((a, b) => a.t - b.t);
const atOrBefore = iso => {
  const t = Date.parse(iso) / 1000;
  const point = refs.filter(p => p.t <= t).at(-1);
  return point && t - point.t <= 4500 ? point : null;
};

const views = [5, 10, 25].map(thresholdBps => {
  const view = analyze(snapshot, { windowHours: 48, thresholdBps });
  const counts = { mixed: 0, isolated: 0, shared: 0, 'in-band': 0 };
  for (const row of view.history) {
    const name = { local: 'isolated', broad: 'shared' }[row.state] || row.state;
    counts[name]++;
  }
  return { thresholdBps, window: view.window, counts, view };
});
const widest = views[0].view.history.reduce((max, row) =>
  !max || row.spreadBps > max.spreadBps ? row : max, null);
const global = atOrBefore(widest.timestamp);
const result = {
  capturedAt: snapshot.capturedAt,
  venueDexes: snapshot.pools.map(pool => pool.dex),
  thresholds: views.map(({ thresholdBps, window, counts }) => ({
    thresholdBps, startExclusive: window.start, firstClose: views[0].view.history[0]?.timestamp,
    lastClose: views[0].view.history.at(-1)?.timestamp,
    expectedBars: window.expectedBars, alignedBars: window.alignedBars, counts
  })),
  widestSpread: {
    timestamp: widest.timestamp, spreadBps: widest.spreadBps,
    venues: widest.pools.map((mark, i) => ({ dex: snapshot.pools[i].dex,
      closeUsd: mark.priceUsd, deviationBps: mark.deviationBps })),
    medianDeviationBps: widest.medianDeviationBps,
    global: global && { timestamp: new Date(global.t * 1000).toISOString(),
      priceUsd: global.p, deviationBps: (global.p - 1) * 10000,
      medianMinusGlobalBps: widest.medianDeviationBps - (global.p - 1) * 10000 }
  },
  sources: { pools: snapshot.provider, global: reference.provider,
    globalUrl: reference.sourceUrl }
};
console.log(JSON.stringify(result, null, 2));
