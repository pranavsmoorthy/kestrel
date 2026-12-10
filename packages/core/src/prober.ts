import type { ProbeRequest, ProbeResult } from './types.js';

export type FetchFn = typeof fetch;

/** Interface used to configure the prober */
export interface ProberOptions {
  timeoutMs?: number;
  maxRps?: number;
  latencyThresholdMs?: number;
  circuitBreakerWindow?: number;
  fetchImpl?: FetchFn;
}

/** Define the circuit breaker open error class */
export class CircuitBreakerOpenError extends Error {
  readonly averageLatencyMs: number;
  readonly thresholdMs: number;

  constructor(averageLatencyMs: number, thresholdMs: number) {
    // Set the error
    super(
      `Circuit breaker tripped: average latency ${Math.round(averageLatencyMs)}ms exceeded threshold ${thresholdMs}ms`,
    );
    this.name = 'CircuitBreakerOpenError';
    this.averageLatencyMs = averageLatencyMs;
    this.thresholdMs = thresholdMs;
  }
}

/** Time delay function */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Used to check if a header exists */
function hasHeader(headers: Record<string, string>, name: string): boolean {
  const lower = name.toLowerCase();
  return Object.keys(headers).some((k) => k.toLowerCase() === lower);
}

/** Return the JSON body */
function parseResponseBody(rawBody: string): unknown {
  if (rawBody.trim() === '') {
    return undefined;
  }
  try {
    return JSON.parse(rawBody);
  } catch {
    return undefined;
  }
}

/** Used by Kestrel to send requests to the target API */
export class HttpProber {
  // Prober config information
  private readonly timeoutMs: number;
  private readonly minIntervalMs: number;
  private readonly latencyThresholdMs: number;
  private readonly circuitBreakerWindow: number;
  private readonly fetchImpl: FetchFn;

  private lastRequestAt = 0;
  private probesSent = 0;
  private recentLatencies: number[] = [];
  private tripped = false;
  private lastAverageLatencyMs = 0;

  /** Used to set the options from the ProberOptions */
  constructor(options: ProberOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 10_000;
    const maxRps = options.maxRps ?? 5;
    this.minIntervalMs = maxRps > 0 ? 1000 / maxRps : 0;
    this.latencyThresholdMs = options.latencyThresholdMs ?? 1500;
    this.circuitBreakerWindow = options.circuitBreakerWindow ?? 5;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /** Return the number of probes sent */
  getProbesSent(): number {
    return this.probesSent;
  }

  /** Check if the rate limits were tripped */
  isCircuitBreakerTripped(): boolean {
    return this.tripped;
  }

  /** 
   * Checks how much time has passed since the previous 
   * request. If it's less than minIntervalMs, sleeps for 
   * the difference before letting the next request fire. 
   */
  private async waitForRateLimit(): Promise<void> {
    // If minIntervalMs is less than 0 or the last request 
    // was now, update the lastRequestAt marker.
    if (this.minIntervalMs <= 0 || this.lastRequestAt === 0) {
      this.lastRequestAt = performance.now();
      return;
    }

    // The there is time remaining to send the next request 
    // then sleep for that remainder
    const elapsed = performance.now() - this.lastRequestAt;
    const remaining = this.minIntervalMs - elapsed;
    if (remaining > 0) {
      await sleep(remaining);
    }
    this.lastRequestAt = performance.now();
  }
  
  /** 
   * Pushes the latest request's latency into a sliding 
   * window. Once the window is full, computes the average. 
   * If it exceeds latencyThresholdMs, flips tripped. 
   */
  private recordLatency(latencyMs: number): void {
    // If zero or negative latency, return
    if (this.latencyThresholdMs <= 0) {
      return;
    }

    // Push the recent latency into the window, slide the 
    // window if it exceeds the maximum window size
    this.recentLatencies.push(latencyMs);
    if (this.recentLatencies.length > this.circuitBreakerWindow) {
      this.recentLatencies.shift();
    }

    // Calculate the average latencies if the amount of 
    // recent latencies is at or exceeding the size of the
    // circuit breaker window.
    if (this.recentLatencies.length >= this.circuitBreakerWindow) {
      const total = this.recentLatencies.reduce((sum, val) => sum + val, 0);
      const average = total / this.recentLatencies.length;
      this.lastAverageLatencyMs = average;
      if (average > this.latencyThresholdMs) {
        this.tripped = true;
      }
    }
  }

  /** Executes a single ProbeRequest */
  async send(request: ProbeRequest): Promise<ProbeResult> {
    // Throw an error if tripped
    if (this.tripped) {
      throw new CircuitBreakerOpenError(
        this.lastAverageLatencyMs,
        this.latencyThresholdMs,
      );
    }

    // Wait for the rate limit and then increment the 
    // amount of probes sent by 1.
    await this.waitForRateLimit();
    this.probesSent += 1;

    const headers: Record<string, string> = { ...request.headers };
    let serializedBody: string | undefined;

    // If there is a request body, then extract it. If 
    // there is no header, then set it.
    if (request.body !== undefined) {
      serializedBody =
        typeof request.body === 'string'
          ? request.body
          : JSON.stringify(request.body);
      if (!hasHeader(headers, 'content-type')) {
        headers['content-type'] = 'application/json';
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const startedAt = performance.now();

    try {
      // Try to fetch a response from the requested URL
      const response = await this.fetchImpl(request.url, {
        method: request.method,
        headers,
        body: serializedBody,
        signal: controller.signal,
      });

      // Store the body of the response, record the latency
      const rawBody = await response.text();
      const latencyMs = performance.now() - startedAt;
      this.recordLatency(latencyMs);

      // Store the headers
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => {
        responseHeaders[key.toLowerCase()] = value;
      });

      // Return the probe result
      return {
        request,
        status: response.status,
        latencyMs,
        responseHeaders,
        responseBody: parseResponseBody(rawBody),
        rawBody,
      };
    } catch (err) {
      // Record the latency
      const latencyMs = performance.now() - startedAt;
      this.recordLatency(latencyMs);
      
      // Check of the error is the result of an AbortError
      const isAbort = err instanceof Error && err.name === 'AbortError';

      // If it is an AbortError, set the error to a timed 
      // out message, or whatever the err message is if not
      const errorMessage = isAbort
        ? `Request timed out after ${this.timeoutMs}ms`
        : err instanceof Error
          ? err.message
          : String(err);

      // Return an empty probe result
      return {
        request,
        status: null,
        latencyMs,
        responseHeaders: {},
        responseBody: undefined,
        error: errorMessage,
      };
    } finally {
      clearTimeout(timer);
    }
  }
}
