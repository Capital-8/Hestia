import { describe, expect, it } from 'vitest';
import type { CaptureRequest, CaptureResult } from '../capture.ts';
import type { ChatVisualCapture } from '../chat.ts';
import type { JsonValue } from '../types.ts';
import {
  CAPTURA_VISUAL,
  ESTADO_CONSTRUCAO_VISUAL_INICIAL,
  IDIOMAS_CONFERENCIA_VISUAL,
  LIMIAR_PAREDES_ABERTURAS,
  MAX_RODADAS_VISUAIS,
  avaliarConferenciaVisual,
  cameraExterna3d,
  construcaoVisualGrande,
  modeloTemVisao,
  registrarConstrucaoVisual,
  textosConferenciaVisual,
} from './conferenciaVisual.ts';

const aplicado = (id: string, appliedCommands = 1, applied = true): unknown => ({
  detail: 'ok',
  result: { id, applied, appliedCommands, dryRun: false },
});

describe('construção grande e visão do modelo', () => {
  it('reconhece casa, sobrado, ambiente completo e várias paredes/aberturas aplicadas', () => {
    let estado = ESTADO_CONSTRUCAO_VISUAL_INICIAL;
    estado = registrarConstrucaoVisual(estado, 'hestia_action', aplicado('casa.criar', 20));
    expect(construcaoVisualGrande(estado)).toBe(true);

    for (const acao of ['sobrado.criar', 'ambiente.completo']) {
      const e = registrarConstrucaoVisual(ESTADO_CONSTRUCAO_VISUAL_INICIAL, 'hestia_action', aplicado(acao, 8));
      expect(construcaoVisualGrande(e), acao).toBe(true);
    }

    let manual = ESTADO_CONSTRUCAO_VISUAL_INICIAL;
    for (let i = 0; i < LIMIAR_PAREDES_ABERTURAS - 1; i++) {
      manual = registrarConstrucaoVisual(manual, 'hestia_action', aplicado(i % 2 === 0 ? 'parede.criar' : 'abertura.criar'));
    }
    expect(construcaoVisualGrande(manual)).toBe(false);
    manual = registrarConstrucaoVisual(manual, 'hestia_action', aplicado('parede.criar'));
    expect(manual.paredesAberturas).toBe(LIMIAR_PAREDES_ABERTURAS);
    expect(construcaoVisualGrande(manual)).toBe(true);
    expect(LIMIAR_PAREDES_ABERTURAS).toBe(4);
  });

  it('ignora mutações ensaiadas/descartadas e ferramentas de leitura', () => {
    const ensaio = registrarConstrucaoVisual(ESTADO_CONSTRUCAO_VISUAL_INICIAL, 'hestia_action', aplicado('casa.criar', 20, false));
    expect(construcaoVisualGrande(ensaio)).toBe(false);
    const leitura = registrarConstrucaoVisual(ESTADO_CONSTRUCAO_VISUAL_INICIAL, 'hestia_query', {
      detail: 'ok',
      result: { id: 'casa.criar', applied: true },
    });
    expect(construcaoVisualGrande(leitura)).toBe(false);
  });

  it('decide visão pelo valor declarado ou por marca genérica do identificador', () => {
    expect(modeloTemVisao('modelo-vision')).toBe(true);
    expect(modeloTemVisao('modelo-vl-max')).toBe(true);
    expect(modeloTemVisao('modelo-teste')).toBe(false);
    expect(modeloTemVisao('modelo-texto')).toBe(false);
    expect(modeloTemVisao('modelo-texto', true)).toBe(true);
    expect(modeloTemVisao('modelo-vision', false)).toBe(false);
    expect(modeloTemVisao('')).toBe(false);
  });

  it('calcula perspectiva 3D externa acima e fora da caixa do projeto', () => {
    const cam = cameraExterna3d({ minX: 0, minY: 0, maxX: 10, maxY: 8, minZ: 0, maxZ: 5 });
    expect(cam.target).toEqual({ x: 5, y: 4, z: 2.5 });
    expect(cam.eye.x).toBeCloseTo(16.5);
    expect(cam.eye.y).toBeCloseTo(-7.5);
    expect(cam.eye.z).toBeCloseTo(11.125);
    expect(cam.up).toEqual({ x: 0, y: 0, z: 1 });
    expect(cam.fov).toBe(45);
  });
});

