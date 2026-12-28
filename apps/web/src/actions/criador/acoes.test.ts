import { normalizeCapture } from '@hestia/action-api';
import { createCapturePort } from '../capture.ts';
import { buildPlanGeometry, LIGHT } from '@hestia/render';
import { corposNoCorte, resolveLevel } from '@hestia/engine';
import { applyCommand, migrateProject, serializeProject, validarFamilia, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { bancada } from './apoioTeste.ts';

type Lido = { partes: { id: string; material: string | null; canto: number[]; tamanho: number[] }[]; erros: string[]; vaos: { id: string; filhos?: { id: string }[] } | null };

async function livre() {
  const b = bancada();
  await b.chamar('criador.criar', { tipo: 'livre', nome: 'Peça', largura: 600, altura: 600, profundidade: 600 });
  const ler = () => b.chamar<Lido>('criador.ler', {});
  const parte = async (id: string) => (await ler()).partes.find((p) => p.id === id)!;
  const por = (id: string, forma: object, resto: object = {}) => b.chamar('criador.corpo', { id, forma, material: 'comp_carvalho', ...resto });
  return { ...b, ler, parte, por };
}

describe('ações do criador de móveis', () => {
  it.each([
    ['caixa', { tipo: 'caixa', tamanho: [100, 80, 40], boleado: 4 }, [100, 80, 40]],
    ['macia', { tipo: 'macia', tamanho: [200, 200, 100], raio: 30 }, null],
    ['cilindro', { tipo: 'cilindro', diametro: 50, altura: 200 }, [50, 50, 200]],
    ['contorno', { tipo: 'contorno', eixo: 'x', pontos: [[0, 0], [100, 0], [50, 80]], comprimento: 300 }, [300, 100, 80]],
    ['torneado', { tipo: 'torneado', pontos: [[20, 0], [40, 100], [20, 200]], suave: true }, null],
    ['barra', { tipo: 'barra', pontos: [[0, 0, 0], [0, 0, 400]], diametro: 30 }, null],
    ['casca', { tipo: 'casca', grade: [[[0, 0, 0], [200, 0, 0]], [[0, 200, 40], [200, 200, 40]]], espessura: 10 }, null],
    ['poligonos', { tipo: 'poligonos', vertices: [[0, 0, 0], [100, 0, 0], [0, 100, 0], [0, 0, 100]], faces: [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]] }, [100, 100, 100]],
  ])('cria um corpo com a forma %s', async (id, forma, tamanho) => {
    const m = await livre();
    await m.por(id, forma, { posicao: [10, 20, 30] });
    const p = await m.parte(id);
    expect(p.canto.map((v, d) => Math.abs(v - [10, 20, 30][d]!) <= 1)).toEqual([true, true, true]);
    if (tamanho) expect(p.tamanho).toEqual(tamanho);
    expect((await m.ler()).erros).toEqual([]);
  });

  it('põe estofado, troca material, repete, encaixa e remove', async () => {
    const m = await livre();
    await m.por('base', { tipo: 'caixa', tamanho: [600, 600, 100] }, { posicao: [0, 0, 0] });
    await m.chamar('criador.estofado', { id: 'assento', tamanho: [500, 500, 100], material: 'comp_tecido_linho', encaixe: { ref: 'base', x: 'centro', y: 'centro', z: 'depois' } });
    expect((await m.parte('assento')).canto[2]).toBe(100);
    await m.chamar('criador.material', { corpo: 'base', material: 'comp_nogueira' });
    expect((await m.parte('base')).material).toBe('comp_nogueira');
    await m.por('pino', { tipo: 'cilindro', diametro: 20, altura: 50 }, { posicao: [50, 50, 100], matriz: { tipo: 'linear', quantidade: 3, passo: [100, 0, 0] } });
    await m.chamar('criador.remover', { ids: ['pino'] });
    expect((await m.ler()).partes.map((p) => p.id).sort()).toEqual(['assento', 'base']);
    await expect(m.chamar('criador.material', { material: 'nao_existe' })).rejects.toThrow(/material inexistente/);
  });

  it('muda medidas, cria parâmetro e usa fórmula na posição', async () => {
    const m = await livre();
    await m.chamar('criador.medidas', { largura: 800, parametro: { id: 'recuo', nome: 'Recuo', padrao: 40 } });
    await m.por('ripa', { tipo: 'caixa', tamanho: [20, 20, 20] }, { posicao: ['L - recuo', 0, 0] });
    expect((await m.parte('ripa')).canto[0]).toBe(760);
  });

  it('divide o vão e preenche a caixaria com as funções do criador', async () => {
    const b = bancada();
    await b.chamar('criador.criar', { tipo: 'guarda_roupa', nome: 'Armário', largura: 1200, altura: 2000, profundidade: 500 });
    const r = await b.chamar<{ vaos: { filhos: { id: string }[] } }>('criador.dividir', { vaoId: 'raiz', eixo: 'x', partes: 2 });
    await b.chamar('criador.preencher', { vaoId: r.vaos.filhos[0]!.id, tipo: 'gavetas', quantidade: 3 });
    await b.chamar('criador.preencher', { vaoId: r.vaos.filhos[1]!.id, tipo: 'cabideiro' });
    await b.chamar('criador.caixa', { rodape: { tipo: 'recuado', altura: 80, recuo: 40 } });
    const ids = (await b.chamar<Lido>('criador.ler', {})).partes.map((p) => p.id);
    expect(ids.some((i) => i.startsWith('cx_gav'))).toBe(true);
    expect(ids.some((i) => i.startsWith('cx_cabideiro'))).toBe(true);
  });

  it('o guia é uma consulta e cita só ações que existem', async () => {
    const b = bancada();
    const { guia } = await b.chamar<{ guia: string }>('criador.guia', {});
    for (const acao of new Set(guia.match(/criador\.\w+/g))) expect(['criar', 'dividir', 'preencher', 'caixa', 'corpo', 'estofado', 'superficie', 'conferir', 'material', 'lote', 'referencia', 'tracar', 'contornos', 'mapear', 'partes', 'ajustarpartes', 'recorte'].map((a) => `criador.${a}`)).toContain(acao);
    expect(guia).toContain('criador.superficie');
  });

  it('salva, abre, continua editável, vai ao projeto e aparece em planta e corte', async () => {
    const m = await livre();
    await m.por('tampo', { tipo: 'caixa', tamanho: [600, 600, 30] }, { posicao: [0, 0, 570] });
    await m.por('pe', { tipo: 'cilindro', diametro: 80, altura: 575 }, { posicao: [260, 260, 0] });
    const aberto: Project = migrateProject(JSON.parse(serializeProject(m.projeto)));
    const familia: Familia = aberto.componentFamilies![m.familia().id]!;
    expect(familia).toEqual(JSON.parse(JSON.stringify(m.familia())));
    expect(validarFamilia(familia).filter((p) => p.nivel === 'erro')).toEqual([]);

    await m.por('tampo', { tipo: 'caixa', tamanho: [600, 600, 40] }, { posicao: [0, 0, 560] });
    expect((await m.parte('tampo')).tamanho).toEqual([600, 600, 40]);

    const levelId = aberto.levels[0]!.id;
    aberto.elements.c1 = { id: 'c1', kind: 'component', familyId: familia.id, typeId: 'padrao', levelId, order: 1, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'c1' };
    applyCommand(aberto, { type: 'upsertFamily', family: familia });
    const planta = buildPlanGeometry({ project: aberto, levelId, resolved: resolveLevel(aberto, levelId, new Map()), below: null, viewport: { cx: 1, cy: 2, zoom: 200, width: 800, height: 600 }, theme: LIGHT, dark: false, selection: [], hover: null, preview: [], inference: null, showGrid: false, hidden: undefined });
    expect(planta.strokes.length).toBeGreaterThan(0);
    // Os corpos entram no corte pelo caminho dos corpos: a linha que atravessa a peça devolve laços cortados.
    const cortes = [1.7, 2.3].map((y) => corposNoCorte(aberto, { a: { x: 0, y }, b: { x: 3, y }, depth: 2 }));
    expect(cortes.some((c) => c.cut.length > 0)).toBe(true);
  });
});

describe('captura do móvel isolado', () => {
  it('exige o móvel e uma vista conhecida', () => {
    expect(() => normalizeCapture({ kind: 'movel' })).toThrow(/familiaId/);
    expect(() => normalizeCapture({ kind: 'movel', familiaId: 'f', vista: 'topo' as never })).toThrow(/vista/);
    expect(normalizeCapture({ kind: 'movel', familiaId: 'f', vista: 'lado' })).toMatchObject({ width: 900, height: 700, vista: 'lado' });
  });

  it('avisa quando o móvel não existe, sem precisar de tela', async () => {
    const porta = createCapturePort({ read: () => bancada().projeto });
    await expect(porta.capture({ kind: 'movel', familiaId: 'nada' })).rejects.toThrow(/móvel inexistente/);
  });
});
