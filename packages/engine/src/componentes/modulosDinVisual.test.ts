import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  corposDosModulosDoQuadro,
  createEmptyProject,
  definicaoMaterialUnico,
  familiaDaBiblioteca,
  type Component,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverComponente } from './instancia.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Visual dos módulos DIN e do interior do quadro (ficha elet-modulos-visual): largura de 18 mm por polo, altura e
 * profundidade típicas, alavanca, bornes em cima e embaixo e a cor de cada peça pelo id do material no catálogo único.
 * Reconciliação 0.3.1: ids normalizados para não colidir com os trilhos/barramentos da montagem
 * (barramentoPente → barramentoPente1; trilho1Rasgos → rasgosTrilho1).
 */

function projetoCom(modulos: ModuloQuadro[], values: Component['values']): { p: Project; c: Component } {
  const p = createEmptyProject('pts');
  const fam = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO)!);
  p.componentFamilies = { [fam.id]: fam };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', modulos, values,
  };
  p.elements.qd = c;
  return { p, c };
}

function resolver(modulos: ModuloQuadro[], values: Component['values']) {
  const { p, c } = projetoCom(modulos, values);
  return resolverComponente(p, c);
}

type Corpos = NonNullable<ReturnType<typeof resolverFamilia>['corpos']>;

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

const corDoMaterial = (id: string | null | undefined): string | undefined => definicaoMaterialUnico(id)?.cor;

function corposDoModulo(corpos: Corpos, id: string): Corpos {
  return corpos.filter((q) => q.id === `modulo_${id}` || q.id.startsWith(`din_${id}_`));
}

const CORES = {
  disjuntorCorpo: '#d9dcd7',
  drCorpo: '#c7cccb',
  dpsCorpo: '#ced2cf',
  reservaCorpo: '#d2d5d2',
  geralCorpo: '#33363a',
  alavancaVermelha: '#cf231d',
  alavancaVermelhoEscuro: '#8f2024',
  alavancaPreta: '#24272b',
  alavancaCinza: '#9aa0a5',
  botaoTesteVermelho: '#c7211c',
  etiqueta: '#f7f7f2',
  janelaBorne: '#3b3f42',
  fendaBorne: '#191b1d',
  latao: '#c8a24b',
  garra: '#8f9598',
  indicadorOk: '#2e9b4e',
  indicadorFalha: '#c62a24',
  impressao: '#4a4e51',
  trilho: '#aab0b4',
  trilhoRasgo: '#4e5357',
  pente: '#c87a3a',
  barraNeutro: '#7fb6d9',
  barraTerra: '#3f9a54',
  barraTerraFaixa: '#e0c62e',
  faseVermelho: '#c8312b',
  faseBranco: '#f1f1ec',
  fasePreto: '#232629',
  faseMarrom: '#7b4a2c',
  faseAzul: '#2b5fa8',
  contatorCorpo: '#c7cbc9',
  bobinaPreta: '#23262a',
  botaoAzul: '#2563b8',
  tomadaCorpo: '#eef0ec',
  tomadaContato: '#303336',
} as const;

const MODULOS: ModuloQuadro[] = [
  { id: 'm1', tipo: '1P', polos: 1, corrente: 16 },
  { id: 'm2', tipo: '2P', polos: 2, corrente: 20 },
  { id: 'm3', tipo: '3P', polos: 3, corrente: 25 },
  { id: 'dr2', tipo: 'DR2P', polos: 2, corrente: 40 },
  { id: 'dr4', tipo: 'DR4P', polos: 4, corrente: 40 },
  { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20 },
  { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63 },
];

// alavancaCor fixa em vermelho: o padrão da família agora é preto (mercado); estes testes são de geometria/cor explícita.
const VALORES_BASE: Component['values'] = { mostrarInterior: true, modulosDIN: 18, montagem: 'embutir', L: 380, A: 320, P: 95, alavancaCor: 'vermelho' };

