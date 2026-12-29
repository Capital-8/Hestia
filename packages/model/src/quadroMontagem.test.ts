import { describe, expect, it } from 'vitest';
import {
  CATALOGO_MODULOS_QUADRO,
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  ProjectStore,
  TIPOS_MODULO_QUADRO,
  TIPOS_MODULO_QUADRO_TODOS,
  createEmptyProject,
  dimensoesMontagemDoQuadro,
  gerarAutoMontagem,
  materiaisDoQuadro,
  materiaisDosQuadrosDoProjeto,
  migrateProject,
  novoModuloDoCatalogo,
  podeColocarModulo,
  polosPelaTensao,
  problemasDosModulosQuadro,
  rotuloDoModulo,
  validarMontagemQuadro,
  vistaFrontalDoQuadro,
  type CircuitoEletrico,
  type Component,
  type ModuloQuadro,
  type Project,
} from './index.ts';

/*
 * Montagem profissional do quadro (ficha elet-quadro-montagem): catálogo, encaixe/colisão/estouro, comandos com
 * desfazer, auto-montagem, validações, materiais, vista 2D e migração. Valores literais conferidos à mão.
 * Reconciliação 0.3.1: proporção da ficha elet-quadro-visual (12 DIN deitado 275×210; 54 DIN em 5 trilhos de 11),
 * confirmada no relatório visual (12 DIN 27,5×21 cm; 24 DIN em 2 filas), atualizando L/A do 12 e os trilhos usados
 * pela auto-montagem de 54 DIN (antes 260×280 e 1 trilho).
 */

const QUADRO = ID_QUADRO_ELETRICO;

function projetoCom(modulos: ModuloQuadro[] = [], values: Component['values'] = {}, circuitos: Record<string, CircuitoEletrico> = {}): Project {
  const p = createEmptyProject('quadro-montagem');
  const familia = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', modulos, values,
  };
  p.elements.qd = c;
  p.circuitosEletricos = circuitos;
  return p;
}

const circ = (id: string, nome: string, tensao: number, va: number, extra: Partial<CircuitoEletrico> = {}): CircuitoEletrico => ({
  id, nome, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao, cor: '#d9480f', pontos: [{ componenteId: 'p', potenciaVA: va }], ...extra,
});

describe('quadro: catálogo e módulos da montagem', () => {
  it('a lista antiga de tipos fica intacta e o catálogo cobre disjuntores, DR, DPS 1–4P, geral, seccionador, contator, relé, tomada DIN e cego', () => {
    expect(TIPOS_MODULO_QUADRO).toEqual(['1P', '2P', '3P', 'DR2P', 'DR4P', 'DPS', 'GERAL']);
    const ids = CATALOGO_MODULOS_QUADRO.map((x) => x.id);
    for (const id of ['disjuntor-1p', 'disjuntor-2p', 'disjuntor-3p', 'dr-2p', 'dr-4p', 'dps-1p', 'dps-2p', 'dps-3p', 'dps-4p', 'geral', 'seccionador', 'contator', 'rele-impulso', 'tomada-din', 'cego']) {
      expect(ids, id).toContain(id);
    }
    expect(TIPOS_MODULO_QUADRO_TODOS).toEqual(expect.arrayContaining(['SECCIONADOR', 'CONTATOR', 'RELE_IMPULSO', 'TOMADA_DIN', 'CEGO']));
    expect(problemasDosModulosQuadro([{ id: 'a', tipo: 'CEGO', polos: 2, corrente: 16, curva: 'B', ligado: false, fase: 'S' }])).toEqual([]);
    expect(problemasDosModulosQuadro([{ id: 'a', tipo: '1P', polos: 1, corrente: 16, curva: 'Z' }])[0]!.codigo).toBe('quadro-modulo-curva');
    expect(problemasDosModulosQuadro([{ id: 'a', tipo: '1P', polos: 1, corrente: 16, fase: 'X' }])[0]!.codigo).toBe('quadro-modulo-fase');
  });

  it('cria módulo do catálogo com polos padrão e medidas de 18 mm por polo', () => {
    const m = novoModuloDoCatalogo('dr-4p', 'm1');
    expect(m).toMatchObject({ id: 'm1', tipo: 'DR4P', polos: 4, corrente: 40, curva: 'C', ligado: true });
    const dps = novoModuloDoCatalogo('dps-3p', 'm2');
    expect(dps).toMatchObject({ tipo: 'DPS', polos: 3, corrente: 20 });
    const p = projetoCom([], { modulosDIN: 12 });
    expect(dimensoesMontagemDoQuadro(p, p.elements.qd as Component)).toMatchObject({ L: 346, A: 286, P: 108, trilhos: 1, posicoesPorTrilho: 12, posicoes: 12 });
  });

  it('encaixa por slot e bloqueia colisão, estouro do trilho e trilho inexistente', () => {
    const p = projetoCom([{ id: 'a', tipo: '2P', polos: 2, corrente: 20, trilho: 1, slot: 0 }], { modulosDIN: 12 });
    const d = dimensoesMontagemDoQuadro(p, p.elements.qd as Component);
    expect(podeColocarModulo((p.elements.qd as Component).modulos!, { tipo: '1P', polos: 1, trilho: 1, slot: 2 }, d)).toEqual({ ok: true });
    expect(podeColocarModulo((p.elements.qd as Component).modulos!, { tipo: '2P', polos: 2, trilho: 1, slot: 1 }, d)).toMatchObject({ ok: false, codigo: 'quadro-colisao-modulo' });
    expect(podeColocarModulo((p.elements.qd as Component).modulos!, { tipo: '1P', polos: 1, trilho: 1, slot: 12 }, d)).toMatchObject({ ok: false, codigo: 'quadro-trilho-excede' });
    expect(podeColocarModulo((p.elements.qd as Component).modulos!, { tipo: '1P', polos: 1, trilho: 2, slot: 0 }, d)).toMatchObject({ ok: false, codigo: 'quadro-trilho-inexistente' });
  });
});

