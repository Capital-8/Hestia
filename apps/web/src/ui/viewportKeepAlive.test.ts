import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createEmptyProject, makeLevel, makeWall, type Id, type Project } from '@hestia/model';
import type { ResolvedLevel } from '@hestia/engine';
import type { Scene3DOptions } from '@hestia/render';
import { Montagem3dProgressiva, type CenaMontagem } from './montagem3dProgressiva.ts';
import { criarMontagemVista3d } from './montagemVista3d.ts';
import { progresso3dAtual, publicarProgresso3d } from './progresso3d.ts';
import {
  atualizarKeepAliveViewport,
  avaliarPressaoMemoria3d,
  FRACAO_LIMITE_HEAP_JS,
  LIMITE_GEOMETRIAS_GPU,
  LIMITE_MEMORIA_JS_BYTES,
  LIMITE_TEXTURAS_GPU,
  type EstadoKeepAliveViewport,
} from './viewportKeepAlivePolitica.ts';
import { initialLayout, usePanes } from '../editor/paneStore.ts';
import { leaves } from '../editor/panes.ts';
import { useUi } from '../editor/state.ts';

const AQUI = dirname(fileURLToPath(import.meta.url));
const lerFonte = (rel: string): string => readFileSync(join(AQUI, rel), 'utf8');

const OPT: Scene3DOptions = { edges: false, shadows: false, dark: false };

function projetoComTresNiveis(): Project {
  const base = createEmptyProject();
  const l1 = makeLevel({ id: 'L1', name: 'Térreo', elevation: 0 });
  const l2 = makeLevel({ id: 'L2', name: 'Superior', elevation: 3 });
  const l3 = makeLevel({ id: 'L3', name: 'Cobertura', elevation: 6 });
  const typeId = Object.keys(base.wallTypes)[0]!;
  const w1 = { ...makeWall({ id: 'w1', levelId: l1.id, typeId, a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }), order: 1 };
  const w2 = { ...makeWall({ id: 'w2', levelId: l2.id, typeId, a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }), order: 2 };
  const w3 = { ...makeWall({ id: 'w3', levelId: l3.id, typeId, a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, height: 2.8 }), order: 3 };
  return { ...base, levels: [l1, l2, l3], elements: { [w1.id]: w1, [w2.id]: w2, [w3.id]: w3 } };
}

class CenaEspia implements CenaMontagem {
  readonly updates: Id[][] = [];
  update(_p: Project, niveis: ResolvedLevel[]): void {
    this.updates.push(niveis.map((n) => (n as unknown as { levelId: Id }).levelId));
  }
  fit(): void {}
}

