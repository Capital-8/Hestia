import { createEmptyProject, familiaDaBiblioteca, type Component, type ModuloQuadro, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { resolverFamilia } from './resolver.ts';
import { resolverComponente } from './instancia.ts';

/*
 * Interior profissional do quadro (ficha elet-quadro-montagem): peças por tipo (alavanca ligada/desligada, janela de
 * identificação, botão de teste do DR, janela do DPS, bornes em cima/embaixo), barramento pente em cobre, fases
 * coloridas, interior condicional e desempenho com quadro cheio de 54 módulos e 100 quadros fechados.
 * Reconciliação 0.3.1: ids e materiais esperados atualizados para a geometria/catálogo de elet-modulos-visual
 * (peças antigas qmx_*, pente e fase substituídas por din_*, barramentoPente1/2 e terminalFase_*; cores do catálogo único).
 */

const QUADRO = 'fam_quadro_distribuicao_eletrico';
const f = () => familiaDaBiblioteca(QUADRO)!;

function projetoCom(modulos: ModuloQuadro[], values: Component['values'] = {}): { p: Project; c: Component } {
  const p = createEmptyProject('quadro-montagem');
  p.componentFamilies = { [QUADRO]: structuredClone(f()) };
  const c: Component = {
    id: 'qd', kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', modulos, values,
  };
  p.elements.qd = c;
  return { p, c };
}

const MODULOS: ModuloQuadro[] = [
  { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true, fase: 'R' },
  { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, curva: 'C', ligado: true, fase: 'R', circuitoId: 'c1' },
  { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, fase: 'R' },
  { id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'B', ligado: true, fase: 'R', circuitoId: 'c1', rotulo: 'C1 Luz' },
  { id: 'm2', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: false, fase: 'S', rotulo: 'Desligado' },
  { id: 'cego', tipo: 'CEGO', polos: 1, corrente: 16, curva: 'C', ligado: true },
];

describe('quadro montagem: interior 3D profissional', () => {
  it('com porta fechada não constrói o interior nem os módulos (mesmo com 54 módulos)', () => {
    const mods = Array.from({ length: 54 }, (_, i) => ({ id: `m${i}`, tipo: '1P' as const, polos: 1, corrente: 16 }));
    const { p, c } = projetoCom(mods, { modulosDIN: 54, anguloPorta: 0, mostrarInterior: false });
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    expect((r.corpos ?? []).some((q) => q.id.startsWith('modulo_') || q.id.startsWith('qmx_') || q.id.startsWith('barramentoPente') || q.id.startsWith('fase'))).toBe(false);
  });

  it('com a porta aberta traz o interior: pente em cobre, fases coloridas, detalhes por tipo e bornes', () => {
    const { p, c } = projetoCom(MODULOS, { modulosDIN: 12, anguloPorta: 45, anguloEspelho: 90 });
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    const corpos = r.corpos ?? [];
    const porId = (id: string) => corpos.find((q) => q.id === id)!;
    expect(corpos.filter((q) => q.id.startsWith('modulo_'))).toHaveLength(MODULOS.length);
    expect(porId('barramentoPente1').material).toBe('comp_cobre_barramento_pente');
    expect(porId('barramentoPente1').forma.tipo).toBe('extrusao');
    expect(porId('terminalFase_R').material).toBe('comp_terminal_fase_vermelho');
    const sb = projetoCom(MODULOS, { modulosDIN: 12, anguloPorta: 45, anguloEspelho: 90, fase: 'S_branco' });
    expect((resolverComponente(sb.p, sb.c).corpos ?? []).find((q) => q.id === 'terminalFase_S_branco')?.material).toBe('comp_terminal_fase_branco');
    const tm = projetoCom(MODULOS, { modulosDIN: 12, anguloPorta: 45, anguloEspelho: 90, fase: 'T_marrom' });
    expect((resolverComponente(tm.p, tm.c).corpos ?? []).find((q) => q.id === 'terminalFase_T_marrom')?.material).toBe('comp_terminal_fase_marrom');
    expect(porId('barramentoNeutro').material).toBe('comp_barramento_neutro_azul_claro');
    expect(porId('barramentoTerra').material).toBe('comp_barramento_terra_verde');
    // Cores por tipo.
    expect(porId('modulo_m1').material).toBe('comp_disjuntor_branco_acizentado');
    expect(porId('modulo_dr').material).toBe('comp_dr_cinza_claro');
    expect(porId('modulo_dps').material).toBe('comp_dps_cinza_claro');
    expect(porId('modulo_g').material).toBe('comp_disjuntor_branco_acizentado');
    // Detalhes: alavanca preta (padrão de mercado da família), etiqueta, botão do DR, janela do DPS, bornes.
    expect(porId('din_m1_alavanca1').material).toBe('comp_alavanca_preta');
    expect(porId('din_m2_alavanca1').material).toBe('comp_alavanca_preta');
    expect(porId('din_m1_etiqueta').nome).toContain('C1 Luz');
    expect(porId('din_dr_pingoTeste').material).toBe('comp_botao_teste_vermelho');
    expect(porId('din_dps_janelaIndicacao').material).toBe('comp_indicador_dps_ok_verde');
    expect(corpos.filter((q) => q.id.startsWith('din_m1_borneSup'))).toHaveLength(3);
    expect(corpos.filter((q) => q.id.startsWith('din_m1_borneInf'))).toHaveLength(3);
    expect(corpos.some((q) => q.id === 'din_cego_ranhura')).toBe(true);
    // Bloco cego não tem alavanca.
    expect(corpos.some((q) => q.id.startsWith('din_cego_alavanca'))).toBe(false);
  });

  it('quadro de 36/54 módulos tem barramento pente no segundo trilho', () => {
    const mods = Array.from({ length: 54 }, (_, i) => ({ id: `m${i}`, tipo: '1P' as const, polos: 1, corrente: 16 }));
    const { p, c } = projetoCom(mods, { modulosDIN: 54, mostrarInterior: true, anguloEspelho: 90 });
    const r = resolverComponente(p, c);
    expect(r.erros).toEqual([]);
    expect((r.corpos ?? []).some((q) => q.id === 'barramentoPente2')).toBe(true);
    expect((r.corpos ?? []).some((q) => q.id === 'barramentoPente1')).toBe(true);
  });

  it('horário: quadro cheio de 54 módulos aberto e 100 quadros fechados resolvem com folga', () => {
    const mods = [
      { id: 'm0', tipo: 'GERAL' as const, polos: 3, corrente: 63 },
      ...Array.from({ length: 51 }, (_, i) => ({ id: `m${i + 1}`, tipo: '1P' as const, polos: 1, corrente: 16 })),
    ];
    const t0 = performance.now();
    const um = projetoCom(mods, { modulosDIN: 54, mostrarInterior: true, anguloEspelho: 90 });
    const r = resolverFamilia(f(), { tipoId: 'dn20', valores: { modulosDIN: 54, mostrarInterior: true, anguloEspelho: 90 }, modulosQuadro: mods });
    expect(r.erros).toEqual([]);
    expect((r.corpos ?? []).filter((q) => q.id.startsWith('modulo_'))).toHaveLength(52);
    const msCheio = performance.now() - t0;
    expect(msCheio).toBeLessThan(4000);
    expect(um.p.elements.qd).toBeDefined();

    const cem = createEmptyProject('100 quadros');
    cem.componentFamilies = { [QUADRO]: structuredClone(f()) };
    for (let i = 0; i < 100; i++) {
      cem.elements[`q${i}`] = {
        id: `q${i}`, kind: 'component', familyId: QUADRO, typeId: 'dn20', levelId: 'lv_0', order: i + 1,
        x: i, y: 0, z: 0, rotation: 0, mirrored: false, mark: `q${i}`, modulos: mods,
        values: { modulosDIN: 54, anguloPorta: 0, mostrarInterior: false },
      };
    }
    const t1 = performance.now();
    for (let i = 0; i < 100; i++) {
      const res = resolverComponente(cem, cem.elements[`q${i}`] as Component);
      expect(res.erros).toEqual([]);
      expect((res.corpos ?? []).some((c) => c.id.startsWith('modulo_') || c.id.startsWith('qmx_'))).toBe(false);
    }
    const msCem = performance.now() - t1;
    expect(msCem).toBeLessThan(5000);
    // units-ok: medida de diagnóstico do teste de desempenho (ms)
    console.log(`[desempenho] quadro-montagem: 1 quadro 54 módulos aberto ${msCheio.toFixed(1)} ms; 100 quadros fechados ${msCem.toFixed(1)} ms`);
  }, 60_000);
});
