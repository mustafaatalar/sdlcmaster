const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 2xx/3xx görene kadar yoklar (yönlendirme izlenmez). Süre dolarsa son durumu döner (bağlanılamadıysa status: null).
export async function waitHealthy(url, { timeoutMs = 90000, intervalMs = 2000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  let status = null;
  for (;;) {
    try {
      const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(Math.max(1000, intervalMs * 2)) });
      status = res.status;
      await res.body?.cancel();
      if (status >= 200 && status < 400) return { ok: true, status };
    } catch {
      status = null;
    }
    if (Date.now() + intervalMs > deadline) return { ok: false, status };
    await sleep(intervalMs);
  }
}
