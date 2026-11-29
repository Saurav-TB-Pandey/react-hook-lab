const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const TestRenderer = require('react-test-renderer');
const { act } = TestRenderer;
const hooks = require('../..');
const { wait } = require('../setup');
const {
  useAsync,
  useAsyncDebounce
} = hooks;

test('useAsyncDebounce runs the callback after the delay', async () => {
  let latestState;
  const callback = async () => 'done';

  function TestComponent() {
    latestState = useAsyncDebounce(callback, 10);
    return null;
  }

  act(() => {
    TestRenderer.create(React.createElement(TestComponent));
  });

  assert.equal(latestState.loading, false);

  await act(async () => {
    await wait(30);
  });

  assert.equal(latestState.result, 'done');
  assert.equal(latestState.loading, false);
  assert.equal(latestState.error, undefined);
});

test('useAsyncDebounce with an inline callback and no deps resolves once instead of looping', async () => {
  let calls = 0;
  let latest;

  function TestComponent() {
    latest = hooks.useAsyncDebounce(async () => {
      calls++;
      return 'done';
    }, 20);
    return null;
  }

  TestRenderer.act(() => {
    TestRenderer.create(React.createElement(TestComponent));
  });

  await TestRenderer.act(async () => {
    await wait(120);
  });

  assert.equal(latest.result, 'done');
  assert.equal(latest.loading, false);
  assert.equal(calls, 1);
});

test('useAsyncDebounce reports a synchronous throw as an error', async () => {
  let latest;

  function TestComponent() {
    latest = hooks.useAsyncDebounce(() => {
      throw new Error('boom');
    }, 10, []);
    return null;
  }

  TestRenderer.act(() => {
    TestRenderer.create(React.createElement(TestComponent));
  });

  await TestRenderer.act(async () => {
    await wait(50);
  });

  assert.equal(latest.error.message, 'boom');
  assert.equal(latest.loading, false);
});
