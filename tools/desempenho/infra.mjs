/* global process, window, document, performance, PerformanceObserver, requestAnimationFrame, setTimeout */
// Funcoes auxiliares de servidor estatico, espera real de pronto e RSS apenas da arvore do navegador.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { execFileSync } from 'node:child_process';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.hdr': 'application/octet-stream',
};

export const load1 = () => Number.parseFloat(readFileSync('/proc/loadavg', 'utf8').split(' ')[0] ?? '99');

export const mediana = (xs) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
};

export const r1 = (n) => Math.round(n * 10) / 10;

export function avaliar(medido, meta) {
  return medido <= meta ? 'PASSOU' : 'NÃO PASSOU';
}

export function arg(nome, padrao = '') {
  const i = process.argv.indexOf(nome);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : padrao;
}

/** Soma o RSS (em MB) apenas da arvore de processos Chrome/Chromium filha deste script (ou de rootPid). */
export function rssArvoreMB(rootPid) {
  try {
    const out = execFileSync('ps', ['-eo', 'pid=,ppid=,rss=,args='], { encoding: 'utf8' });
    const filhos = new Map();
    const rssPorPid = new Map();
    const argsPorPid = new Map();
    for (const linha of out.split('\n')) {
      const m = linha.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/);
      if (!m) continue;
      const pid = Number(m[1]);
      const ppid = Number(m[2]);
      const rss = Number(m[3]);
      rssPorPid.set(pid, rss);
      argsPorPid.set(pid, m[4]);
      let arr = filhos.get(ppid);
      if (!arr) {
        arr = [];
        filhos.set(ppid, arr);
      }
      arr.push(pid);
    }
    const basePid = rootPid && Number.isFinite(rootPid) ? rootPid : process.pid;
    const pilha = [basePid];
    const visitados = new Set();
    let totalKb = 0;
    let achouBrowser = false;
    while (pilha.length) {
      const p = pilha.pop();
      if (visitados.has(p)) continue;
      visitados.add(p);
      const args = argsPorPid.get(p) ?? '';
      const ehBrowser = p !== process.pid && /chrome|chromium/i.test(args);
      if (ehBrowser || (rootPid && rootPid !== process.pid && p === rootPid)) {
        totalKb += rssPorPid.get(p) ?? 0;
        if (ehBrowser) achouBrowser = true;
      }
      const prox = filhos.get(p);
      if (prox) for (const c of prox) pilha.push(c);
    }
    return achouBrowser || rootPid ? Math.round((totalKb / 1024) * 10) / 10 : 0;
  } catch {
    return 0;
  }
}

export function startStaticServer(distDir) {
  return new Promise((res, rej) => {
    if (!existsSync(join(distDir, 'index.html'))) {
      rej(new Error(`apps/web/dist/index.html ausente em ${distDir}`));
      return;
    }
    const server = createServer((req, resp) => {
      const urlPath = (req.url || '/').split('?')[0];
      let filePath = join(distDir, urlPath === '/' ? 'index.html' : urlPath);
      if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
        filePath = join(distDir, 'index.html');
      }
      const ext = extname(filePath).toLowerCase();
      resp.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      resp.end(readFileSync(filePath));
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      res({ server, url: `http://127.0.0.1:${addr.port}/?debug=1` });
    });
  });
}

export async function prepararPagina(page) {
  await page.addInitScript(() => {
    window.__garg = { frames: [], longtasks: [], last: 0, active: false };
    if (typeof PerformanceObserver === 'function') {
      try {
        new PerformanceObserver((list) => {
          if (!window.__garg.active) return;
          for (const e of list.getEntries()) window.__garg.longtasks.push(e.duration);
        }).observe({ type: 'longtask', buffered: false });
      } catch { /* ignore */ }
    }
    const loop = (t) => {
      const g = window.__garg;
      if (g.active && g.last > 0) g.frames.push(t - g.last);
      g.last = t;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });
}

export async function medirQuadros(page, fn) {
  await page.evaluate(() => {
    const g = window.__garg;
    g.frames = [];
    g.longtasks = [];
    g.last = performance.now();
    g.active = true;
  });
  const res = await fn();
  const q = await page.evaluate(() => {
    const g = window.__garg;
    g.active = false;
    const maxF = g.frames.length ? Math.max(...g.frames) : 0;
    const maxL = g.longtasks.length ? Math.max(...g.longtasks) : 0;
    const over100 = g.frames.filter((x) => x > 100).length;
    const over50 = g.frames.filter((x) => x > 50).length;
    const mem = performance.memory ? performance.memory.usedJSHeapSize / (1024 * 1024) : 0;
    return { maxF, maxL, over100, over50, memMB: Math.round(mem * 10) / 10 };
  });
  return { ...res, ...q };
}

export async function esperarAssentar(page, minMs = 200, maxMs = 90000) {
  const t0 = Date.now();
  await page.waitForTimeout(minMs);
  await page.evaluate(
    (timeout) =>
      new Promise((resolve) => {
        const start = performance.now();
        let quiet = 0;
        let last = start;
        const tick = (now) => {
          const dt = now - last;
          last = now;
          if (dt < 60) quiet++;
          else quiet = 0;
          if (quiet >= 4 || now - start > timeout) resolve(undefined);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    maxMs,
  );
  return Date.now() - t0;
}

export async function esperarPreparo(page, maxMs = 120000) {
  const t0 = Date.now();
  await page.evaluate(
    (timeout) =>
      new Promise((resolve) => {
        const start = performance.now();
        const checar = () => {
          const txt = document.body.innerText || '';
          const pendente = /Preparando o projeto:\s*\d+\s*de\s*\d+/i.test(txt);
          if (!pendente || performance.now() - start > timeout) resolve(undefined);
          else setTimeout(checar, 100);
        };
        setTimeout(checar, 50);
      }),
    maxMs,
  );
  return Date.now() - t0;
}

/** Aguarda o corte/elevacao ficar fresco e mais 2 quadros, sem espera artificial. */
export async function esperarSecaoPronta(page, secId, maxMs = 60000) {
  await page.evaluate(
    ({ id, timeout }) =>
      new Promise((resolve) => {
        const start = performance.now();
        const checar = () => {
          const fresco = Boolean(window.__hestia?.editor?.sectionFresh?.(id));
          if (fresco || performance.now() - start > timeout) {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)));
          } else {
            requestAnimationFrame(checar);
          }
        };
        requestAnimationFrame(checar);
      }),
    { id: secId, timeout: maxMs },
  );
}

/** Aguarda todas as vistas geometricas da prancha ficarem prontas com caminhos reais (data-vp-paths > 0). */
export async function esperarPranchaPronta(page, vpIds, maxMs = 120000) {
  await page.evaluate(
    ({ ids, timeout }) =>
      new Promise((resolve) => {
        const start = performance.now();
        const checar = () => {
          let ok = false;
          if (!ids.length) {
            ok = document.querySelectorAll('[data-vp-ready="0"]').length === 0;
          } else {
            ok = ids.every((id) => {
              const el = document.querySelector(`[data-vp-layer="${id}"]`);
              if (!el) return false;
              const ready = el.getAttribute('data-vp-ready') === '1';
              const paths = Number(el.getAttribute('data-vp-paths') || '0');
              return ready && paths > 0;
            });
          }
          if (ok || performance.now() - start > timeout) {
            requestAnimationFrame(() => resolve(undefined));
          } else {
            requestAnimationFrame(checar);
          }
        };
        requestAnimationFrame(checar);
      }),
    { ids: Array.isArray(vpIds) ? vpIds : [], timeout: maxMs },
  );
}
