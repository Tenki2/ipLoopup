// Chromium 127+ supports Promise-returning MV3 API calls, but older Chromium
// releases do not expose the Firefox-style browser namespace.
globalThis.browser ??= globalThis.chrome;