interface Cenario {
  readonly pedidos: CaptureRequest[];
  readonly capturas: ChatVisualCapture[];
  readonly consultas: string[];
}

function cenario(
  resumo: JsonValue = {
    levels: [
      { id: 'lv_0', name: 'Térreo' },
      { id: 'lv_1', name: 'Superior' },
    ],
    views: [
      { id: 'sv_corte', name: 'Corte A', kind: 'section' },
      { id: 'sv_elev', name: 'Elevação', kind: 'elevation' },
    ],
    bounds: { minX: 0, minY: 0, maxX: 10, maxY: 8, minZ: 0, maxZ: 5 },
  } as unknown as JsonValue,
): { estado: Cenario; opts: Parameters<typeof avaliarConferenciaVisual>[0] } {
  const estado: Cenario = { pedidos: [], capturas: [], consultas: [] };
  const opts = {
    consultar: async (kind: string) => {
      estado.consultas.push(kind);
      return resumo;
    },
    capturar: async (request: CaptureRequest): Promise<CaptureResult> => {
      estado.pedidos.push(request);
      return {
        kind: request.kind,
        mime: 'image/png',
        base64: 'AAAA',
        width: request.width ?? 64,
        height: request.height ?? 64,
      };
    },
    conferirVisualmente: true,
    temVisao: true,
    construcaoGrande: true,
    rodadaVisual: 0,
    stopped: () => false,
    emitirCapturas: (captures: readonly ChatVisualCapture[]) => estado.capturas.push(...captures),
    assistantText: 'Casa criada.',
  } satisfies Parameters<typeof avaliarConferenciaVisual>[0];
  return { estado, opts };
}

describe('avaliarConferenciaVisual', () => {
  it('captura planta de cada pavimento, 3D externo e corte, em tamanho enxuto, e monta a mensagem com imagens', async () => {
    const { estado, opts } = cenario();
    const decisao = await avaliarConferenciaVisual(opts);
    expect(decisao.acao).toBe('conferir');
    if (decisao.acao !== 'conferir') return;
    expect(decisao.rodadaVisual).toBe(1);
    expect(estado.consultas).toEqual(['projeto.resumo']);
    expect(estado.pedidos).toHaveLength(4);
    expect(estado.pedidos[0]).toEqual({ kind: 'plan', levelId: 'lv_0', width: 640, height: 480 });
    expect(estado.pedidos[1]).toEqual({ kind: 'plan', levelId: 'lv_1', width: 640, height: 480 });
    expect(estado.pedidos[2]).toMatchObject({ kind: '3d', width: 640, height: 480 });
    expect(estado.pedidos[2]?.camera?.eye.x).toBeGreaterThan(10);
    expect(estado.pedidos[2]?.camera?.eye.y).toBeLessThan(0);
    expect(estado.pedidos[3]).toEqual({ kind: 'section', sectionId: 'sv_corte', width: 640, height: 480 });
    expect(CAPTURA_VISUAL).toEqual({ width: 640, height: 480 });

    expect(estado.capturas.map((c) => c.kind)).toEqual(['plan', 'plan', '3d', 'section']);
    expect(decisao.extraMessages).toHaveLength(2);
    expect(decisao.extraMessages[0]).toEqual({ role: 'assistant', content: 'Casa criada.' });
    const conteudo = decisao.extraMessages[1]?.content;
    expect(Array.isArray(conteudo)).toBe(true);
    const partes = conteudo as ReadonlyArray<{ type: string; text?: string; image_url?: { url: string } }>;
    expect(partes).toHaveLength(5);
    expect(partes[0]?.type).toBe('text');
    const texto = partes[0]?.text ?? '';
    for (const trecho of [
      'Conferência visual automática',
      'Planta — Térreo',
      'Planta — Superior',
      'Perspectiva 3D externa',
      'Corte — Corte A',
      'parede flutuando',
      'ambiente sem porta',
      'porta batendo em parede',
      'escada sem chegada',
      'telhado desencontrado',
      'mobília sobreposta',
    ]) {
      expect(texto).toContain(trecho);
    }
    expect(partes[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } });
  });

  it('pula em silêncio sem opção, sem visão, sem construção grande ou depois de 1 rodada', async () => {
    for (const ajuste of [
      { conferirVisualmente: false },
      { temVisao: false },
      { construcaoGrande: false },
      { rodadaVisual: MAX_RODADAS_VISUAIS },
    ]) {
      const { estado, opts } = cenario();
      const decisao = await avaliarConferenciaVisual({ ...opts, ...ajuste });
      expect(decisao.acao).toBe('done');
      expect(estado.consultas).toEqual([]);
      expect(estado.pedidos).toEqual([]);
      expect(estado.capturas).toEqual([]);
    }
  });

  it('nunca faz mais de uma rodada visual no mesmo pedido e para quando cancelado', async () => {
    const { estado, opts } = cenario();
    const primeira = await avaliarConferenciaVisual({ ...opts, construcaoGrande: true, rodadaVisual: 0 });
    expect(primeira.acao).toBe('conferir');
    const segunda = await avaliarConferenciaVisual({
      ...opts,
      rodadaVisual: primeira.acao === 'conferir' ? primeira.rodadaVisual : 0,
    });
    expect(segunda.acao).toBe('done');
    expect(estado.pedidos).toHaveLength(4);

    const cancelado = cenario();
    const parado = await avaliarConferenciaVisual({ ...cancelado.opts, stopped: () => true });
    expect(parado.acao).toBe('parado');
    expect(cancelado.estado.pedidos).toEqual([]);
  });

  it('falhas de captura são silenciosas e só emite quando alguma imagem existe', async () => {
    const { estado, opts } = cenario();
    const decisao = await avaliarConferenciaVisual({
      ...opts,
      capturar: async (request) => {
        estado.pedidos.push(request);
        throw new Error('vista 3D não montada');
      },
    });
    expect(decisao.acao).toBe('done');
    expect(estado.capturas).toEqual([]);
  });
});

