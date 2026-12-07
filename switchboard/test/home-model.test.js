import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.window = { matchMedia: () => ({ matches: false }) };
const { selectHomeModel, HOME_MODEL_ID } = await import('../public/js/models.js');

function group(id, type, models) {
  return { provider: { id, type, name: id }, models: models.map((modelId) => ({ id: modelId, label: modelId })) };
}

test('home model keeps looking past a Claude connection that does not list Opus', () => {
  const picked = selectHomeModel([
    group('first', 'anthropic', ['claude-test-1']),
    group('second', 'anthropic', ['claude-opus-5-5']),
    group('chat', 'chat', ['other']),
  ]);
  assert.equal(picked.providerId, 'second');
  assert.equal(picked.id, HOME_MODEL_ID);
});

test('home model pins Opus to the first Claude connection only after every list misses it', () => {
  const picked = selectHomeModel([
    group('first', 'anthropic', ['claude-test-1']),
    group('second', 'anthropic', ['claude-sonnet-5-5']),
  ]);
  assert.equal(picked.providerId, 'first');
  assert.equal(picked.id, HOME_MODEL_ID);
  assert.equal(picked.label, 'Claude Opus 5.5');
});

test('an opus series id on a later connection is used when the exact id is absent', () => {
  const picked = selectHomeModel([
    group('first', 'anthropic', []),
    group('second', 'anthropic', ['claude-opus-5']),
  ]);
  assert.equal(picked.providerId, 'second');
  assert.equal(picked.id, 'claude-opus-5');
});
