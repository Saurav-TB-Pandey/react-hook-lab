const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const TestRenderer = require('react-test-renderer');
const { act } = TestRenderer;
const hooks = require('../..');
const { wait } = require('../setup');
const { useAsync } = hooks;

test('useAsync executes immediately and stores resolved data', async () => {
  let latestState;
  let resolveAsync;
  const asyncFunction = () =>
    new Promise((resolve) => {
      resolveAsync = resolve;
    });

  function TestComponent() {
    latestState = useAsync(asyncFunction, []);
    return null;
  }

  act(() => {
    TestRenderer.create(React.createElement(TestComponent));
  });

  assert.equal(latestState.loading, true);
  assert.equal(latestState.data, undefined);

  await act(async () => {
    resolveAsync('loaded');
    await wait(0);
  });

  assert.equal(latestState.loading, false);
  assert.equal(latestState.data, 'loaded');
  assert.equal(latestState.error, null);
});

test('useAsync keeps execute stable across renders with an inline function', () => {
  const seen = new Set();
  let rerender;

  function TestComponent() {
    const [, setTick] = React.useState(0);
    rerender = () => setTick((n) => n + 1);
    const { execute } = useAsync(async () => 1, [], { immediate: false });
    seen.add(execute);
    return null;
  }

  TestRenderer.act(() => {
    TestRenderer.create(React.createElement(TestComponent));
  });
  TestRenderer.act(() => rerender());
  TestRenderer.act(() => rerender());

  assert.equal(seen.size, 1);
});

test('useAsync reset cancels the in-flight request', async () => {
  let latest;

  function TestComponent() {
    latest = useAsync(async () => {
      await wait(30);
      return 'late';
    }, [], { immediate: false });
    return null;
  }

  TestRenderer.act(() => {
    TestRenderer.create(React.createElement(TestComponent));
  });

  await TestRenderer.act(async () => {
    void latest.execute();
  });
  assert.equal(latest.loading, true);

  TestRenderer.act(() => latest.reset());

  await TestRenderer.act(async () => {
    await wait(60);
  });

  assert.equal(latest.data, undefined);
  assert.equal(latest.loading, false);
});

test('useAsync clears loading when deps change during a manual request (immediate: false)', async () => {
  let latest;
  let setDep;

  function TestComponent() {
    const [dep, set] = React.useState(0);
    setDep = set;
    latest = useAsync(async () => {
      await wait(30);
      return dep;
    }, [dep], { immediate: false });
    return null;
  }

  TestRenderer.act(() => {
    TestRenderer.create(React.createElement(TestComponent));
  });

  await TestRenderer.act(async () => {
    void latest.execute();
  });
  assert.equal(latest.loading, true);

  TestRenderer.act(() => setDep(1));

  await TestRenderer.act(async () => {
    await wait(60);
  });

  assert.equal(latest.loading, false);
});
