/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Clones arrays, ordinary objects, Date, RegExp, Map, Set, and slice-capable typed arrays.
 * Primitives and functions are returned unchanged; browser DOM elements are also returned unchanged.
 * Arrays, ordinary objects, Maps, and Sets use WeakMap tracking for cycles and shared references.
 * Date, RegExp, and typed-array fast paths do not preserve repeated-reference identity.
 * Ordinary objects retain their prototype and copy enumerable own string/symbol values, skipping
 * __proto__. Descriptors are not preserved and getters may execute. Constructor properties are copied.
 * DataView, ArrayBuffer, and other objects needing native internal slots are not supported clones;
 * RegExp.lastIndex is not copied. This utility is not an untrusted-object sanitizer.
 *
 * @param value The value to clone
 * @param seen WeakMap used internally for tracking circular references
 * @returns A deep-cloned value
 */
export function deepClone<T>(value: T, seen = new WeakMap<any, any>()): T {
  // 1. Primitives — nothing to clone, return as-is
  if (value === null || typeof value !== "object") {
    return value;
  }

  // 2. Circular / shared reference handling
  if (seen.has(value)) {
    return seen.get(value);
  }

  // 3. Fast paths for common non-plain-object types
  if (value instanceof Date) {
    return new Date(value.getTime()) as any;
  }
  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags) as any;
  }

  if (Array.isArray(value)) {
    const clone: any[] = [];
    seen.set(value, clone); // register BEFORE recursing
    for (let i = 0; i < value.length; i++) {
      clone[i] = deepClone(value[i], seen);
    }
    return clone as any;
  }

  if (value instanceof Map) {
    const clone = new Map();
    seen.set(value, clone);
    value.forEach((v, k) => clone.set(deepClone(k, seen), deepClone(v, seen)));
    return clone as any;
  }

  if (value instanceof Set) {
    const clone = new Set();
    seen.set(value, clone);
    value.forEach((v) => clone.add(deepClone(v, seen)));
    return clone as any;
  }

  if (ArrayBuffer.isView(value)) {
    // TypedArrays (Uint8Array, Float32Array, etc.) — slice() is a fast native copy
    return (value as any).slice();
  }

  // Ensure we don't accidentally deep clone DOM Elements (huge memory spike)
  if (typeof window !== "undefined" && typeof Element !== "undefined" && value instanceof Element) {
    return value; // Skip cloning DOM elements
  }

  // 4. Plain objects (and custom classes with prototypes)
  // Prevent Prototype Pollution by avoiding {} and restoring prototype chain
  const proto = Object.getPrototypeOf(value);
  const clone = Object.create(proto);
  seen.set(value, clone);

  // Iterate over own string and symbol properties
  const keys = Reflect.ownKeys(value as object);
  for (const key of keys) {
    // Prototype Pollution protection: only skip __proto__
    if (key === "__proto__") {
      continue;
    }

    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (descriptor && descriptor.enumerable) {
      (clone as any)[key] = deepClone((value as any)[key], seen);
    }
  }

  return clone;
}