describe('textos da conferência visual nos sete idiomas', () => {
  it('tem roteiro e instrução completos, sem citar normas', () => {
    expect(IDIOMAS_CONFERENCIA_VISUAL).toEqual(['pt', 'en', 'es', 'de', 'fr', 'it', 'pl']);
    const cabecalhos = new Set<string>();
    for (const lang of IDIOMAS_CONFERENCIA_VISUAL) {
      const textos = textosConferenciaVisual(lang);
      expect(textos.cabecalho.trim().length, lang).toBeGreaterThan(0);
      expect(textos.roteiroTitulo.trim().length, lang).toBeGreaterThan(0);
      expect(textos.instrucao.trim().length, lang).toBeGreaterThan(0);
      expect(textos.alteracoesAplicadas.trim().length, lang).toBeGreaterThan(0);
      expect(textos.roteiro).toHaveLength(6);
      for (const item of textos.roteiro) expect(item.trim().length, lang).toBeGreaterThan(0);
      expect(textos.legendaPlanta('Térreo'), lang).toContain('Térreo');
      expect(textos.legendaCorte('Corte A'), lang).toContain('Corte A');
      expect(textos.legenda3d.trim().length, lang).toBeGreaterThan(0);
      cabecalhos.add(textos.cabecalho);
      const tudo = [
        textos.cabecalho,
        textos.roteiroTitulo,
        ...textos.roteiro,
        textos.instrucao,
        textos.alteracoesAplicadas,
        textos.legenda3d,
      ].join(' ');
      expect(tudo, lang).not.toMatch(/\b(norma|nbr|abnt)\b/i);
    }
    expect(cabecalhos.size).toBe(7);
    expect(textosConferenciaVisual('pt').roteiro).toContain('parede flutuando');
    expect(textosConferenciaVisual('en').roteiro).toContain('floating wall');
    expect(textosConferenciaVisual('es').roteiro).toContain('pared flotando');
    expect(textosConferenciaVisual('de').roteiro).toContain('schwebende Wand');
    expect(textosConferenciaVisual('fr').roteiro).toContain('mur flottant');
    expect(textosConferenciaVisual('it').roteiro).toContain('parete fluttuante');
    expect(textosConferenciaVisual('pl').roteiro).toContain('unosząca się ściana');
  });

  it('monta a mensagem no idioma pedido com as imagens', async () => {
    const { opts } = cenario();
    const decisao = await avaliarConferenciaVisual({ ...opts, lang: 'en' });
    expect(decisao.acao).toBe('conferir');
    if (decisao.acao !== 'conferir') return;
    const partes = decisao.extraMessages[1]?.content as ReadonlyArray<{ type: string; text?: string }>;
    expect(partes[0]?.text).toContain('Automatic visual check');
    expect(partes[0]?.text).toContain('floating wall');
    expect(partes[0]?.text).toContain('Plan — Térreo');
  });
});