describe('módulos DIN: dimensões, alavanca, bornes e cores', () => {
  it('cada corpo principal mede 18 mm por polo, 83/90/100 mm de altura e 70 mm de profundidade, e o módulo inteiro fica dentro de ±5%', () => {
    const r = resolver(MODULOS, VALORES_BASE);
    expect(r.erros).toEqual([]);
    const refs: Record<string, [number, number, number]> = {
      m1: [18, 83, 70], m2: [36, 83, 70], m3: [54, 83, 70],
      dr2: [36, 90, 70], dr4: [72, 90, 70], dps: [36, 90, 70], g: [54, 100, 70],
    };
    for (const m of MODULOS) {
      const [W, H, D] = refs[m.id]!;
      const principal = (r.corpos ?? []).filter((q) => q.id === `modulo_${m.id}`);
      expect(principal, `um corpo principal ${m.id}`).toHaveLength(1);
      const b = bboxMm(principal);
      expect(b.max[0] - b.min[0], `${m.id} largura`).toBeCloseTo(W, 2);
      expect(b.max[2] - b.min[2], `${m.id} altura`).toBeCloseTo(H, 2);
      expect(b.max[1] - b.min[1], `${m.id} profundidade`).toBeCloseTo(D, 2);
      const todos = bboxMm(corposDoModulo(r.corpos ?? [], m.id));
      expect(Math.abs((todos.max[0] - todos.min[0]) - W) / W, `${m.id} largura total`).toBeLessThanOrEqual(0.05);
      expect(Math.abs((todos.max[2] - todos.min[2]) - H) / H, `${m.id} altura total`).toBeLessThanOrEqual(0.05);
      expect(Math.abs((todos.max[1] - todos.min[1]) - D) / D, `${m.id} profundidade total`).toBeLessThanOrEqual(0.05);
    }
  });

  it('disjuntores têm uma alavanca por polo, barra de acoplamento em 2P/3P e bornes de latão em cima e embaixo', () => {
    const r = resolver(MODULOS, VALORES_BASE);
    const corpos = r.corpos ?? [];
    for (const [id, polos] of [['m1', 1], ['m2', 2], ['m3', 3]] as const) {
      const modulo = corposDoModulo(corpos, id);
      const centroZ = (bboxMm(modulo).min[2] + bboxMm(modulo).max[2]) / 2;
      const alavancas = corpos.filter((q) => q.id.startsWith(`din_${id}_alavanca`));
      expect(alavancas, `${id} alavancas`).toHaveLength(polos);
      for (const a of alavancas) expect(corDoMaterial(a.material)).toBe(CORES.alavancaVermelha);
      const barras = corpos.filter((q) => q.id === `din_${id}_barraAcoplamento`);
      expect(barras.length, `${id} barra`).toBe(polos > 1 ? 1 : 0);
      for (const a of alavancas) expect(corDoMaterial(a.material)).toBe(CORES.alavancaVermelha);
      expect(corpos.some((q) => q.id === `din_${id}_marcaAlavanca${1}` && q.nome.includes('Marca O OFF')), `${id} O OFF`).toBe(true);
      const etiqueta = corpos.find((q) => q.id === `din_${id}_etiqueta`)!;
      expect(etiqueta.nome).toContain(`${polos}P`);
      expect(etiqueta.nome).toContain('curva C');
      expect(etiqueta.nome).toContain('A');
      expect(corDoMaterial(etiqueta.material)).toBe(CORES.etiqueta);
      for (const lado of ['Sup', 'Inf'] as const) {
        const bornes = corpos.filter((q) => q.id.startsWith(`din_${id}_borne${lado}`));
        expect(bornes.length, `${id} bornes ${lado}`).toBe(polos * 3);
        for (const b of bornes) {
          const bb = bboxMm([b]);
          const z = (bb.min[2] + bb.max[2]) / 2;
          if (lado === 'Sup') expect(z).toBeGreaterThan(centroZ);
          else expect(z).toBeLessThan(centroZ);
        }
        for (const s of bornes.filter((q) => q.id.endsWith('_parafuso'))) expect(corDoMaterial(s.material)).toBe(CORES.latao);
        for (const j of bornes.filter((q) => q.id.endsWith('_janela'))) expect(corDoMaterial(j.material)).toBe(CORES.janelaBorne);
        for (const f of bornes.filter((q) => q.id.endsWith('_fenda'))) expect(corDoMaterial(f.material)).toBe(CORES.fendaBorne);
      }
      expect(corDoMaterial(corpos.find((q) => q.id === `din_${id}_garraTrilho`)?.material)).toBe(CORES.garra);
    }
  });

  it('a cor e a posição da alavanca seguem os parâmetros (vermelho padrão, preto/cinza e ligada/desligada)', () => {
    const modulos: ModuloQuadro[] = [{ id: 'm1', tipo: '1P', polos: 1, corrente: 16 }];
    const aDes = (resolver(modulos, { ...VALORES_BASE, alavancaPosicao: 'desligada' }).corpos ?? []).find((q) => q.id === 'din_m1_alavanca1')!;
    const aLig = (resolver(modulos, { ...VALORES_BASE, alavancaPosicao: 'ligada' }).corpos ?? []).find((q) => q.id === 'din_m1_alavanca1')!;
    expect(aLig.origem[2]).toBeGreaterThan(aDes.origem[2] + 0.005);
    expect(corDoMaterial(aDes.material)).toBe(CORES.alavancaVermelha);
    const preta = (resolver(modulos, { ...VALORES_BASE, alavancaCor: 'preto' }).corpos ?? []).find((q) => q.id === 'din_m1_alavanca1')!;
    const cinza = (resolver(modulos, { ...VALORES_BASE, alavancaCor: 'cinza' }).corpos ?? []).find((q) => q.id === 'din_m1_alavanca1')!;
    expect(corDoMaterial(preta.material)).toBe(CORES.alavancaPreta);
    expect(corDoMaterial(cinza.material)).toBe(CORES.alavancaCinza);
  });

  it('DR tem corpo cinza mais largo, botão de teste vermelho com T, alavanca vermelho-escura, esquema e 30 mA', () => {
    const r = resolver(MODULOS, VALORES_BASE);
    const corpos = r.corpos ?? [];
    for (const [id, polos] of [['dr2', 2], ['dr4', 4]] as const) {
      const principal = corpos.find((q) => q.id === `modulo_${id}`)!;
      expect(corDoMaterial(principal.material)).toBe(CORES.drCorpo);
      const b = bboxMm([principal]);
      expect(b.max[0] - b.min[0]).toBeCloseTo(polos * 18, 2);
      expect(b.max[2] - b.min[2]).toBeCloseTo(90, 2);
      const botao = corpos.find((q) => q.id === `din_${id}_pingoTeste`)!;
      expect(corDoMaterial(botao.material)).toBe(CORES.botaoTesteVermelho);
      expect(corpos.find((q) => q.id === `din_${id}_letraTeste`)?.nome).toContain('T');
      expect(corDoMaterial(corpos.find((q) => q.id === `din_${id}_alavanca`)?.material)).toBe(CORES.alavancaVermelhoEscuro);
      expect(corpos.find((q) => q.id === `din_${id}_alavanca`)?.nome).toContain('vermelha-escura');
      expect(corDoMaterial(corpos.find((q) => q.id === `din_${id}_esquemaLigacao`)?.material)).toBe(CORES.impressao);
      expect(corpos.find((q) => q.id === `din_${id}_etiqueta`)?.nome).toContain('30 mA');
      const bornesSup = corpos.filter((q) => q.id.startsWith(`din_${id}_borneSup`));
      const bornesInf = corpos.filter((q) => q.id.startsWith(`din_${id}_borneInf`));
      expect(bornesSup).toHaveLength(polos * 3);
      expect(bornesInf).toHaveLength(polos * 3);
      const coresBorne = [CORES.janelaBorne, CORES.latao, CORES.fendaBorne];
      for (const b2 of [...bornesSup, ...bornesInf]) expect(coresBorne).toContain(corDoMaterial(b2.material));
    }
  });

  it('DPS tem corpo cinza, bloco frontal mais estreito, janela verde/vermelha por parâmetro e texto de classe e tensão', () => {
    const modulos: ModuloQuadro[] = [{ id: 'dps', tipo: 'DPS', polos: 2, corrente: 20 }];
    const ok = resolver(modulos, VALORES_BASE);
    const falha = resolver(modulos, { ...VALORES_BASE, dpsFalha: true });
    const corpoOk = ok.corpos ?? [];
    const principal = corpoOk.find((q) => q.id === 'modulo_dps')!;
    expect(corDoMaterial(principal.material)).toBe(CORES.dpsCorpo);
    const b = bboxMm([principal]);
    expect(b.max[0] - b.min[0]).toBeCloseTo(36, 2);
    expect(b.max[2] - b.min[2]).toBeCloseTo(90, 2);
    expect(b.max[1] - b.min[1]).toBeCloseTo(70, 2);
    const bloco = corpoOk.find((q) => q.id === 'din_dps_blocoFrontal')!;
    expect(corDoMaterial(bloco.material)).toBe(CORES.dpsCorpo);
    expect(bboxMm([bloco]).max[0] - bboxMm([bloco]).min[0]).toBeLessThan(36);
    const janelaOk = corpoOk.find((q) => q.id === 'din_dps_janelaIndicacao')!;
    expect(corDoMaterial(janelaOk.material)).toBe(CORES.indicadorOk);
    const janelaFalha = (falha.corpos ?? []).find((q) => q.id === 'din_dps_janelaIndicacao')!;
    expect(corDoMaterial(janelaFalha.material)).toBe(CORES.indicadorFalha);
    const etiqueta = corpoOk.find((q) => q.id === 'din_dps_etiqueta')!;
    expect(etiqueta.nome).toContain('Classe II');
    expect(etiqueta.nome).toContain('275 V');
    for (const lado of ['Sup', 'Inf'] as const) {
      expect(corpoOk.filter((q) => q.id.startsWith(`din_dps_borne${lado}`))).toHaveLength(2 * 3);
    }
    expect(corpoOk.some((q) => q.id.includes('alavanca'))).toBe(false);
  });

  it('geral em caixa moldada é grafite fosco, alavanca preta larga central e bornes grandes de latão em cima e embaixo', () => {
    const r = resolver(MODULOS, VALORES_BASE);
    const corpos = r.corpos ?? [];
    const principal = corpos.find((q) => q.id === 'modulo_g')!;
    expect(corDoMaterial(principal.material)).toBe(CORES.geralCorpo);
    const alavanca = corpos.find((q) => q.id === 'din_g_alavanca')!;
    expect(corDoMaterial(alavanca.material)).toBe(CORES.alavancaPreta);
    expect(alavanca.nome).toContain('preta larga');
    expect(corpos.find((q) => q.id === 'din_g_marcaPosicao')?.nome).toContain('posição');
    const b = bboxMm([principal]);
    expect(b.max[0] - b.min[0]).toBeCloseTo(54, 2);
    expect(b.max[2] - b.min[2]).toBeCloseTo(100, 2);
    for (const lado of ['Sup', 'Inf'] as const) {
      const bornes = corpos.filter((q) => q.id.startsWith(`din_g_borne${lado}`));
      expect(bornes).toHaveLength(3 * 3);
      for (const s of bornes.filter((q) => q.id.endsWith('_parafuso'))) expect(corDoMaterial(s.material)).toBe(CORES.latao);
    }
  });

  it('reserva é tampa cega cinza de 18 mm com ranhura; contator/relé têm bobina preta e botão azul; tomada DIN é branca com contato escuro', () => {
    const base = (tipo: string): Parameters<typeof corposDosModulosDoQuadro>[0][number] => ({
      moduloId: `x_${tipo}`, tipo: tipo as never, polos: 1, corrente: 10, curva: 'C', ligado: false, ordem: 0, trilho: 1, indice: 0, slot: 0,
      larguraMm: 18, alturaMm: 83, profundidadeMm: 70,
      xInicioMm: 10, xCentroMm: 19, yFrontalMm: 12.5, zCentroMm: 200,
      borneEntrada: { id: 'e', nome: 'e', posicao: [19, 47.5, 241.5], direcao: [0, 0, 1] },
      borneSaida: { id: 's', nome: 's', posicao: [19, 47.5, 158.5], direcao: [0, 0, -1] },
    });
    const resolverTipo = (tipo: string) => corposDosModulosDoQuadro([base(tipo)]);
    const reserva = resolverTipo('RESERVA');
    const principalReserva = reserva.find((q) => q.id === 'modulo_x_RESERVA')!;
    expect(corDoMaterial(principalReserva.material)).toBe(CORES.reservaCorpo);
    expect(principalReserva.forma.tipo).toBe('extrusao');
    if (principalReserva.forma.tipo === 'extrusao') expect(principalReserva.forma.comprimento).toBe('18');
    expect(reserva.find((q) => q.id === 'din_x_RESERVA_ranhura')?.nome).toContain('Ranhura');
    const contator = resolverTipo('CONTATOR');
    expect(corDoMaterial(contator.find((q) => q.id === 'modulo_x_CONTATOR')?.material)).toBe(CORES.contatorCorpo);
    expect(corDoMaterial(contator.find((q) => q.id === 'din_x_CONTATOR_bobina')?.material)).toBe(CORES.bobinaPreta);
    expect(corDoMaterial(contator.find((q) => q.id === 'din_x_CONTATOR_botaoAzul')?.material)).toBe(CORES.botaoAzul);
    const rele = resolverTipo('RELE_IMPULSO');
    expect(corDoMaterial(rele.find((q) => q.id === 'din_x_RELE_IMPULSO_bobina')?.material)).toBe(CORES.bobinaPreta);
    const tomada = resolverTipo('TOMADA_DIN');
    expect(corDoMaterial(tomada.find((q) => q.id === 'modulo_x_TOMADA_DIN')?.material)).toBe(CORES.tomadaCorpo);
    expect(corDoMaterial(tomada.find((q) => q.id === 'din_x_TOMADA_DIN_contato')?.material)).toBe(CORES.tomadaContato);
  });

  it('trilho, barramento pente, neutro, terra listrado, terminais de latão e fase colorida por parâmetro usam as cores certas', () => {
    const f = FAMILIA_QUADRO_ELETRICO;
    const aberto = (valores: Record<string, string | number | boolean> = {}) =>
      resolverFamilia(f, { tipoId: 'dn20', valores: { mostrarInterior: true, ...valores } });
    const r = aberto({ fase: 'R' });
    expect(r.erros).toEqual([]);
    const corpos = r.corpos ?? [];
    expect(corDoMaterial(corpos.find((q) => q.id === 'trilho1')?.material)).toBe(CORES.trilho);
    expect(corpos.filter((q) => q.id === 'rasgosTrilho1')).toHaveLength(2);
    for (const q of corpos.filter((x) => x.id === 'rasgosTrilho1')) expect(corDoMaterial(q.material)).toBe(CORES.trilhoRasgo);
    expect(corDoMaterial(corpos.find((q) => q.id === 'barramentoPente1')?.material)).toBe(CORES.pente);
    expect(corDoMaterial(corpos.find((q) => q.id === 'barramentoNeutro')?.material)).toBe(CORES.barraNeutro);
    expect(corDoMaterial(corpos.find((q) => q.id === 'barramentoTerra')?.material)).toBe(CORES.barraTerra);
    const listras = corpos.filter((q) => q.id === 'barramentoTerraFaixas');
    expect(listras.length).toBe(11);
    for (const l of listras) expect(corDoMaterial(l.material)).toBe(CORES.barraTerraFaixa);
    expect(corpos.filter((q) => q.id === 'terminaisNeutro')).toHaveLength(12);
    for (const t of corpos.filter((q) => q.id === 'terminaisNeutro' || q.id === 'terminaisTerra')) {
      expect(corDoMaterial(t.material)).toBe(CORES.latao);
    }
    expect(corpos.filter((q) => q.id === 'parafusosNeutro')).toHaveLength(12);
    expect(corpos.filter((q) => q.id === 'parafusosTerra')).toHaveLength(12);
    const fasesEsperadas: Record<string, string> = {
      R: CORES.faseVermelho, S_branco: CORES.faseBranco, S_preto: CORES.fasePreto, T_marrom: CORES.faseMarrom, T_azul: CORES.faseAzul,
    };
    for (const [valor, cor] of Object.entries(fasesEsperadas)) {
      const rr = aberto({ fase: valor });
      expect(rr.erros).toEqual([]);
      const terminais = (rr.corpos ?? []).filter((q) => q.id === `terminalFase_${valor}`);
      expect(terminais, `fase ${valor}`).toHaveLength(3);
      for (const t of terminais) expect(corDoMaterial(t.material), valor).toBe(cor);
      for (const outro of Object.keys(fasesEsperadas).filter((x) => x !== valor)) {
        expect((rr.corpos ?? []).some((q) => q.id === `terminalFase_${outro}`), `${valor}/${outro}`).toBe(false);
      }
    }
  });
});
