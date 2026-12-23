// Shared fetch helper so outbound API calls cannot hang forever if a
// provider stalls. Callers can still pass their own AbortSignal.
export function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return fetch(url, { ...options, signal: options.signal || timeout });
}
