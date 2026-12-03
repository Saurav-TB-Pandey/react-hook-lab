# Testing Guide - React Hook Lab

`react-hook-lab` relies strictly on the **native Node.js test runner** (`node:test` and `node:assert/strict`) together with `react-test-renderer`. No third-party test frameworks (Jest, Vitest, Mocha) are used, keeping dependencies minimal and execution blazing fast.

---

## 1. Directory Structure

```text
tests/
├── README.md                 # This testing guide
├── setup.js                  # Global test environment, mocking helpers & auto-cleanup
├── unit/                     # Isolated tests for individual hooks & utilities
│   ├── deepEqual.unit.test.js
│   ├── useAsync.unit.test.js
│   ├── useDebounce.unit.test.js
│   └── ... (43 test files)
├── integration/              # Multi-hook composite workflow tests
│   ├── asyncSearchTimeoutRetry.integration.test.js
│   ├── autosaveStorageDebounce.integration.test.js
│   ├── counterThrottlePrevious.integration.test.js
│   ├── modalClickOutsideClipboard.integration.test.js
│   ├── offlineNotificationSync.integration.test.js
│   ├── responsiveContainerLayout.integration.test.js
│   ├── sessionAuthIdleTimeout.integration.test.js
│   └── tabVisibilityPoller.integration.test.js
├── ssr/                      # Dedicated Server-Side Rendering (SSR) & hydration tests (1 file per hook/utility)
│   ├── hydrationConsistency.ssr.test.js
│   ├── useAsync.ssr.test.js
│   ├── useLocalStorage.ssr.test.js
│   ├── useTabVisibility.ssr.test.js
│   └── ... (42 test files)
└── types/                    # Compile-time TypeScript type assertion tests (1 file per hook/utility)
    ├── type-assertions.ts    # Zero-runtime Expect<Equal<A, B>> helpers
    ├── tsconfig.json         # Strict compile configuration for type tests
    ├── useAsync.type.test.ts
    ├── useLocalStorage.type.test.ts
    ├── useResource.type.test.ts
    └── ... (42 test files)
```

---

## 2. Test Execution Commands

Resource registry regressions in `unit/useResource.unit.test.js` cover 201 active keys mounted incrementally or in one batch, subscription-effect restarts, shared updates above capacity, inactive-entry eviction, and cached entries reacquired before subscription.

Clear/GC regressions cover mounted consumers across memory, disabled persistence, shared, and IndexedDB caches; consumers mounting after clear; pending initial/background fetch resolution/rejection; queued retry cancellation; mutation cleanup; `clearAll()`; persistence failure recovery; and old GC callbacks retaining replacement controllers. Compatibility checks preserve displayed data, object identity, timestamps, and settled success/error state after clear, and verify that `reset()` still explicitly empties live data. Garbage collection also cancels unused pending requests without affecting later consumers.

Documentation changes must keep JSDoc contracts and examples aligned with these runtime/type tests. For a documentation-only audit, compare executable code and public signatures with the starting state, run the normal validation/build, and inspect regenerated declaration comments. Do not change behavior merely to match an outdated comment.

Release verification tests in `unit/verifyPublishedVersion.unit.test.js` cover delayed npm availability beyond six attempts, 15-second retry pauses, bounded retries, request timeouts, transient failures, exact metadata matching, input validation, and Actions output gating. They use mocked registry responses and perform no publishing or network requests. Run them with `node --test tests/unit/verifyPublishedVersion.unit.test.js` on Node 18+ (CI uses Node 24). The separate 3-minute pre-run delay is configured on GitHub's `npm-notification` environment and is not simulated by these unit tests.

> [!IMPORTANT]
> Runtime tests import the **compiled** package (`require('../..')` resolves to `dist/`). Run `npm run build` after changing anything in `src/`, otherwise the tests silently exercise the previous build.

| Command | Purpose |
| :--- | :--- |
| `npm test` | Runs the entire test suite (Unit, Integration, SSR, and Type tests). |
| `npm run test:unit` | Runs only unit tests under `tests/unit/*.unit.test.js`. |
| `npm run test:integration` | Runs only composite integration tests under `tests/integration/*.integration.test.js`. |
| `npm run test:ssr` | Runs dedicated SSR & hydration tests under `tests/ssr/*.ssr.test.js`. |
| `npm run test:types` | Runs compile-time TypeScript type tests via `tsc --project tests/types/tsconfig.json`. |
| `node --test tests/unit/useToggle.unit.test.js` | Runs a specific unit test file in isolation. |
| `node --test tests/integration/sessionAuthIdleTimeout.integration.test.js` | Runs a specific integration test file in isolation. |
| `node --test tests/ssr/hydrationConsistency.ssr.test.js` | Runs a specific SSR hydration test file in isolation. |

---

## 3. Shared Test Setup (`tests/setup.js`)

Because tests run in Node.js where DOM and Web APIs are not natively available, [`tests/setup.js`](./setup.js) provides utilities to safely mock browser environments and prevent test cross-contamination:

- **`setGlobal(name, value)`**: Safely defines/replaces a global property (e.g. `window`, `document`, `navigator`, `localStorage`, `ResizeObserver`).
- **`restoreGlobals()`**: Automatically invoked in an `afterEach` hook to clean up mocked globals so that state from one test never leaks into another.
- **`createStorage(initialData)`**: Returns a compliant in-memory mock of the Web `Storage` interface (`getItem`, `setItem`, `removeItem`, `clear`).
- **`wait(ms)`**: Promise-based timer delay for testing debounce delays, throttle windows, or async updates.

