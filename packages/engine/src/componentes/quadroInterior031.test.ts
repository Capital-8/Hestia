import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  barramentosPadraoNovosDoQuadro,
  barramentoPadraoNoLado,
  createEmptyProject,
  familiaDaBiblioteca,
  fiosDasLigacoesDoQuadro,
  gerarAutoMontagem,
  ligarAutomaticamenteQuadro,
  type CircuitoEletrico,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverComponente } from './instancia.ts';

/*
 * Ficha elet-fix-quadro-interior: o interior do quadro precisa ser gerado no lugar certo e não ficar atrás de uma
 * tampa fechada. Cobre a correção do espelho no modo legado `mostrarInterior` e o deslocamento da fiação física
 * (hInst − A / 2 e montagem) somado às rotas no plano do espelho.
 */

type Corpos = NonNullable<ReturnType<typeof resolverComponente>['corpos']>;

function bboxMm(corpos: Corpos): { min: [number, number, number]; max: [number, number, number] } {
  const m = malhaDosCorpos(corpos).solidas;
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < m.positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k]!, m.positions[i + k]! * 1000);
      max[k] = Math.max(max[k]!, m.positions[i + k]! * 1000);
    }
  }
  return { min, max };
}

function familias(): Record<string, Familia> {
  return {
    [ID_QUADRO_ELETRICO]: structuredClone(FAMILIA_QUADRO_ELETRICO),
    fam_tomada_2p_t: structuredClone(familiaDaBiblioteca('fam_tomada_2p_t')!),
  };
}

const TRILHOS_24: NonNullable<Component['trilhosQuadro']> = [
  { id: 't1', z: 280, recuoEsquerdo: 57, recuoDireito: 57, comprimentoModulos: 12, tipo: 'din35', rotulo: '' },
  { id: 't2', z: 130, recuoEsquerdo: 57, recuoDireito: 57, comprimentoModulos: 12, tipo: 'din35', rotulo: '' },
];

const CIRCUITOS: ReadonlyArray<readonly [string, string, CircuitoEletrico['tipo'], number, number]> = [
  ['cx1', 'Iluminação sala', 'iluminacao', 127, 600],
  ['cx2', 'Iluminação quartos', 'iluminacao', 127, 500],
  ['cx3', 'Iluminação externa', 'iluminacao', 127, 400],
  ['cx4', 'Tomadas sala', 'tomadas_uso_geral', 127, 1500],
  ['cx5', 'Tomadas quartos', 'tomadas_uso_geral', 127, 1500],
  ['cx6', 'Tomadas cozinha', 'tomadas_uso_geral', 127, 2000],
  ['cx7', 'Chuveiro banho', 'tomadas_uso_especifico', 220, 5500],
  ['cx8', 'Ar condicionado', 'tomadas_uso_especifico', 220, 2200],
  ['cx9', 'Alarme', 'alarme', 127, 100],
  ['cx10', 'Bomba trifásica', 'tomadas_uso_especifico', 380, 4000],
];

function projetoComAutoMontagem(): { p: Project; qd: Component; auto: ReturnType<typeof gerarAutoMontagem> } {
  const p = createEmptyProject('quadro-interior-031');
  p.componentFamilies = familias();
  const qdBase: Component = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 4.2, y: 5.908, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    values: { modulosDIN: 24, L: 330, A: 360, P: 95, posicoes: 24, mostrarInterior: true, espelhoInterno: false },
    trilhosQuadro: TRILHOS_24,
    hospedeiro: { tipo: 'parede', id: 'w1', lado: 'esquerda', aoLongo: 3.8, profundidadeMm: 0 },
  };
  p.elements.qd = qdBase;
  const circuitos: Record<string, CircuitoEletrico> = {};
  for (let i = 0; i < CIRCUITOS.length; i++) {
    const [id, nome, tipo, tensao, va] = CIRCUITOS[i]!;
    const dummyId = `carga${i + 1}`;
    p.elements[dummyId] = {
      id: dummyId, kind: 'component', familyId: 'fam_tomada_2p_t', typeId: 'dn20', levelId: 'lv_0', order: 10 + i,
      x: 30 + i, y: -30, z: 2.2, rotation: 0, mirrored: false, mark: dummyId,
    };
    circuitos[id] = { id, nome, tipo, quadroId: 'qd', tensao, pontos: [{ componenteId: dummyId, potenciaVA: va }], cor: '#1c7ed6' };
  }
  p.circuitosEletricos = circuitos;
  const auto = gerarAutoMontagem(p, 'qd');
  const qd: Component = { ...qdBase, modulos: auto.modulos };
  p.elements.qd = qd;
  return { p, qd, auto };
}

