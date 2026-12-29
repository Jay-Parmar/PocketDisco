import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {estimateClock, playbackPosition, roomTracks, TEST_CATALOG_ID} from '../src/index.ts';

const playing = {
  item_id: 'generated-pulse' as const,
  status: 'playing' as const,
  revision: 5,
  anchor_position_ms: 5000,
  anchor_server_time_ms: 100_000,
};

test('playback follows the server anchor without running early or past the clip', () => {
  assert.equal(playbackPosition(playing, 98_000), 5000);
  assert.equal(playbackPosition(playing, 100_000), 5000);
  assert.equal(playbackPosition(playing, 100_800), 5800);
  assert.equal(playbackPosition(playing, 130_000), 24_000);
  assert.equal(playbackPosition({...playing, status: 'paused'}, 130_000), 5000);
});

test('room tracks match the reviewed catalog credits and presentation lengths', () => {
  const path = new URL('../../../assets/test-audio/catalog.json', import.meta.url);
  const catalog = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(TEST_CATALOG_ID, catalog.catalog_id);
  assert.equal(Object.keys(roomTracks).length, catalog.tracks.length + 1);
  for (const track of catalog.tracks) {
    assert.deepEqual(roomTracks[track.id], {
      title: track.title, artist: track.artist, sourcePage: track.source_page, durationMs: track.duration_ms,
    });
    const timeline = {...playing, item_id: track.id};
    assert.equal(playbackPosition(timeline, 130_000), 35_000);
    assert.equal(playbackPosition(timeline, 400_000), track.duration_ms);
  }
});

test('clock uses the midpoint and median offset of the three fastest samples', () => {
  const samples = [
    {sentMs: 0, receivedMs: 300, serverMs: 11_000},
    {sentMs: 300, receivedMs: 310, serverMs: 10_305},
    {sentMs: 310, receivedMs: 318, serverMs: 10_314},
    {sentMs: 318, receivedMs: 330, serverMs: 55_000},
    {sentMs: 330, receivedMs: 700, serverMs: 11_500},
  ];
  const original = structuredClone(samples);
  assert.deepEqual(estimateClock(samples), {offsetMs: 10_000, uncertaintyMs: 5});
  assert.deepEqual(samples, original);
});

test('a clock needs three usable samples and rejects inverted or invalid times', () => {
  const valid = {sentMs: 25, receivedMs: 32, serverMs: 10};
  assert.equal(estimateClock([]), null);
  for (const invalid of [
    {...valid, sentMs: -1}, {...valid, receivedMs: 24},
    {...valid, receivedMs: Infinity}, {...valid, serverMs: NaN},
    {...valid, serverMs: Number.MAX_SAFE_INTEGER + 1},
  ]) {
    assert.equal(estimateClock([valid, invalid, valid]), null);
  }
  assert.deepEqual(estimateClock([valid, valid, valid]), {offsetMs: -18.5, uncertaintyMs: 3.5});
});

test('uncertainty increases with offset disagreement even when latency is low', () => {
  const estimates = [2000, 2400, 3200].map(serverMs => ({sentMs: 10, receivedMs: 12, serverMs}));
  const result = estimateClock(estimates);
  assert.equal(result?.offsetMs, 2389);
  assert.ok(result && result.uncertaintyMs >= 400);
});
