import { describe, expect, it } from 'vitest';
import { buildTemplate, PERFIL_COMPACTO, PERFIL_PADRAO } from '@hestia/model';
import { analisarProjetoResolvido, ESPERADO_ESCADAS, ESPERADO_MOVEIS, ESPERADO_PREDIO, ESPERADO_SOBRADO, ESPERADO_TERREO, escadasCritico, geometriaParaCritico, moveisCritico, predioCritico, sobradoRuim, terreoRuim } from './index.ts';

describe('crítico sobre projetos reais (motor + modelo)', () => {
  it('térreo ruim: acusa todos os problemas plantados, com o nível certo', () => {
    const r = analisarProjetoResolvido(terreoRuim(), PERFIL_PADRAO);
    const regras = new Set(r.problemas.map((p) => p.regraId));
    for (const id of ESPERADO_TERREO) expect(regras.has(id), id).toBe(true);
    const grave = (id: string, nome: string) => r.problemas.some((p) => p.regraId === id && p.nivel === 'grave' && p.mensagem.includes(nome));
    expect(grave('priv.entrada_intima', 'Quarto 1')).toBe(true);
    expect(grave('priv.quarto_passagem', 'Quarto 2')).toBe(true);
    expect(grave('luz.sem_janela', 'Cozinha')).toBe(true);
    expect(grave('priv.banho_cozinha_jantar', 'Cozinha')).toBe(true);
    expect(grave('circ.corredor_estreito', 'Corredor')).toBe(true);
    expect(r.notaGeral).toBeLessThan(2);
  });

  it('sobrado ruim: acusa os problemas plantados nos dois pavimentos', () => {
    const r = analisarProjetoResolvido(sobradoRuim(), PERFIL_PADRAO);
    const regras = new Set(r.problemas.map((p) => p.regraId));
    for (const id of ESPERADO_SOBRADO) expect(regras.has(id), id).toBe(true);
    expect(r.problemas.find((p) => p.regraId === 'vert.banho_pavimento')!.pavimentoId).toBe('lv_1');
    expect(r.problemas.find((p) => p.regraId === 'priv.quarto_passagem')!.pavimentoId).toBe('lv_1');
    expect(r.problemas.find((p) => p.regraId === 'priv.banho_cozinha_jantar')!.pavimentoId).toBe('lv_0');
    expect(r.planta.ligacoes[0]).toMatchObject({ deId: 'lv_0', paraId: 'lv_1', ambienteDe: 'T-a_esc', ambientePara: 'S-a_esc' });
    const esc = r.planta.pavimentos[0]!.escadas[0]!;
    expect(esc.largura).toBeCloseTo(0.7, 2);
    expect(esc.piso).toBeCloseTo(0.2, 2);
  });

  it('o modelo de casa com ambientes (casa-disciplinas) tem contornos resolvidos e é analisado nos dois níveis', () => {
    const p = buildTemplate('casa-disciplinas');
    const geo = geometriaParaCritico(p);
    expect(Object.values(geo.poligonos).every((x) => x !== null)).toBe(true);
    const r = analisarProjetoResolvido(p, PERFIL_PADRAO);
    expect(r.planta.pavimentos.filter((x) => x.ambientes.length > 0)).toHaveLength(2);
    expect(r.planta.pavimentos[0]!.moveis.length).toBeGreaterThan(0);
    expect(r.planta.pavimentos[0]!.moveis.every((m) => m.retangulo.length === 4)).toBe(true);
  });

  it('o perfil compacto acusa menos que o padrão no mesmo projeto', () => {
    const p = terreoRuim();
    expect(analisarProjetoResolvido(p, PERFIL_COMPACTO).problemas.length).toBeLessThan(analisarProjetoResolvido(p, PERFIL_PADRAO).problemas.length);
  });

  it('prédio: cada apartamento é fechado e entra pelo hall comum; só o do último andar sem porta é grave', () => {
    const r = analisarProjetoResolvido(predioCritico(), PERFIL_PADRAO);
    expect(r.planta.pavimentos).toHaveLength(10);
    const regras = new Set(r.problemas.map((p) => p.regraId));
    for (const id of ESPERADO_PREDIO) expect(regras.has(id), id).toBe(true);
    const sem = r.problemas.filter((p) => p.regraId === 'priv.unidade_sem_acesso_comum');
    expect(sem).toHaveLength(1);
    expect(sem[0]).toMatchObject({ nivel: 'grave', pavimentoId: 'lv_9' });
    expect(sem[0]!.ambienteIds.length).toBe(5);
    // quatro unidades fechadas por andar: nenhum ambiente gigante juntando unidades
    const maior = Math.max(...r.planta.pavimentos.flatMap((p) => p.ambientes.filter((a) => !a.comum).map((a) => a.area)));
    expect(maior).toBeLessThan(25);
    expect(r.planta.pavimentos[0]!.ambientes.filter((a) => a.comum)).toHaveLength(1);
    expect(r.planta.ligacoes).toHaveLength(9);
  });

  it('móveis: acusa porta bloqueada, passagem estreita, cama sem acesso e quarto sem espaço para a cama; o quarto bem mobiliado passa', () => {
    const r = analisarProjetoResolvido(moveisCritico(), PERFIL_PADRAO);
    const regras = new Set(r.problemas.map((p) => p.regraId));
    for (const id of ESPERADO_MOVEIS) expect(regras.has(id), id).toBe(true);
    const doQuartoA = r.problemas.filter((p) => p.familia === 'mobiliario' && p.ambienteIds.includes('M-rA'));
    expect(doQuartoA).toEqual([]);
    expect(r.problemas.find((p) => p.regraId === 'mob.cama_casal_acesso')!.ambienteIds).toContain('M-rB');
    expect(r.problemas.find((p) => p.regraId === 'mob.mobiliabilidade_quarto')!.ambienteIds).toEqual(['M-rC']);
    expect(r.planta.pavimentos[0]!.moveis).toHaveLength(8);
  });

  it('escadas: a casa A (ruim), a C (pior) são acusadas nos dois extremos; a B (boa) passa em todas as regras de chegada e saída', () => {
    const r = analisarProjetoResolvido(escadasCritico(), PERFIL_PADRAO);
    const regras = new Set(r.problemas.map((p) => p.regraId));
    for (const id of ESPERADO_ESCADAS) expect(regras.has(id), id).toBe(true);
    const de = (id: string) => r.problemas.filter((p) => p.regraId === id);
    const patamar = de('vert.escada_patamar');
    expect(patamar.find((p) => p.elementoIds[0] === 'ES-A')).toMatchObject({ nivel: 'grave', pavimentoId: 'lv_0' });
    expect(patamar.find((p) => p.elementoIds[0] === 'ES-C')).toMatchObject({ nivel: 'importante', pavimentoId: 'lv_0' });
    expect(de('vert.porta_junto_escada')).toHaveLength(1);
    expect(de('vert.porta_junto_escada')[0]!.elementoIds).toContain('AS-pQ1');
    expect(de('vert.porta_frente_escada')[0]!.elementoIds).toContain('CS-dCl');
    expect(de('vert.porta_arco_escada')[0]!.elementoIds).toContain('CS-dBa');
    expect(de('vert.chegada_escada')[0]!.ambienteIds).toEqual(['CS-q']);
    expect(de('vert.escada_sem_guarda').map((p) => p.elementoIds[0]).sort()).toEqual(['ES-A', 'ES-C']);
    // a casa B não aparece em nenhuma regra de chegada e saída
    const daB = r.problemas.filter((p) => (ESPERADO_ESCADAS as readonly string[]).includes(p.regraId) && [...p.elementoIds, ...p.ambienteIds].some((id) => id.startsWith('B') || id === 'ES-B'));
    expect(daB).toEqual([]);
  });
});