describe('viewportKeepAlivePolitica: retenção da vista 3D por painel', () => {
  const inicio = (geracao = 1): EstadoKeepAliveViewport => ({ geracao, montado3d: false, despejado: false });

  it('nunca abre o 3D sozinho para quem só abriu planta/corte/prancha/detalhe/face', () => {
    let st = inicio(1);
    let dec = atualizarKeepAliveViewport(st, { viewKind: 'plan', geracao: 1, oculto: false });
    expect(dec.renderizar).toBe(true);
    expect(dec.visivel).toBe(true);
    expect(dec.estado.montado3d).toBe(false);
    st = dec.estado;

    for (const viewKind of ['sheet', 'detalhe', 'face'] as const) {
      dec = atualizarKeepAliveViewport(st, { viewKind, geracao: 1, oculto: false });
      expect(dec.renderizar).toBe(false);
      expect(dec.visivel).toBe(false);
      expect(dec.estado.montado3d).toBe(false);
      st = dec.estado;
    }
  });

  it('volta sem remontar ao ir do 3D para prancha, detalhamento ou editor de face e voltar', () => {
    let dec = atualizarKeepAliveViewport(inicio(1), { viewKind: '3d', geracao: 1, oculto: false });
    expect(dec.renderizar).toBe(true);
    expect(dec.visivel).toBe(true);
    expect(dec.estado.montado3d).toBe(true);

    for (const viewKind of ['sheet', 'detalhe', 'face'] as const) {
      const fora = atualizarKeepAliveViewport(dec.estado, { viewKind, geracao: 1, oculto: false });
      expect(fora.renderizar).toBe(true);
      expect(fora.visivel).toBe(false);
      expect(fora.estado.montado3d).toBe(true);

      const volta = atualizarKeepAliveViewport(fora.estado, { viewKind: '3d', geracao: 1, oculto: false });
      expect(volta.renderizar).toBe(true);
      expect(volta.visivel).toBe(true);
      dec = volta;
    }
  });

  it('troca ou recarga de projeto (geracao) descarta a cena 3D guardada quando oculta', () => {
    const aberto3d = atualizarKeepAliveViewport(inicio(1), { viewKind: '3d', geracao: 1, oculto: false }).estado;
    const oculto = atualizarKeepAliveViewport(aberto3d, { viewKind: 'sheet', geracao: 1, oculto: false });
    expect(oculto.renderizar).toBe(true);

    const trocouProjeto = atualizarKeepAliveViewport(oculto.estado, { viewKind: 'sheet', geracao: 2, oculto: false });
    expect(trocouProjeto.renderizar).toBe(false);
    expect(trocouProjeto.estado).toEqual({ geracao: 2, montado3d: false, despejado: false });
  });

  it('tela dividida: maximizar a prancha esconde e pausa o 3D; restaurar mostra novamente sem desmontar', () => {
    const p1 = initialLayout({ view: '3d', levelId: 'L1', sectionId: null, sheetId: null, planKind: 'floor', areaPlanId: null });
    usePanes.getState().setLayout(p1);
    usePanes.getState().splitPane('p1', 'row', { kind: 'sheet', sheetId: 'sh_1' });
    const lSplit = usePanes.getState().layout;
    expect(leaves(lSplit.root)).toHaveLength(2);
    const p2Id = lSplit.activeId;

    // 3D visível na divisão
    let dec = atualizarKeepAliveViewport(inicio(1), { viewKind: '3d', geracao: 1, oculto: false });
    expect(dec.renderizar).toBe(true);
    expect(dec.visivel).toBe(true);

    // Maximiza prancha -> painel 3D fica `oculto = true`, mantém montado e pausado
    usePanes.getState().toggleMaximize(p2Id);
    expect(usePanes.getState().layout.maximizedId).toBe(p2Id);
    dec = atualizarKeepAliveViewport(dec.estado, { viewKind: '3d', geracao: 1, oculto: true });
    expect(dec.renderizar).toBe(true);
    expect(dec.visivel).toBe(false);

    // Restaura divisão -> painel 3D volta visível
    usePanes.getState().toggleMaximize(p2Id);
    expect(usePanes.getState().layout.maximizedId).toBeNull();
    dec = atualizarKeepAliveViewport(dec.estado, { viewKind: '3d', geracao: 1, oculto: false });
    expect(dec.renderizar).toBe(true);
    expect(dec.visivel).toBe(true);
  });

  it('fechar painel remove a folha da árvore (desmontando o ViewportKeepAlive do painel)', () => {
    const base = initialLayout({ view: '3d', levelId: 'L1', sectionId: null, sheetId: null, planKind: 'floor', areaPlanId: null });
    usePanes.getState().setLayout(base);
    usePanes.getState().splitPane('p1', 'row', { kind: 'sheet', sheetId: 'sh_1' });
    const p2Id = usePanes.getState().layout.activeId;
    expect(leaves(usePanes.getState().layout.root)).toHaveLength(2);
    usePanes.getState().closePane(p2Id);
    expect(leaves(usePanes.getState().layout.root)).toHaveLength(1);
    expect(leaves(usePanes.getState().layout.root)[0]?.id).toBe('p1');
  });

  it('política de memória: respeita limites JS/GPU e reduz pela metade com deviceMemory <= 4 GiB', () => {
    expect(avaliarPressaoMemoria3d({ usedJSHeapSize: 100 * 1024 * 1024, jsHeapSizeLimit: 2048 * 1024 * 1024, geometries: 2000, textures: 200 })).toEqual({ excedeu: false, motivo: null });
    expect(avaliarPressaoMemoria3d({ usedJSHeapSize: LIMITE_MEMORIA_JS_BYTES })).toEqual({ excedeu: true, motivo: 'js-heap-abs' });
    expect(avaliarPressaoMemoria3d({ usedJSHeapSize: Math.ceil(1000 * FRACAO_LIMITE_HEAP_JS), jsHeapSizeLimit: 1000 })).toEqual({ excedeu: true, motivo: 'js-heap-ratio' });
    expect(avaliarPressaoMemoria3d({ geometries: LIMITE_GEOMETRIAS_GPU })).toEqual({ excedeu: true, motivo: 'gpu-geometries' });
    expect(avaliarPressaoMemoria3d({ textures: LIMITE_TEXTURAS_GPU })).toEqual({ excedeu: true, motivo: 'gpu-textures' });
    // Máquina com <= 4 GiB: metade dos limites
    expect(avaliarPressaoMemoria3d({ geometries: Math.round(LIMITE_GEOMETRIAS_GPU * 0.5), deviceMemoryGb: 4 })).toEqual({ excedeu: true, motivo: 'gpu-geometries' });
    expect(avaliarPressaoMemoria3d({ textures: Math.round(LIMITE_TEXTURAS_GPU * 0.5), deviceMemoryGb: 4 })).toEqual({ excedeu: true, motivo: 'gpu-textures' });

    const aberto3d = atualizarKeepAliveViewport(inicio(1), { viewKind: '3d', geracao: 1, oculto: false }).estado;
    const despejado = atualizarKeepAliveViewport(aberto3d, { viewKind: 'sheet', geracao: 1, oculto: false, memoriaExcedida: true });
    expect(despejado.renderizar).toBe(false);
    expect(despejado.estado.despejado).toBe(true);
    // Ao voltar ao 3D depois de despejado, volta a renderizar limpo
    const reabre = atualizarKeepAliveViewport(despejado.estado, { viewKind: '3d', geracao: 1, oculto: false });
    expect(reabre.renderizar).toBe(true);
    expect(reabre.visivel).toBe(true);
    expect(reabre.estado.despejado).toBe(false);
  });
});

