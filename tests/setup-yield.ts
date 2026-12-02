/**
 * Let the test worker read its messages between tests.
 *
 * Each test rebuilds the demo database synchronously (a few seconds). Chained
 * through promises, a long file of such tests never reaches the event loop's
 * I/O phase, so Vitest's acknowledgements to the worker go unread; after 60s
 * its RPC timer fires and reports "[vitest-worker]: Timeout calling onTaskUpdate"
 * (an unhandled error, though every test passed). Yielding to the event loop
 * once per test lets those messages through.
 */
import { beforeEach } from "vitest";

// Captured before any test installs fake timers, so the yield is always a real one.
const realSetImmediate = globalThis.setImmediate;
beforeEach(() => new Promise<void>((resolve) => realSetImmediate(resolve)));
