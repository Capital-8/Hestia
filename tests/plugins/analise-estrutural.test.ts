// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck -- testa um suplemento JavaScript (main.js sem tipos) com um ctx mock.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createEmptyProject, makeBeam, makeColumn, makeFooting, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';

const RAIZ = path.resolve(import.meta.dirname, '../..');
const PASTA = path.join(RAIZ, 'plugins-exemplo', 'analise-estrutural');
const WASM = path.join(PASTA, 'wasm', 'solver.wasm');

interface Modulo {
  PADROES: Record<string, unknown>;
  extrairModelo(project: unknown): {
    pilares: unknown[];
    vigas: unknown[];
    sapatas: unknown[];
    temEstrutura: boolean;
  };
  calcularAnalise(project: unknown, solver?: unknown, opcoes?: unknown): {
    resultados: Array<{ id: string; kind: string; utilizacao: number; estado: string; cor: string; verificacao: Record<string, number> }>;
    resumo: Record<string, unknown>;
  };
  analisar(ctx: unknown): Promise<{ title: { pt: string; en: string }; message: { pt: string; en: string } }>;
  relatorioHtml(ctx: unknown, input: { project: Project; fileName?: string }): Promise<string>;
}

async function importarModulo(): Promise<Modulo> {
  const url = pathToFileURL(path.join(PASTA, 'main.js')).href;
  return (await import(/* @vite-ignore */ url)) as Modulo;
}

