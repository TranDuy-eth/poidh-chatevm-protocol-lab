let requestId = 0;

export class RpcError extends Error {
  constructor(error) {
    super(error.message);
    this.code = error.code;
    this.data = error.data?.data ?? error.data;
  }
}

export async function rpcRequest(url, method, params = [], signal) {
  const timeout = AbortSignal.timeout(14_000);
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++requestId, method, params }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new Error(`RPC HTTP ${response.status}`);
  const payload = await response.json();
  if (payload.error) throw new RpcError(payload.error);
  if (!Object.hasOwn(payload, 'result')) throw new Error('RPC response has no result.');
  return payload.result;
}

export class RpcPool {
  constructor(chainId, urls) {
    this.chainId = chainId;
    this.urls = [...new Set(urls)];
    this.verified = new Set();
  }

  async verify(url, signal) {
    if (this.verified.has(url)) return;
    const id = await rpcRequest(url, 'eth_chainId', [], signal);
    if (BigInt(id) !== BigInt(this.chainId)) throw new Error('RPC reported the wrong chain.');
    this.verified.add(url);
  }

  async tryEach(task, signal) {
    const errors = [];
    for (const url of this.urls) {
      signal?.throwIfAborted();
      try {
        await this.verify(url, signal);
        const value = await task((method, params) => rpcRequest(url, method, params, signal), url);
        return { value, url };
      } catch (error) {
        if (signal?.aborted) throw signal.reason;
        errors.push(error);
      }
    }
    const details = [...new Set(errors.map(error => error.message))].join(' / ');
    throw new AggregateError(errors, `Chain ${this.chainId} RPC unavailable. ${details}`);
  }

  async read(method, params = [], signal) {
    return (await this.tryEach(request => request(method, params), signal)).value;
  }
}

export function customRpc(value) {
  if (!value.trim()) return '';
  let url;
  try { url = new URL(value.trim()); } catch { throw new Error('Enter a valid HTTPS RPC URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.hash) {
    throw new Error('Enter an HTTPS RPC URL without URL credentials or a fragment.');
  }
  return url.href;
}