describe('quadro: comandos de montagem com desfazer/refazer', () => {
  it('inserir por posição, trocar tipo/corrente/curva/alavanca, mover, duplicar e apagar entram no histórico', () => {
    const store = new ProjectStore(projetoCom([], { modulosDIN: 12 }));
    store.exec({ type: 'addModuloQuadro', quadroId: 'qd', modulo: { id: 'm1', tipo: '1P', polos: 1, corrente: 16, trilho: 1, slot: 0 } });
    store.exec({ type: 'addModuloQuadro', quadroId: 'qd', modulo: { id: 'm2', tipo: '2P', polos: 2, corrente: 20, trilho: 1, slot: 5 } });
    store.exec({ type: 'updateModuloQuadro', quadroId: 'qd', moduloId: 'm1', patch: { tipo: '3P', polos: 3, corrente: 32, curva: 'B', ligado: false, fase: 'T', rotulo: 'Cozinha' } });
    expect((store.project.elements.qd as Component).modulos![0]).toMatchObject({ tipo: '3P', polos: 3, corrente: 32, curva: 'B', ligado: false, fase: 'T', rotulo: 'Cozinha' });
    store.undo();
    expect((store.project.elements.qd as Component).modulos![0]).toMatchObject({ tipo: '1P', polos: 1, corrente: 16 });

    store.exec({ type: 'moveModuloQuadro', quadroId: 'qd', moduloId: 'm1', trilho: 1, slot: 3 });
    expect((store.project.elements.qd as Component).modulos!.find((m) => m.id === 'm1')).toMatchObject({ trilho: 1, slot: 3 });
    store.undo();
    expect((store.project.elements.qd as Component).modulos!.find((m) => m.id === 'm1')).toMatchObject({ trilho: 1, slot: 0 });

    // Colisão e estouro são recusados e o projeto fica como estava.
    expect(() => store.exec({ type: 'moveModuloQuadro', quadroId: 'qd', moduloId: 'm1', trilho: 1, slot: 5 })).toThrow(/Colisão/);
    expect(() => store.exec({ type: 'addModuloQuadro', quadroId: 'qd', modulo: { id: 'm3', tipo: '1P', polos: 1, corrente: 16, trilho: 1, slot: 12 } })).toThrow(/estoura/);

    store.exec({ type: 'setModulosQuadro', quadroId: 'qd', modulos: [{ id: 'm1', tipo: '1P', polos: 1, corrente: 16 }, { id: 'm2', tipo: 'CEGO', polos: 2, corrente: 16 }] });
    expect((store.project.elements.qd as Component).modulos!.map((m) => m.id)).toEqual(['m1', 'm2']);
    store.undo();
    expect((store.project.elements.qd as Component).modulos!.map((m) => m.id)).toEqual(['m1', 'm2']);
    store.redo();
    expect((store.project.elements.qd as Component).modulos!.map((m) => m.tipo)).toEqual(['1P', 'CEGO']);
  });
});