function projetoPortico(nome = 'Pórtico Teste'): Project {
  const base = createEmptyProject(nome);
  const elementos = {
    col1: { ...makeColumn({ id: 'col1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, topLevelId: 'lv_1', height: 3 }), order: 1 },
    col2: { ...makeColumn({ id: 'col2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 0 }, topLevelId: 'lv_1', height: 3 }), order: 2 },
    vg1: { ...makeBeam({ id: 'vg1', typeId: 'bt_conc_15x40', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }), order: 3 },
    vg2: { ...makeBeam({ id: 'vg2', typeId: 'bt_conc_15x40', levelId: 'lv_1', a: { x: 0, y: 0 }, b: { x: 0, y: 3 }, sag: 0.1 }), order: 4 },
    sap1: { ...makeFooting({ id: 'sap1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, columnId: 'col1' }), order: 5 },
    sap2: { ...makeFooting({ id: 'sap2', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 4, y: 0 }, columnId: 'col2' }), order: 6 },
  };
  return { ...base, elements: elementos as Project['elements'], nextOrder: 10 };
}

function projetoCritico(): Project {
  const base = projetoPortico('Pórtico Crítico');
  const tipoOriginal = base.beamTypes.bt_conc_15x40;
  return {
    ...base,
    beamTypes: {
      ...base.beamTypes,
      bt_conc_15x40: { ...tipoOriginal, width: 0.05, depth: 0.05 },
    },
  };
}

function criarCtx(project: Project, opts: { cancelarNoProgresso?: boolean; semWasm?: boolean; usarWasmReal?: boolean } = {}) {
  const overlays: unknown[] = [];
  const dados = new Map<string, unknown>();
  const progressos: Array<{ progresso: unknown; mensagem?: string }> = [];
  const logs: Array<{ level: string; text: string }> = [];
  const controller = new AbortController();
  let jobName = '';

  const wasmBytes = (): Uint8Array | null => {
    if (opts.semWasm) return null;
    if (opts.usarWasmReal === false) return null;
    if (!existsSync(WASM)) return null;
    return new Uint8Array(readFileSync(WASM));
  };

  const ctx = {
    pluginId: 'dev.hestia.analise-estrutural',
    log: {
      info: (text: unknown) => logs.push({ level: 'info', text: String(text) }),
      warn: (text: unknown) => logs.push({ level: 'warn', text: String(text) }),
      error: (text: unknown) => logs.push({ level: 'error', text: String(text) }),
    },
    model: { read: async () => structuredClone(project) },
    data: {
      get: async (key: string) => dados.get(key),
      set: async (key: string, value: unknown) => { dados.set(key, structuredClone(value)); },
      delete: async (key: string) => { dados.delete(key); },
      element: {
        get: async () => undefined,
        keys: async () => [],
        set: async () => undefined,
        delete: async () => undefined,
      },
    },
    jobs: {
      run: async (spec: { name: string; run: (signal: AbortSignal, progress: (p: unknown, m?: string) => void) => unknown }) => {
        jobName = spec.name;
        const done = Promise.resolve().then(() => spec.run(controller.signal, (p, m) => {
          progressos.push({ progresso: p, ...(m !== undefined ? { mensagem: m } : {}) });
          if (opts.cancelarNoProgresso) controller.abort();
        }));
        return { id: 'job-analise-1', done };
      },
    },
    overlay: {
      set: async (overlay: unknown) => {
        overlays.push(structuredClone(overlay));
        return overlays.length;
      },
      update: async () => 0,
      clear: async () => undefined,
    },
    assets: {
      list: async () => ['wasm/solver.wasm'],
      bytes: async (name: string) => (name === 'wasm/solver.wasm' ? wasmBytes() : null),
    },
  };

  return { ctx, overlays, dados, progressos, logs, getJobName: () => jobName };
}

describe('analise-estrutural: extração e solver', () => {
  it('extrai pilares, vigas e sapatas com seções, materiais e comprimento real do arco', async () => {
    const mod = await importarModulo();
    const modelo = mod.extrairModelo(projetoPortico());
    expect(modelo.temEstrutura).toBe(true);
    expect(modelo.pilares.map((p) => p.id)).toEqual(['col1', 'col2']);
    expect(modelo.vigas.map((v) => v.id)).toEqual(['vg1', 'vg2']);
    expect(modelo.sapatas.map((s) => s.id)).toEqual(['sap1', 'sap2']);
    const vg2 = modelo.vigas.find((v) => v.id === 'vg2') as { comprimento: number; secao: { area: number } };
    expect(vg2.comprimento).toBeGreaterThan(3);
    expect(vg2.secao.area).toBeCloseTo(0.15 * 0.4, 10);
  });

  it('WASM e fallback JS produzem os mesmos resultados', async () => {
    const mod = await importarModulo();
    const comWasm = criarCtx(projetoPortico());
    await mod.analisar(comWasm.ctx);
    const semWasm = criarCtx(projetoPortico(), { semWasm: true });
    await mod.analisar(semWasm.ctx);

    expect(comWasm.logs.filter((l) => l.level === 'warn')).toEqual([]);
    const resumoWasm = comWasm.dados.get('ultimoResultado') as { motor: string; elementos: Array<{ id: string; utilizacao: number }> };
    const resumoJs = semWasm.dados.get('ultimoResultado') as { motor: string; elementos: Array<{ id: string; utilizacao: number }> };
    expect(resumoWasm.motor).toBe('wasm');
    expect(resumoJs.motor).toBe('js');
    expect(resumoWasm.elementos.map((e) => e.id)).toEqual(resumoJs.elementos.map((e) => e.id));
    for (let i = 0; i < resumoWasm.elementos.length; i += 1) {
      expect(resumoWasm.elementos[i]!.utilizacao).toBeCloseTo(resumoJs.elementos[i]!.utilizacao, 10);
    }
  });
});

describe('analise-estrutural: comando analisar', () => {
  it('projeto com pórtico gera overlay, legenda, resumo e mensagem', async () => {
    const mod = await importarModulo();
    const mock = criarCtx(projetoPortico());
    const resposta = await mod.analisar(mock.ctx);

    expect(mock.getJobName()).toBe('Análise estrutural');
    expect(mock.progressos.length).toBeGreaterThan(0);
    expect(mock.progressos.some((p) => p.mensagem && p.mensagem.length > 0)).toBe(true);
    expect(mock.progressos[mock.progressos.length - 1]!.progresso).toBe(1);

    expect(mock.overlays).toHaveLength(1);
    const overlay = mock.overlays[0] as {
      layers: Array<{ kind: string; colors: Record<string, string> }>;
      legend: { title: string; items: Array<{ color: string; label: string }> };
    };
    expect(overlay.layers[0]!.kind).toBe('elements');
    expect(Object.keys(overlay.layers[0]!.colors).sort()).toEqual(['col1', 'col2', 'sap1', 'sap2', 'vg1', 'vg2']);
    for (const cor of Object.values(overlay.layers[0]!.colors)) expect(cor).toMatch(/^#[0-9a-f]{6}$/);
    expect(overlay.legend.title).toBe('Taxa de utilização');
    expect(overlay.legend.items.map((i) => i.color)).toEqual(['#22c55e', '#f59e0b', '#ef4444']);

    const resumo = mock.dados.get('ultimoResultado') as {
      total: number;
      contagem: { vigas: number; pilares: number; sapatas: number };
      motor: string;
      critico: { id: string };
      elementos: Array<{ id: string; estado: string }>;
      geradoEm: string;
    };
    expect(resumo.total).toBe(6);
    expect(resumo.contagem).toEqual({ vigas: 2, pilares: 2, sapatas: 2 });
    expect(resumo.motor).toBe('wasm');
    expect(resumo.critico.id).toBeTruthy();
    expect(resumo.geradoEm).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(resposta.title.pt).toBe('Análise estrutural');
    expect(resposta.message.pt).toContain('Elementos analisados: 6');
    expect(resposta.message.pt).toContain('Motor: WASM');
  });

  it('caso crítico classifica estado e pinta de vermelho', async () => {
    const mod = await importarModulo();
    const mock = criarCtx(projetoCritico());
    const resposta = await mod.analisar(mock.ctx);
    const overlay = mock.overlays[0] as { layers: Array<{ colors: Record<string, string> }> };
    expect(overlay.layers[0]!.colors.vg1).toBe('#ef4444');
    const resumo = mock.dados.get('ultimoResultado') as {
      estados: { critico: number };
      critico: { id: string; estado: string };
    };
    expect(resumo.estados.critico).toBeGreaterThan(0);
    expect(resumo.critico.estado).toBe('critico');
    expect(resposta.message.pt).toContain('crítico');
  });

  it('projeto sem elementos estruturais devolve mensagem amigável e não seta overlay', async () => {
    const mod = await importarModulo();
    const mock = criarCtx(createEmptyProject('Sem estrutura'));
    const resposta = await mod.analisar(mock.ctx);
    expect(resposta.message.pt).toContain('Nenhum elemento estrutural');
    expect(mock.overlays).toHaveLength(0);
    expect(mock.dados.has('ultimoResultado')).toBe(false);
  });

  it('cancelamento não seta overlay nem resumo', async () => {
    const mod = await importarModulo();
    const mock = criarCtx(projetoPortico(), { cancelarNoProgresso: true });
    const resposta = await mod.analisar(mock.ctx);
    expect(resposta.message.pt).toContain('cancelada');
    expect(mock.overlays).toHaveLength(0);
    expect(mock.dados.has('ultimoResultado')).toBe(false);
  });

  it('é determinístico para o mesmo projeto e motor', async () => {
    const mod = await importarModulo();
    const a = criarCtx(projetoPortico());
    const b = criarCtx(projetoPortico());
    await mod.analisar(a.ctx);
    await mod.analisar(b.ctx);
    expect(a.overlays[0]).toEqual(b.overlays[0]);
    const resumoA = { ...(a.dados.get('ultimoResultado') as Record<string, unknown>) };
    const resumoB = { ...(b.dados.get('ultimoResultado') as Record<string, unknown>) };
    delete resumoA.geradoEm;
    delete resumoB.geradoEm;
    expect(resumoA).toEqual(resumoB);
  });
});

describe('analise-estrutural: exportador HTML', () => {
  it('gera HTML autocontido em pt-BR com ids, status, legenda e nomes escapados', async () => {
    const mod = await importarModulo();
    const projeto = projetoPortico('Pórtico <Teste> & "Cia"');
    const mock = criarCtx(projeto);
    const html = await mod.relatorioHtml(mock.ctx, { project: projeto, fileName: 'portico.html' });
    expect(typeof html).toBe('string');
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<html lang="pt-BR">');
    expect(html).toContain('<style>');
    expect(html).toContain('Pórtico &lt;Teste&gt; &amp; &quot;Cia&quot;');
    expect(html).not.toContain('Pórtico <Teste>');
    for (const id of ['col1', 'col2', 'vg1', 'vg2', 'sap1', 'sap2']) expect(html).toContain(id);
    expect(html).toContain('OK');
    expect(html).toContain('Taxa de utilização');
    expect(html).toContain('#22c55e');
    expect(html).toContain('Pré-dimensionamento simplificado');
    expect(html).toContain('Gerado em');
    expect(html).toContain('motor de cálculo: WASM');
  });

  it('recalcula com fallback JS quando o wasm não está disponível', async () => {
    const mod = await importarModulo();
    const projeto = projetoPortico();
    const mock = criarCtx(projeto, { semWasm: true });
    const html = await mod.relatorioHtml(mock.ctx, { project: projeto, fileName: 'portico.html' });
    expect(html).toContain('JS (fallback)');
    expect(html).toContain('vg1');
  });

  it('projeto sem elementos gera relatório com aviso de tabela vazia', async () => {
    const mod = await importarModulo();
    const projeto = createEmptyProject('Vazio');
    const mock = criarCtx(projeto);
    const html = await mod.relatorioHtml(mock.ctx, { project: projeto });
    expect(html).toContain('Nenhum elemento estrutural encontrado no projeto.');
  });
});