---

## 4. Writing Unit Tests (`tests/unit/<hookName>.unit.test.js`)

Each hook in `src/` must have a dedicated unit test file in `tests/unit/`.

### Unit Test Template
```javascript
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const TestRenderer = require('react-test-renderer');
const { act } = TestRenderer;
const hooks = require('../..');
const { setGlobal } = require('../setup');
const { useYourHook } = hooks;

test('useYourHook initializes with default state and handles updates', () => {
  let latestState;

  function TestComponent() {
    latestState = useYourHook('initial');
    return null;
  }

  act(() => {
    TestRenderer.create(React.createElement(TestComponent));
  });

  assert.equal(latestState.value, 'initial');

  act(() => {
    latestState.update('next');
  });

  assert.equal(latestState.value, 'next');
});
```

---

## 5. Writing Integration Tests (`tests/integration/<flowName>.integration.test.js`)

Integration tests verify how multiple hooks interact in realistic application workflows (e.g., debouncing form input into storage, or coordinating inactivity detection with session logout).

### Integration Test Template
```javascript
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const TestRenderer = require('react-test-renderer');
const { act } = TestRenderer;
const hooks = require('../..');
const { wait, setGlobal, createStorage } = require('../setup');
const { useHookA, useHookB, useHookC } = hooks;

test('Integration: useHookA + useHookB + useHookC coordinates realistic workflow', async () => {
  // 1. Setup mocked browser environment (if required)
  const fakeStorage = createStorage();
  setGlobal('localStorage', fakeStorage);

  let workflowState;

  // 2. Compose multiple hooks in a single consumer component
  function CompositeWorkflowComponent() {
    const stateA = useHookA();
    const stateB = useHookB(stateA);
    const stateC = useHookC();

    workflowState = { stateA, stateB, stateC };
    return null;
  }

  // 3. Render and assert collaborative behavior
  act(() => {
    TestRenderer.create(React.createElement(CompositeWorkflowComponent));
  });

  // 4. Exercise user interactions / timers across hooks
  await act(async () => {
    workflowState.stateA.trigger();
    await wait(50);
  });

  assert.equal(workflowState.stateB.isSynchronized, true);
});
```

---

## 6. Writing SSR & Hydration Tests (`tests/ssr/<category>.ssr.test.js`)

SSR tests guarantee Next.js, Remix, and Astro compatibility using `react-dom/server`'s `renderToString`:

```javascript
const { test } = require('node:test');
const assert = require('node:assert/strict');
const React = require('react');
const { renderToString } = require('react-dom/server');
const hooks = require('../..');

test('SSR: useYourHook renders safe fallback on server without browser globals', () => {
  delete global.window;
  delete global.document;

  let renderedState;
  function Component() {
    renderedState = hooks.useYourHook('fallback');
    return React.createElement('div', null, renderedState.value);
  }

  const html = renderToString(React.createElement(Component));
  assert.match(html, /fallback/);
  assert.equal(renderedState.value, 'fallback');
});
```

---

## 7. Writing TypeScript Type Tests (`tests/types/<hookName>.type.test.ts`)

Type tests validate generic inference, return type contracts, and negative compiler checks with zero runtime overhead using [`tests/types/type-assertions.ts`](./types/type-assertions.ts):

```typescript
import { useYourHook } from "../../src/category";
import type { UseYourHookReturn } from "../../src/category";
import type { Expect, Equal, NotAny } from "./type-assertions";

interface CustomData {
  id: string;
}

// 1. Validate generic inference and return type equality
const res = useYourHook<CustomData>({ initial: { id: "1" } });
type TestData = Expect<Equal<typeof res.data, CustomData>>;
type TestNotAny = Expect<NotAny<typeof res.data>>;

// 2. Validate negative compile-time type errors
// @ts-expect-error - requires valid options
useYourHook({ initial: 12345 });
```

---

## 8. Testing Best Practices

1. **Wrap All State Updates in `act()`**: Always use `act()` or `await act(async () => ...)` when mounting, triggering events, or waiting for timers to ensure React finishes flush cycles.
2. **SSR & Hydration Safety**: Test that browser hooks do not access `window` or `document` during the initial server render pass.
3. **Timer & Listener Cleanup**: If your hook uses `setInterval`, `setTimeout`, or adds event listeners, verify that unmounting the component cleans them up without leaving hanging timers on Node's event loop.
4. **Isolated Globals**: Use `setGlobal` rather than directly assigning to `global.<name>` so that `restoreGlobals()` cleans it up automatically after each test.
5. **Strict Type Assertions**: Ensure generic parameters cannot silently degrade to `any` and verify negative error paths with `// @ts-expect-error`.
6. **Regression Tests for Every Bug Fix**: Add a test that reproduces the bug and confirm it **fails against the old build** before it passes against the fix. Typical cases:
   - **Render loops**: count renders with an inline object/array/function argument and assert a small upper bound (e.g. `renders < 5`).
   - **Async races**: start a request, then `reset()` / `set()` / `invalidate()` / change deps before it settles, and assert the stale result is ignored and `loading` is cleared.
   - **SSR isolation**: render the same component twice with `renderToString` using different props and assert the second output does not contain the first request's data.
   - **Console noise**: spy on `console.log` (`mock.method(console, 'log')`) and assert library code never logs.