describe('quadro: interior 24 DIN com auto-montagem de 10 circuitos', () => {
  it('gera trilhos, disjuntores alinhados por trilho com largura de 18 mm por polo, DR/DPS, barramentos e fiação no lugar certo', () => {
    const { p, qd, auto } = projetoComAutoMontagem();
    expect(auto.modulos).toHaveLength(13);
    const barras: Component['barramentosQuadro'] = [
      ...barramentosPadraoNovosDoQuadro({ L: 330, A: 360 }),
      barramentoPadraoNoLado({ L: 330, A: 360 }, 'faseR', 'b3', 'topo', 4),
      barramentoPadraoNoLado({ L: 330, A: 360 }, 'faseS', 'b4', 'topo', 4),
      barramentoPadraoNoLado({ L: 330, A: 360 }, 'faseT', 'b5', 'topo', 4),
    ];
    const comBarras: Component = { ...qd, barramentosQuadro: barras };
    p.elements.qd = comBarras;
    const lig = ligarAutomaticamenteQuadro(p, comBarras);
    const comLig: Component = { ...comBarras, barramentosQuadro: lig.barramentos, ligacoesQuadro: lig.ligacoes };
    const fios = fiosDasLigacoesDoQuadro(p, comLig);
    expect(fios.length).toBeGreaterThan(0);
    const comFios: Component = { ...comLig, fiosQuadro: fios };
    p.elements.qd = comFios;

    const r = resolverComponente(p, comFios);
    expect(r.erros, JSON.stringify(r.erros)).toEqual([]);
    const corpos = r.corpos ?? [];

    // Vão declarativo na parede (o 3D recorta a parede por ele) e fundo/painel de montagem.
    const vao = corpos.find((c) => c.id === 'vazioInterno')!;
    expect(vao.vazioHospedeiro).toBe(true);
    expect(vao.vazio).toBe(true);
    expect(corpos.some((c) => c.id === 'caixaParede')).toBe(true);
    expect(corpos.some((c) => c.id === 'fundoCaixa')).toBe(true);

    // Modo legado mostrarInterior: o espelho abre (não é uma tampa fechada na frente dos módulos).
    const espelho = corpos.find((c) => c.id === 'espelhoRecortes')!;
    expect(espelho).toBeDefined();
    expect(bboxMm([espelho]).min[1]).toBeLessThan(-200);
    const porta = corpos.find((c) => c.id === 'portaAberta')!;
    expect(bboxMm([porta]).min[1]).toBeLessThan(-300);

    // Dois trilhos configuráveis na altura dos trilhos (baseZ = 1500 − 360 / 2 = 1320 mm): 1600 e 1450 mm.
    for (const id of ['qint_trilho_t1', 'qint_trilho_t1_rasgo', 'qint_trilho_t2', 'qint_trilho_t2_rasgo']) {
      expect(corpos.some((c) => c.id === id), id).toBe(true);
    }
    const trilho1 = bboxMm(corpos.filter((c) => c.id === 'qint_trilho_t1'));
    const trilho2 = bboxMm(corpos.filter((c) => c.id === 'qint_trilho_t2'));
    expect((trilho1.min[2] + trilho1.max[2]) / 2).toBeCloseTo(1600, 1);
    expect((trilho2.min[2] + trilho2.max[2]) / 2).toBeCloseTo(1450, 1);
    expect(trilho1.max[0] - trilho1.min[0]).toBeCloseTo(12 * 18, 1);
    expect(trilho2.max[0] - trilho2.min[0]).toBeCloseTo(12 * 18, 1);

    const modulos = corpos.filter((c) => c.id.startsWith('modulo_'));
    expect(modulos).toHaveLength(13);
    const noTrilho = (z: number): Corpos => modulos.filter((c) => Math.abs((bboxMm([c]).min[2] + bboxMm([c]).max[2]) / 2 - z) < 1);
    expect(noTrilho(1600)).toHaveLength(5);
    expect(noTrilho(1450)).toHaveLength(8);

    // Larguras em módulos e presença de DR 4P/2P, DPS 2P e disjuntores 1P/2P/3P.
    const esperado: ReadonlyArray<readonly [string, number, number]> = [
      ['m1', 54, 1600], // geral 3P
      ['m2', 36, 1600], // DPS 2P
      ['m13', 72, 1600], // DR 4P
      ['m14', 36, 1600], // DR 2P
      ['m3', 18, 1600], // 1P
      ['m4', 36, 1450], // 2P
      ['m5', 54, 1450], // 3P
      ['m6', 36, 1450], // 2P
      ['m7', 18, 1450], ['m8', 18, 1450], ['m9', 18, 1450], ['m10', 18, 1450], ['m11', 18, 1450],
    ];
    for (const [id, largura, z] of esperado) {
      const b = bboxMm(corpos.filter((c) => c.id === `modulo_${id}`));
      expect(b.max[0] - b.min[0], `${id} largura`).toBeCloseTo(largura, 1);
      expect((b.min[2] + b.max[2]) / 2, `${id} z`).toBeCloseTo(z, 1);
      expect(corpos.some((c) => c.id === `din_${id}_borneSup1_parafuso`), `${id} bornes`).toBe(true);
    }

    // Barramentos N, PE e fases R/S/T, com bornes (terminais de latão) na quantidade configurada.
    const materiais: Record<string, string> = {
      b1: 'comp_barramento_neutro_azul_claro',
      b2: 'comp_barramento_terra_verde',
      b3: 'comp_terminal_fase_vermelho',
      b4: 'comp_terminal_fase_branco',
      b5: 'comp_terminal_fase_marrom',
    };
    const terminaisEsperados: Record<string, number> = { b1: 10, b2: 10, b3: 4, b4: 4, b5: 4 };
    for (const [id, material] of Object.entries(materiais)) {
      expect(corpos.find((c) => c.id === `qint_barra_${id}`)?.material, id).toBe(material);
      const bornes = corpos.filter((c) => c.id.startsWith(`qint_barra_${id}_terminal_`));
      expect(bornes, `${id} bornes`).toHaveLength(terminaisEsperados[id]!);
      expect(bornes.every((c) => c.material === 'comp_latao')).toBe(true);
    }

    // Fiação física: as rotas planas (0..A) recebem o deslocamento da instância (baseZ 1320..1680 mm), não ficam no piso.
    const fios3d = corpos.filter((c) => c.id.startsWith('qint_fios_') || c.id.startsWith('qint_ponteiras_'));
    expect(fios3d.length).toBeGreaterThan(0);
    const bf = bboxMm(fios3d);
    expect(bf.min[2]).toBeGreaterThan(1300);
    expect(bf.max[2]).toBeLessThan(1700);
    expect(bf.min[1]).toBeGreaterThan(0);
    expect(bf.max[1]).toBeLessThan(96);

    // Fluxo dos 10 circuitos: cabos coloridos dos bornes até as entradas de topo (cota até hInst + A / 2 = 1680 mm).
    const fluxo = corpos.filter((c) => c.id.startsWith('qfluxo_int_'));
    expect(fluxo).toHaveLength(30);
    const bfluxo = bboxMm(fluxo);
    expect(bfluxo.max[2]).toBeGreaterThan(1670);
    expect(bfluxo.min[2]).toBeGreaterThan(1300);
    expect(corpos.some((c) => c.id === 'qfluxo_int_cx1_fase')).toBe(true);
    expect(corpos.some((c) => c.id === 'qfluxo_int_cx1_neutro')).toBe(true);
    expect(corpos.some((c) => c.id === 'qfluxo_int_cx1_terra')).toBe(true);
  });

  it('na montagem sobrepor a fiação física acompanha o recuo em Y da caixa', () => {
    const p = createEmptyProject('quadro-interior-sobrepor');
    p.componentFamilies = familias();
    const qd: Component = {
      id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
      x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
      values: { modulosDIN: 12, L: 275, A: 210, P: 100, posicoes: 12, mostrarInterior: true, montagem: 'sobrepor' },
      modulos: [{ id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, fase: 'R', trilho: 1, slot: 0 }],
      trilhosQuadro: [{ id: 't1', z: 120, recuoEsquerdo: 29.5, recuoDireito: 29.5, comprimentoModulos: 12, tipo: 'din35', rotulo: '' }],
      barramentosQuadro: barramentosPadraoNovosDoQuadro({ L: 275, A: 210 }),
      fiosQuadro: [{ id: 'f1', de: 'borne_saida_m1', para: 'bus_b1_t1', funcao: 'faseR', secaoMm2: 1.5 }],
    };
    p.elements.qd = qd;
    const res = resolverComponente(p, qd);
    expect(res.erros, JSON.stringify(res.erros)).toEqual([]);
    const corpos = res.corpos ?? [];
    const fios3d = corpos.filter((c) => c.id.startsWith('qint_fios_') || c.id.startsWith('qint_ponteiras_'));
    expect(fios3d.length).toBeGreaterThan(0);
    const bf = bboxMm(fios3d);
    // baseY = −P = −100 mm; a rota fica na faixa y ~−100..0, nunca em +85 mm (sem o recuo).
    expect(bf.max[1]).toBeLessThan(5);
    expect(bf.min[1]).toBeGreaterThan(-110);
    // A rota acompanha a altura de instalação (baseZ = 1500 − 210 / 2 = 1395 mm), não cai no piso.
    expect(bf.max[2]).toBeGreaterThan(1300);
    expect(bf.min[2]).toBeGreaterThan(1300);
  });
});
