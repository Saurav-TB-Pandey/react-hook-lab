const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const TestRenderer = require('react-test-renderer');
const { act } = TestRenderer;
const hooks = require('../..');
const { useSharedState } = hooks;

test('useSharedState initializes, reads, and updates state', () => {
  let latestState;
  
  function TestComponent() {
    latestState = hooks.useSharedState('test-key', 'initial');
    return null;
  }

  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(TestComponent));
  });

  assert.equal(latestState[0], 'initial');

  act(() => {
    latestState[1]('updated');
  });

  assert.equal(latestState[0], 'updated');
});

test('useSharedState respects enabled flag', () => {
  let latestStateA;
  let latestStateB;
  
  function TestComponentA() {
    latestStateA = hooks.useSharedState('test-enabled', 'initial', { enabled: true });
    return null;
  }

  function TestComponentB() {
    latestStateB = hooks.useSharedState('test-enabled', 'initial', { enabled: false });
    return null;
  }

  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement('div', null, React.createElement(TestComponentA), React.createElement(TestComponentB)));
  });

  assert.equal(latestStateA[0], 'initial');
  assert.equal(latestStateB[0], 'initial');

  act(() => {
    latestStateA[1]('updated');
  });

  // A should update
  assert.equal(latestStateA[0], 'updated');
  // B should NOT receive the update because it is disabled
  assert.equal(latestStateB[0], 'initial');
});

test('useSharedState disabled with a lazy object initializer does not loop', () => {
  let renders = 0;
  let initCalls = 0;
  let latest;

  function TestComponent() {
    renders++;
    [latest] = useSharedState(
      'regression:disabled-lazy',
      () => {
        initCalls++;
        return { a: 1 };
      },
      { enabled: false }
    );
    return null;
  }

  TestRenderer.act(() => {
    TestRenderer.create(React.createElement(TestComponent));
  });

  assert.deepEqual(latest, { a: 1 });
  assert.equal(initCalls, 1);
  assert.ok(renders < 5, `expected a handful of renders, got ${renders}`);
});

test('React 16.8/17 useSyncExternalStore fallback subscribes and updates without a DOM', () => {
  const { renderToString } = require('react-dom/server');
  const modPath = require.resolve('../../dist/src/internal/useSyncExternalStoreCompat');
  const original = React.useSyncExternalStore;

  // Load the compat module as if running on React < 18 (no built-in useSyncExternalStore).
  delete require.cache[modPath];
  delete React.useSyncExternalStore;
  let compat;
  try {
    compat = require(modPath).useSyncExternalStoreCompat;
  } finally {
    React.useSyncExternalStore = original;
    delete require.cache[modPath];
  }
  assert.notEqual(compat, original, 'fallback should be selected when the built-in is missing');

  let value = 'a';
  const listeners = new Set();
  const subscribe = (listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  const getSnapshot = () => value;
  const getServerSnapshot = () => 'server';

  // Client without a DOM (React Native / test renderer): live value after mount, then updates.
  let latest;
  function Client() {
    latest = compat(subscribe, getSnapshot, getServerSnapshot);
    return null;
  }
  let renderer;
  TestRenderer.act(() => {
    renderer = TestRenderer.create(React.createElement(Client));
  });
  assert.equal(latest, 'a');

  TestRenderer.act(() => {
    value = 'b';
    listeners.forEach((listener) => listener());
  });
  assert.equal(latest, 'b');

  TestRenderer.act(() => renderer.unmount());
  assert.equal(listeners.size, 0, 'unsubscribes on unmount');

  // Server render: always the server snapshot.
  function Server() {
    return React.createElement('i', null, compat(subscribe, getSnapshot, getServerSnapshot));
  }
  assert.match(renderToString(React.createElement(Server)), /server/);
});