describe('quadro: auto-montagem pelos circuitos', () => {
  it('gera geral à esquerda, DPS, um disjuntor por circuito, DR para tomadas/molhados, reserva de 20% e fases equilibradas', () => {
    const circuitos: Record<string, CircuitoEletrico> = {
      c1: circ('c1', 'C1 Iluminação', 127, 1000, { tipo: 'iluminacao' }),
      c2: circ('c2', 'C2 Tomadas gerais', 127, 1000, { tipo: 'tomadas_uso_geral' }),
      c3: circ('c3', 'C3 Chuveiro banho', 220, 4400, { tipo: 'tomadas_uso_especifico' }),
      c4: circ('c4', 'C4 Força', 380, 11400, { tipo: 'tomadas_uso_especifico' }),
    };
    const p = projetoCom([], { modulosDIN: 54 }, circuitos);
    const r = gerarAutoMontagem(p, 'qd');
    expect(r.resumo.circuitos).toBe(4);
    expect(r.resumo.geral).toBe(1);
    expect(r.resumo.dps).toBe(1);
    expect(r.resumo.disjuntores).toBe(4);
    expect(r.resumo.drs).toBeGreaterThanOrEqual(1);
    expect(r.modulos[0]).toMatchObject({ tipo: 'GERAL', trilho: 1, slot: 0 });
    expect(r.modulos[1]).toMatchObject({ tipo: 'DPS', trilho: 1, slot: 3 });
    const disj = r.modulos.filter((m) => ['1P', '2P', '3P'].includes(m.tipo) && m.circuitoId !== undefined);
    expect(disj).toHaveLength(4);
    expect(disj.find((m) => m.circuitoId === 'c1')).toMatchObject({ tipo: '1P', polos: 1, corrente: 10, curva: 'B', rotulo: 'C1 Iluminação' });
    expect(disj.find((m) => m.circuitoId === 'c2')).toMatchObject({ tipo: '1P', polos: 1, corrente: 10, curva: 'C' });
    expect(disj.find((m) => m.circuitoId === 'c3')).toMatchObject({ tipo: '2P', polos: 2, corrente: 20, curva: 'C' });
    expect(disj.find((m) => m.circuitoId === 'c4')).toMatchObject({ tipo: '3P', polos: 3, corrente: 32 });
    expect(polosPelaTensao(127)).toBe(1);
    expect(polosPelaTensao(220)).toBe(2);
    expect(polosPelaTensao(380)).toBe(3);
    const dr = r.modulos.find((m) => m.tipo === 'DR2P' || m.tipo === 'DR4P');
    expect(dr).toBeDefined();
    expect(dr!.circuitosIds).toEqual(expect.arrayContaining(['c2', 'c3']));
    const reservas = r.modulos.filter((m) => m.tipo === 'CEGO');
    const equip = r.modulos.filter((m) => m.tipo !== 'CEGO').reduce((s, m) => s + m.polos, 0);
    expect(reservas.reduce((s, m) => s + m.polos, 0)).toBe(Math.min(Math.ceil(equip * 0.2), 54 - equip));
    expect(r.resumo.polosUsados).toBe(equip);
    expect(r.resumo.polosReserva).toBe(reservas.reduce((s, m) => s + m.polos, 0));
    expect(new Set(r.modulos.map((m) => m.trilho))).toEqual(new Set([1, 2]));
    // Trilhos em ordem: nenhum slot repete e a soma cabe.
    const usado = new Set<string>();
    for (const m of r.modulos) {
      expect(m.trilho).toBeGreaterThanOrEqual(1);
      for (let k = 0; k < m.polos; k++) {
        const chave = `${m.trilho}:${m.slot! + k}`;
        expect(usado.has(chave)).toBe(false);
        usado.add(chave);
      }
    }
    // Equilíbrio: as fases dos disjuntores não ficam todas na mesma.
    expect(new Set(disj.map((m) => m.fase)).size).toBeGreaterThanOrEqual(2);
  });
});