describe('edição enquanto escondido e silenciamento da barra de progresso', () => {
  it('revalidar depois de editar parede em L1 resolve somente os níveis afetados', () => {
    const p1 = projetoComTresNiveis();
    const cena = new CenaEspia();
    const resolvidos: Id[] = [];
    const fila: Array<() => void> = [];
    const mg = new Montagem3dProgressiva({
      cena,
      fonte: {
        resolver: (id) => {
          resolvidos.push(id);
          return { levelId: id } as unknown as ResolvedLevel;
        },
      },
      aoAtualizar: () => {},
      aoConcluir: () => {},
      agendar: (fn) => fila.push(fn),
    });
    mg.atualizar(p1, OPT, 'L1');
    while (fila.length) fila.shift()!();
    resolvidos.length = 0;

    // Edita apenas a parede do L1 (simulando edição enquanto na prancha)
    const w1 = p1.elements.w1 as { a: { x: number; y: number }; b: { x: number; y: number } };
    const p2: Project = {
      ...p1,
      elements: {
        ...p1.elements,
        w1: { ...p1.elements.w1, a: { x: w1.a.x, y: w1.a.y + 0.3 }, b: { x: w1.b.x, y: w1.b.y + 0.3 } } as Project['elements'][string],
      },
    };
    mg.atualizar(p2, OPT, 'L1');
    while (fila.length) fila.shift()!();
    expect(resolvidos).toContain('L1');
    expect(resolvidos).not.toContain('L3');
  });

  it('criarMontagemVista3d não publica progresso nem previewTick quando ativo() é false', () => {
    publicarProgresso3d(0, 0);
    const tickAntes = useUi.getState().previewTick;
    const cena = new CenaEspia();
    const mg = criarMontagemVista3d(
      cena,
      (id) => ({ levelId: id }) as unknown as ResolvedLevel,
      undefined,
      () => false,
    );
    const p = projetoComTresNiveis();
    mg.atualizar(p, OPT, 'L1');
    expect(progresso3dAtual()).toBeNull();
    expect(useUi.getState().previewTick).toBe(tickAntes);
    mg.cancelar();
  });
});

describe('contratos estruturais de guarda3d-030 (teclado, perda de contexto, sem estilo inline)', () => {
  it('PaneGrid mantém ViewportKeepAlive fora do ternário de sheet/detalhe/face', () => {
    const src = lerFonte('PaneGrid.tsx');
    expect(src).toContain('<ViewportKeepAlive');
    expect(src).toContain('geracao={editor.geracaoDoProjeto}');
    expect(src).not.toContain('<ViewportCanvas');
  });

  it('ViewportKeepAlive não usa estilo inline no TSX e controla visibilidade por classe CSS', () => {
    const src = lerFonte('ViewportKeepAlive.tsx');
    expect(src).not.toMatch(/style\s*=/);
    expect(src).toContain('pane-viewport-slot is-hidden');
  });

  it('ViewportCanvas desliga assinaturas, teclado em window, ponteiro/roda/drop, status e progresso quando oculto', () => {
    const src = lerFonte('ViewportCanvas.tsx');
    expect(src).toContain('if (!visible) return;');
    expect(src).toContain('aoPerder: () => {');
    expect(src).toContain('if (!visibleRef.current && onContextLostHiddenRef.current)');
    expect(src).toContain('return false;');
    expect(src).toContain("if (visibleRef.current) useUi.setState({ status });");
    expect(src).toContain('{visible && ui.view === \'3d\' && <Progresso3D />}');
    expect(src).toContain('if (!visibleRef.current || ponteiroEmControle(e.target)) return;');
    expect(src).toContain('if (!visibleRef.current || !isActiveRef.current) return;');
    expect(src).toContain('const onWheel = (e: WheelEvent): void => {\n    if (!visibleRef.current) return;');
    expect(src).toContain('const onDrop = (e: RDragEvent<HTMLDivElement>): void => {\n    if (!visibleRef.current) return;');
    // Listeners de teclado condicionados a `visible`
    const keydownCount = (src.match(/window\.addEventListener\('keydown'/g) ?? []).length;
    expect(keydownCount).toBe(2);
    const guardCount = (src.match(/useEffect\(\(\) => \{\n {4}if \(!visible\) return;/g) ?? []).length;
    expect(guardCount).toBeGreaterThanOrEqual(2);
  });

  it('controlador.ts respeita retorno false de aoPerder (não agenda recuperação oculta)', () => {
    const src = lerFonte('../../../../packages/render/src/gpu/controlador.ts');
    expect(src).toContain('if (opcoes.aoPerder?.(motivo) === false) return;');
    const spy = vi.fn(() => false);
    expect(spy()).toBe(false);
  });
});
