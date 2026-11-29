const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const TestRenderer = require('react-test-renderer');
const { act } = TestRenderer;
const hooks = require('../..');
const { setGlobal } = require('../setup');
const { useIntersectionObserver } = hooks;

test('useIntersectionObserver returns intersection state', () => {
  let latestState;
  let observerCallback;
  let observedElement;
  let disconnected = false;
  const fakeElement = {};

  class MockIntersectionObserver {
    constructor(callback) {
      observerCallback = callback;
    }

    observe(element) {
      observedElement = element;
    }

    disconnect() {
      disconnected = true;
    }
  }

  setGlobal('window', {
    IntersectionObserver: MockIntersectionObserver,
  });
  setGlobal('IntersectionObserver', MockIntersectionObserver);

  function TestComponent() {
    const ref = React.useRef(fakeElement);
    latestState = useIntersectionObserver(ref);
    return null;
  }

  let renderer;
  act(() => {
    renderer = TestRenderer.create(React.createElement(TestComponent));
  });

  assert.equal(observedElement, fakeElement);
  assert.equal(latestState.isIntersecting, false);

  act(() => {
    observerCallback([
      {
        isIntersecting: true,
        target: fakeElement,
      },
    ]);
  });

  assert.equal(latestState.isIntersecting, true);

  act(() => {
    renderer.unmount();
  });

  assert.equal(disconnected, true);
});

test('useIntersectionObserver does not loop with an inline threshold array', () => {
  let created = 0;

  setGlobal('window', { IntersectionObserver: true });
  setGlobal(
    'IntersectionObserver',
    class {
      constructor(callback) {
        created++;
        this.callback = callback;
      }
      observe() {
        // Real observers always fire once on observe.
        this.callback([{ isIntersecting: false }]);
      }
      disconnect() {}
    }
  );

  let renders = 0;
  function TestComponent() {
    renders++;
    const ref = React.useRef({});
    hooks.useIntersectionObserver(ref, { threshold: [0, 0.5, 1] });
    return null;
  }

  TestRenderer.act(() => {
    TestRenderer.create(React.createElement(TestComponent));
  });

  assert.equal(created, 1);
  assert.ok(renders < 5, `expected a handful of renders, got ${renders}`);
});
