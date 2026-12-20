import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  type Component,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverComponente } from './instancia.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Geometria própria dos módulos novos do quadro (ficha elet-disjuntores-potencia): cada tipo tem um corpo principal
 * `modulo_<id>` com a caixa envolvente exata (medidas literais de referência, tolerância ±5%) e detalhes visuais
 * com materiais do catálogo único (caixa moldada escura com alavanca/indicador/teste/bornes grandes/base furada e
 * sem garra de trilho; sinaleiro colorido; fusível com cartucho; medidor com display; borne colorido por função).
 */

const QUADRO = ID_QUADRO_ELETRICO;

function bboxMm(corpos: NonNullable<ReturnType<typeof resolverFamilia>['corpos']>): { min: [number, number, number]; max: [number, number, number] } {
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

function projetoCom(modulos: ModuloQuadro[]): { p: Project; c: Component } {
  const p = createEmptyProject('quadro-potencia-geo');
  const fam = structuredClone(familiaDaBiblioteca(QUADRO)!);
  p.componentFamilies = { [fam.id]: fam };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    modulos,
    values: { modulosDIN: 36, L: 600, A: 520, P: 120, mostrarInterior: true, anguloEspelho: 90, anguloPorta: 45 },
  };
  p.elements.qd = c;
  return { p, c };
}

const MODULOS: ModuloQuadro[] = [
  { id: 'm4', tipo: '4P', polos: 4, corrente: 63, curva: 'C' },
  { id: 'm1n', tipo: '1P_N', polos: 2, corrente: 20, curva: 'C' },
  { id: 'alto', tipo: 'DIN_ALTO', polos: 3, corrente: 100, curva: 'C', capacidadeInterrupcaoKa: 10 },
  { id: 'cc', tipo: 'CAIXA_MOLDADA', polos: 3, corrente: 160, curva: 'C', tamanhoCarcaca: 'media', posicaoPotenciaMm: { x: 450, z: 20 }, capacidadeInterrupcaoKa: 36 },
  { id: 'gm', tipo: 'GUARDA_MOTOR', polos: 3, corrente: 16, curva: 'C' },
  { id: 'fus', tipo: 'FUSIVEL', polos: 1, corrente: 63, fusivel: '14x51' },
  { id: 'med', tipo: 'MEDIDOR', polos: 6, corrente: 60 },
  { id: 'tmp', tipo: 'TEMPORIZADOR', polos: 2, corrente: 10 },
  { id: 'sig', tipo: 'SINALIZADOR', polos: 1, corrente: 2, cor: 'vermelho' },
  { id: 'volt', tipo: 'VOLTIMETRO', polos: 4, corrente: 1 },
  { id: 'amp', tipo: 'AMPERIMETRO', polos: 4, corrente: 5 },
  { id: 'rff', tipo: 'RELE_FALTA_FASE', polos: 3, corrente: 10 },
  { id: 'bp', tipo: 'BORNE_PASSAGEM', polos: 1, corrente: 32, cor: 'terra' },
];

const REF: Readonly<Record<string, readonly [number, number, number]>> = {
  m4: [72, 83, 70],
  m1n: [18, 83, 70],
  alto: [54, 90, 70],
  cc: [105, 160, 82],
  gm: [54, 90, 70],
  fus: [36, 90, 70],
  med: [108, 90, 70],
  tmp: [36, 90, 70],
  sig: [18, 83, 70],
  volt: [72, 90, 70],
  amp: [72, 90, 70],
  rff: [54, 90, 70],
  bp: [18, 70, 55],
};

describe('quadro potência: geometria dos módulos novos em ±5%', () => {
  it('resolve todos os tipos com um corpo principal e a caixa envolvente de referência', () => {
    const { p, c } = projetoCom(MODULOS);
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    const corpos = r.corpos ?? [];
    for (const m of MODULOS) {
      const principal = corpos.filter((q) => q.id === `modulo_${m.id}`);
      expect(principal, `um corpo por módulo ${m.id}`).toHaveLength(1);
      const b = bboxMm(principal);
      const dims = [b.max[0] - b.min[0], b.max[2] - b.min[2], b.max[1] - b.min[1]];
      const ref = REF[m.id]!;
      for (let k = 0; k < 3; k++) {
        expect(Math.abs(dims[k]! - ref[k]!) / ref[k]!, `${m.id} dim ${k} (${dims[k]})`).toBeLessThanOrEqual(0.05);
      }
    }
  });

  it('dá aparência e materiais próprios por tipo, com caixa moldada fora do trilho e bornes grandes', () => {
    const { p, c } = projetoCom(MODULOS);
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    const corpos = r.corpos ?? [];
    const porId = (id: string) => corpos.find((q) => q.id === id);
    expect(porId('modulo_cc')!.material).toBe('comp_geral_grafite_fosco');
    expect(porId('din_cc_alavanca')!.material).toBe('comp_alavanca_preta');
    expect(porId('din_cc_botaoTeste')!.material).toBe('comp_botao_teste_vermelho');
    expect(porId('din_cc_janelaCorrente')!.material).toBe('comp_etiqueta_modulo_branca');
    expect(porId('din_cc_indicadorOn')!.material).toBe('comp_indicador_dps_ok_verde');
    expect(porId('din_cc_indicadorOff')!.material).toBe('comp_indicador_dps_falha_vermelho');
    expect(porId('din_cc_indicadorTrip')!.material).toBe('comp_pvc_amarelo');
    expect(porId('din_cc_furoFixacao1')).toBeDefined();
    expect(porId('din_cc_furoFixacao4')).toBeDefined();
    expect(porId('din_cc_borneSup1_chapa')!.material).toBe('comp_cromado');
    expect(corpos.some((q) => q.id === 'din_cc_garraTrilho')).toBe(false);
    expect(porId('modulo_sig')!.material).toBe('comp_disjuntor_branco_acizentado');
    expect(porId('din_sig_lenteSinaleiro')!.material).toBe('comp_indicador_dps_falha_vermelho');
    expect(porId('modulo_bp')!.material).toBe('comp_barramento_terra_verde');
    expect(porId('din_med_displayLcd')!.material).toBe('comp_lcd');
    expect(porId('din_volt_displayPainel')!.material).toBe('comp_lcd');
    expect(porId('din_fus_cartucho1')!.material).toBe('comp_branco_eletrico');
    expect(porId('modulo_m4')!.material).toBe('comp_disjuntor_branco_acizentado');
    expect(porId('modulo_alto')!.material).toBe('comp_disjuntor_branco_acizentado');
    expect(porId('modulo_gm')!.material).toBe('comp_disjuntor_branco_acizentado');
  });
});
