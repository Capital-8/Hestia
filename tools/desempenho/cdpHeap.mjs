/* global setTimeout, clearTimeout */
// Coleta de uso de heap JS antes/depois de GC (pagina principal + workers dedicados) via CDP.
import { createWriteStream } from 'node:fs';

const MB = 1024 * 1024;
const r1 = (n) => Math.round(n * 10) / 10;

/**
 * Abre sessao CDP na pagina principal e no browser para consultar `Runtime.getHeapUsage`,
 * forcar `HeapProfiler.collectGarbage` e capturar heap snapshots tanto na pagina quanto em workers.
 */
export async function criarColetorCdp(browser, page) {
  const pageCdp = await page.context().newCDPSession(page);
  await pageCdp.send('HeapProfiler.enable');
  await pageCdp.send('Runtime.enable');
  const browserCdp = await browser.newBrowserCDPSession();

  let nextRpcId = 1;
  const pendentes = new Map();
  const ouvintesEvento = new Map();

  const onMsg = ({ sessionId, message }) => {
    let payload;
    try {
      payload = JSON.parse(message);
    } catch {
      return;
    }
    if (typeof payload.id === 'number') {
      const p = pendentes.get(payload.id);
      if (p && p.sessionId === sessionId) {
        pendentes.delete(payload.id);
        clearTimeout(p.timer);
        if (payload.error) p.reject(new Error(payload.error.message || JSON.stringify(payload.error)));
        else p.resolve(payload.result ?? {});
      }
      return;
    }
    if (payload.method) {
      const fn = ouvintesEvento.get(`${sessionId}:${payload.method}`);
      if (fn) fn(payload.params ?? {});
    }
  };
  browserCdp.on('Target.receivedMessageFromTarget', onMsg);

  const enviarWorker = (sessionId, method, params = {}, timeoutMs = 5000) =>
    new Promise((resolve, reject) => {
      const id = nextRpcId++;
      const timer = setTimeout(() => {
        pendentes.delete(id);
        reject(new Error(`CDP timeout em worker: ${method}`));
      }, timeoutMs);
      pendentes.set(id, { sessionId, resolve, reject, timer });
      browserCdp
        .send('Target.sendMessageToTarget', {
          sessionId,
          message: JSON.stringify({ id, method, params }),
        })
        .catch((err) => {
          pendentes.delete(id);
          clearTimeout(timer);
          reject(err);
        });
    });

  const listarWorkersAnexados = async () => {
    let targetInfos = [];
    try {
      const res = await browserCdp.send('Target.getTargets');
      targetInfos = Array.isArray(res?.targetInfos) ? res.targetInfos : [];
    } catch {
      return [];
    }
    const alvos = targetInfos.filter(
      (t) =>
        (t.type === 'worker' || t.type === 'dedicated_worker') &&
        typeof t.url === 'string' &&
        t.url.includes('127.0.0.1'),
    );
    const sessoes = [];
    for (const alvo of alvos) {
      try {
        const { sessionId } = await browserCdp.send('Target.attachToTarget', {
          targetId: alvo.targetId,
          flatten: false,
        });
        sessoes.push({ sessionId, targetId: alvo.targetId, url: alvo.url });
      } catch {
        // Worker pode ter sido encerrado entre getTargets e attachToTarget.
      }
    }
    return sessoes;
  };

  const desanexarWorkers = async (sessoes) => {
    for (const s of sessoes) {
      for (const k of [...ouvintesEvento.keys()]) {
        if (k.startsWith(`${s.sessionId}:`)) ouvintesEvento.delete(k);
      }
      await browserCdp.send('Target.detachFromTarget', { sessionId: s.sessionId }).catch(() => {});
    }
  };

  const lerUsoWorker = async (sessionId) => {
    try {
      const u = await enviarWorker(sessionId, 'Runtime.getHeapUsage', {}, 4000);
      return Number(u?.usedSize || 0);
    } catch {
      return 0;
    }
  };

  const coletarWorker = async (sessionId) => {
    try {
      await enviarWorker(sessionId, 'HeapProfiler.enable', {}, 4000);
      await enviarWorker(sessionId, 'HeapProfiler.collectGarbage', {}, 8000);
    } catch {
      // Ignora worker encerrado durante a coleta.
    }
  };

  const medirComColeta = async () => {
    const workers = await listarWorkersAnexados();
    try {
      const mainAntes = await pageCdp.send('Runtime.getHeapUsage');
      const mainAntesBytes = Number(mainAntes?.usedSize || 0);
      let workersAntesBytes = 0;
      for (const w of workers) workersAntesBytes += await lerUsoWorker(w.sessionId);

      await pageCdp.send('HeapProfiler.collectGarbage').catch(() => {});
      for (const w of workers) await coletarWorker(w.sessionId);
      await new Promise((res) => setTimeout(res, 50));
      await pageCdp.send('HeapProfiler.collectGarbage').catch(() => {});
      for (const w of workers) await coletarWorker(w.sessionId);

      const mainDepois = await pageCdp.send('Runtime.getHeapUsage');
      const mainDepoisBytes = Number(mainDepois?.usedSize || 0);
      let workersDepoisBytes = 0;
      const detalhesWorkers = [];
      for (const w of workers) {
        const bytes = await lerUsoWorker(w.sessionId);
        workersDepoisBytes += bytes;
        detalhesWorkers.push({ url: w.url, depoisMB: r1(bytes / MB) });
      }

      const mainAntesMB = r1(mainAntesBytes / MB);
      const workersAntesMB = r1(workersAntesBytes / MB);
      const totalAntesMB = r1((mainAntesBytes + workersAntesBytes) / MB);
      const mainDepoisMB = r1(mainDepoisBytes / MB);
      const workersDepoisMB = r1(workersDepoisBytes / MB);
      const totalDepoisMB = r1((mainDepoisBytes + workersDepoisBytes) / MB);

      return {
        mainAntesMB,
        workersAntesMB,
        totalAntesMB,
        mainDepoisMB,
        workersDepoisMB,
        totalDepoisMB,
        workersN: workers.length,
        detalhesWorkers,
      };
    } finally {
      await desanexarWorkers(workers);
    }
  };

  const capturarHeapSnapshot = async (caminhoArquivo, alvo = 'main') => {
    if (alvo === 'main') {
      await pageCdp.send('HeapProfiler.collectGarbage').catch(() => {});
      const stream = createWriteStream(caminhoArquivo, { encoding: 'utf8' });
      const onChunk = (ev) => {
        if (ev?.chunk) stream.write(ev.chunk);
      };
      pageCdp.on('HeapProfiler.addHeapSnapshotChunk', onChunk);
      try {
        await pageCdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false });
      } finally {
        pageCdp.off('HeapProfiler.addHeapSnapshotChunk', onChunk);
        await new Promise((res) => stream.end(res));
      }
      return true;
    }

    const workers = await listarWorkersAnexados();
    try {
      let maior = null;
      let maiorBytes = -1;
      for (const w of workers) {
        const bytes = await lerUsoWorker(w.sessionId);
        if (bytes > maiorBytes) {
          maiorBytes = bytes;
          maior = w;
        }
      }
      if (!maior) return false;
      await coletarWorker(maior.sessionId);
      const stream = createWriteStream(caminhoArquivo, { encoding: 'utf8' });
      const chaveEvt = `${maior.sessionId}:HeapProfiler.addHeapSnapshotChunk`;
      ouvintesEvento.set(chaveEvt, (ev) => {
        if (ev?.chunk) stream.write(ev.chunk);
      });
      try {
        await enviarWorker(maior.sessionId, 'HeapProfiler.takeHeapSnapshot', { reportProgress: false }, 120000);
      } finally {
        ouvintesEvento.delete(chaveEvt);
        await new Promise((res) => stream.end(res));
      }
      return true;
    } finally {
      await desanexarWorkers(workers);
    }
  };

  const fechar = async () => {
    browserCdp.off('Target.receivedMessageFromTarget', onMsg);
    for (const p of pendentes.values()) {
      clearTimeout(p.timer);
      p.reject(new Error('Coletor CDP encerrado'));
    }
    pendentes.clear();
    await pageCdp.detach().catch(() => {});
    await browserCdp.detach().catch(() => {});
  };

  return { medirComColeta, capturarHeapSnapshot, fechar };
}