describe('quadro: validações da montagem', () => {
  it('acusa soma de polos acima do trilho, colisão, pente curto, módulo sem circuito, circuito sem módulo e fase desbalanceada', () => {
    const circuitos = { c1: circ('c1', 'C1', 127, 1000), c2: circ('c2', 'C2', 127, 5000) };
    const p = projetoCom([
      { id: 'a', tipo: '2P', polos: 2, corrente: 20, trilho: 1, slot: 0, fase: 'R', circuitoId: 'c1' },
      { id: 'b', tipo: '2P', polos: 2, corrente: 20, trilho: 1, slot: 1, fase: 'R' },
    ], { modulosDIN: 12, penteModulos: 2, limiteDesbalanceamentoPct: 20 }, circuitos);
    const probs = validarMontagemQuadro(p, p.elements.qd as Component);
    expect(probs.map((x) => x.codigo)).toEqual(expect.arrayContaining([
      'quadro-colisao-modulo', 'quadro-pente-curto', 'quadro-modulo-sem-circuito', 'quadro-circuito-sem-modulo', 'quadro-fase-desbalanceada',
    ]));
    expect(probs.find((x) => x.codigo === 'quadro-fase-desbalanceada')!.mensagem).toContain('20%');

    const estouro = projetoCom([{ id: 'a', tipo: '3P', polos: 3, corrente: 32, trilho: 1, slot: 10 }], { modulosDIN: 12 });
    expect(validarMontagemQuadro(estouro, estouro.elements.qd as Component).some((x) => x.codigo === 'quadro-trilho-excede')).toBe(true);
  });
});

describe('quadro: materiais, etiqueta e vista frontal', () => {
  it('agrupa módulos por tipo/corrente e expõe no projeto', () => {
    const modulos: ModuloQuadro[] = [
      { id: 'a', tipo: '1P', polos: 1, corrente: 16, circuitoId: 'c1' },
      { id: 'b', tipo: '1P', polos: 1, corrente: 16 },
      { id: 'c', tipo: '1P', polos: 1, corrente: 20 },
      { id: 'd', tipo: 'DR2P', polos: 2, corrente: 40 },
      { id: 'e', tipo: 'CEGO', polos: 1, corrente: 16 },
    ];
    expect(materiaisDoQuadro(modulos)).toEqual([
      { tipo: 'DR2P', corrente: 40, quantidade: 1 },
      { tipo: '1P', corrente: 16, quantidade: 2 },
      { tipo: '1P', corrente: 20, quantidade: 1 },
      { tipo: 'CEGO', corrente: 16, quantidade: 1 },
    ]);
    const p = projetoCom(modulos, {}, { c1: circ('c1', 'C1 Luz', 127, 100) });
    const lista = materiaisDosQuadrosDoProjeto(p);
    expect(lista).toHaveLength(1);
    expect(lista[0]).toMatchObject({ quadroId: 'qd', quadroNome: 'QD 1', totalModulos: 5 });
    expect(rotuloDoModulo(p, modulos[0]!)).toBe('C1 Luz');
    const vista = vistaFrontalDoQuadro(p, p.elements.qd as Component);
    expect(vista.modulos[0]).toMatchObject({ moduloId: 'a', etiqueta: 'C1 Luz' });
    expect(vista.trilhosGeo).toHaveLength(1);
    expect(vista.barramentoNeutro.x).toBe(32);
    expect(vista.barramentoTerra.largura).toBe(vista.barramentoNeutro.largura);
  });

  it('migra projeto antigo sem curva/alavanca preservando os módulos e a versão de esquema', () => {
    const p = projetoCom([{ id: 'm1', tipo: '1P', polos: 1, corrente: 16 }]);
    const raw = JSON.parse(JSON.stringify(p));
    const lido = migrateProject(raw);
    expect(lido.schemaVersion).toBe(37);
    expect((lido.elements.qd as Component).modulos![0]).toMatchObject({ id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true });
    const volta = migrateProject(JSON.parse(JSON.stringify(lido)));
    expect((volta.elements.qd as Component).modulos![0]).toMatchObject({ curva: 'C', ligado: true });
  });
});
