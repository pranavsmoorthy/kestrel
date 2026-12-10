import { describe, expect, it } from 'vitest';
import { CircuitBreakerOpenError, HttpProber, type FetchFn } from './prober.js';

describe('HttpProber', () => {
  it('sends JSON requests and parses JSON responses', async () => {
    let capturedHeaders: HeadersInit | undefined;
    let capturedBody: BodyInit | null | undefined;

    const mockFetch: FetchFn = async (_input, init) => {
      capturedHeaders = init?.headers;
      capturedBody = init?.body;
      return new Response(JSON.stringify({ id: 'ord_1', status: 'confirmed' }), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      });
    };

    const prober = new HttpProber({ maxRps: 0, fetchImpl: mockFetch });
    const result = await prober.send({
      method: 'POST',
      url: 'http://localhost:3000/v1/orders',
      headers: { Authorization: 'Bearer token' },
      body: { sku: 'SKU-1' },
    });

    expect(result.status).toBe(201);
    expect(result.responseBody).toEqual({ id: 'ord_1', status: 'confirmed' });
    expect(result.responseHeaders['content-type']).toBe('application/json');
    expect(result.error).toBeUndefined();
    expect(capturedBody).toBe(JSON.stringify({ sku: 'SKU-1' }));
    expect((capturedHeaders as Record<string, string>)['content-type']).toBe(
      'application/json',
    );
    expect(prober.getProbesSent()).toBe(1);
  });

  it('returns status null and error message on network failure', async () => {
    const mockFetch: FetchFn = async () => {
      throw new Error('ECONNREFUSED');
    };

    const prober = new HttpProber({ maxRps: 0, fetchImpl: mockFetch });
    const result = await prober.send({
      method: 'GET',
      url: 'http://localhost:3000/health',
      headers: {},
    });

    expect(result.status).toBeNull();
    expect(result.error).toBe('ECONNREFUSED');
  });

  it('aborts requests that exceed timeoutMs', async () => {
    const mockFetch: FetchFn = async (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });

    const prober = new HttpProber({
      timeoutMs: 30,
      maxRps: 0,
      fetchImpl: mockFetch,
    });
    const result = await prober.send({
      method: 'GET',
      url: 'http://localhost:3000/slow',
      headers: {},
    });

    expect(result.status).toBeNull();
    expect(result.error).toContain('timed out after 30ms');
  });

  it('throttles requests according to maxRps', async () => {
    const mockFetch: FetchFn = async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200 });

    const prober = new HttpProber({ maxRps: 20, fetchImpl: mockFetch });
    const started = performance.now();

    await prober.send({ method: 'GET', url: 'http://localhost:3000/1', headers: {} });
    await prober.send({ method: 'GET', url: 'http://localhost:3000/2', headers: {} });
    await prober.send({ method: 'GET', url: 'http://localhost:3000/3', headers: {} });

    const elapsed = performance.now() - started;
    expect(elapsed).toBeGreaterThanOrEqual(85);
  });

  it('trips the circuit breaker when rolling average latency exceeds threshold', async () => {
    const mockFetch: FetchFn = async () => {
      await new Promise((r) => setTimeout(r, 35));
      return new Response('{}', { status: 200 });
    };

    const prober = new HttpProber({
      maxRps: 0,
      latencyThresholdMs: 20,
      circuitBreakerWindow: 2,
      fetchImpl: mockFetch,
    });

    await prober.send({ method: 'GET', url: 'http://localhost:3000/1', headers: {} });
    expect(prober.isCircuitBreakerTripped()).toBe(false);

    await prober.send({ method: 'GET', url: 'http://localhost:3000/2', headers: {} });
    expect(prober.isCircuitBreakerTripped()).toBe(true);

    await expect(
      prober.send({ method: 'GET', url: 'http://localhost:3000/3', headers: {} }),
    ).rejects.toBeInstanceOf(CircuitBreakerOpenError);
  });
});
