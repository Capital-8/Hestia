import { createRoot } from 'react-dom/client';
import { estadoKernel, medicaoOperacoes } from '@hestia/geom';
import { clienteFuroContorno, diagnosticoFuroDoWorker, diagnosticoFuroReal, iniciarDespachoKernel } from '@hestia/engine';
import './styles.css';
import './ribbon.css';
import './appshell.css';
import './dock.css';
import './contextmenu.css';
import { installAppShell } from './editor/appShell.ts';
import { configDoDespacho } from './editor/preferenciasKernel.ts';
import { installRecentCommands } from './editor/recentCommands.ts';
import { instalarConsentimentoAnalytics } from './consentimento.ts';
import { App } from './App.tsx';

instalarConsentimentoAnalytics();
installAppShell();
installRecentCommands();

// Depuração (só DEV): qualquer erro de runtime aparece na tela em vez de deixar a webview branca.
if (import.meta.env.DEV && typeof window !== 'undefined') {
  const mostrar = (msg: string): void => {
    const el = document.createElement('pre');
    el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff;color:#900;padding:24px;white-space:pre-wrap;font:13px monospace';
    el.textContent = `ERRO DE RUNTIME\n\n${msg}`;
    document.body.appendChild(el);
  };
  window.addEventListener('error', (e) => mostrar(`${e.message}\n${e.filename}:${e.lineno}:${e.colno}\n${e.error?.stack ?? ''}`));
  window.addEventListener('unhandledrejection', (e) => mostrar(`Promise rejeitada: ${String((e.reason as { stack?: string })?.stack ?? e.reason)}`));
}

createRoot(document.getElementById('root')!).render(<App />);

// Kernel Rust sempre ativo em produção (decisão do dono de 2026-11-06): fatias A e B do v2 (0047 §12, 0050) e kernel v1 (booleanas e offset). Só em DEV a URL (`?kernel=ts`, `?kernelFatias=`) desliga, para depuração. `resolveLevel` passa a pedir o nível ao Rust
// (no modo sombra, também compara com o TS, que nunca é o resultado exibido). O despacho é instalado já no boot: até o wasm carregar, o editor mostra
// "calculando…" (`kernelPendente`) em vez de resultado do TypeScript, e recalcula quando ele chega. Se o wasm falhar, o erro é explícito (nunca TypeScript). Sem a
// fatia ligada (só DEV), nada é instalado nem baixado.
const despacho = configDoDespacho();
if (despacho.fatiaA || despacho.fatiaB) void iniciarDespachoKernel(despacho);

// Diagnóstico discreto do furo por contorno (docs/estudo-esquadrias/36): o cliente real está instalado NESTA thread? Só leitura.
(window as unknown as { __hestiaFuro: unknown }).__hestiaFuro = {
  clienteInstalado: () => clienteFuroContorno() !== null,
  diagnostico: diagnosticoFuroReal,
  worker: diagnosticoFuroDoWorker,
};

// Ganchos de depuração para testes no navegador (?debug=1). `resolveSlabs` e `resolveFloors` deixam o e2e medir o furo da
// escada na laje e a área de cada camada de piso (decisão 0025); `junctionLevel` e `cutLevelByJunction` deixam o e2e
// conferir o recorte da parede pela junção (0023 §10, P7c parte 2).
if (new URLSearchParams(location.search).has('debug')) {
  // Diagnóstico do kernel experimental (docs/decisoes/0045): estado e medição do seam, para o e2e.
  (window as unknown as { __hestiaKernel: unknown }).__hestiaKernel = {
    estado: estadoKernel,
    medicao: medicaoOperacoes,
  };
  void Promise.all([import('./editor/controller.ts'), import('./editor/state.ts'), import('@hestia/engine'), import('@hestia/tools'), import('@hestia/model'), import('./editor/paneStore.ts'), import('./editor/layoutTree.ts'), import('./editor/paneStyle.ts'), import('./ui/familia/familiaStore.ts')]).then(([c, s, e, t, m, ps, lt, pst, f]) => {
    (window as unknown as { __hestia: unknown }).__hestia = {
      editor: c.editor,
      abrirPorFases: (t: string, n: string) => import('./editor/aberturaProjeto.ts').then((a) => a.abrirProjetoPorFases(t, n)),
      priorizar: (alvo: { nivel?: string; vista?: string }) => import('./editor/aberturaProjeto.ts').then((a) => a.priorizar(alvo)),
      useUi: s.useUi,
      usePanes: ps.usePanes,
      layoutTreeOps: lt.layoutTreeOps,
      descreverEstiloAplicado: pst.descreverEstiloAplicado,
      resolveSlabs: e.resolveSlabs,
      resolveFloors: e.resolveFloors,
      resolveStairs: e.resolveStairs,
      stairArrivalTop: e.stairArrivalTop,
      // Miniatura da biblioteca (o e2e confere que ela sai com o modelo, salvando fora da aba 3D).
      miniatura: () => import('./editor/miniatura.ts').then((m) => m.capturarMiniatura3d()),
      resolveLevel: e.resolveLevel,
      executarResolucao: () => import('@hestia/engine/src/worker/executor.ts').then((x) => x.executarResolucao),
      junctionLevel: e.junctionLevel,
      cutLevelByJunction: e.cutLevelByJunction,
      quantifyLevel: e.quantifyLevel,
      sectionSnapIndex: t.sectionSnapIndex,
      sectionSnapIndexDoProjeto: t.sectionSnapIndexDoProjeto,
      // Guarda-corpo (decisão 0055, §21): só em DEV, fora do build de produção.
      ...(import.meta.env.DEV
        ? {
            servicoGuardaCorpo: e.servicoGuardaCorpo,
            visibilidade: () => import('./editor/viewVisibility.ts'),
            ifc: () => import('./editor/ifcExport.ts'),
          }
        : {}),
      model: m,
      engine: e,
      actions: () => import('./actions/registry.ts'),
      renderView: () => import('./editor/renderView.ts'),
      session: () => import('./session/host.ts'),
      tools: t,
      useFamilia: f.useFamilia,
      // Preventivo de incêndio (0.2.9, M94): store da cobertura e do painel, para o e2e.
      preventivo: () => import('./ui/preventivo/preventivoStore.ts'),
    };
  });
}
