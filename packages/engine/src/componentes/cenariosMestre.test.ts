import { describe, expect, it } from 'vitest';
import {
  criarFamiliaCaixaria,
  definirMedidaFinal,
  desenharPortaNaFachada,
  dividirVao,
  dividirVaoEmIguais,
  MODELOS_PARTIDA,
  sincronizarCaixaria,
  validarFamilia,
  type Familia,
} from '@hestia/model';
import { conferirFamilia } from './conferenciaFamilia.ts';
import { listaDePecas, resumirLista } from './listaPecas.ts';
import { resolverFamilia } from './resolver.ts';

interface ResultadoCenario {
  nome: string;
  nota: number;
  pecas: number;
  linhasCorte: number;
  erros: number;
  avisos: number;
}

function avaliarCenario(
  nome: string,
  f: Familia,
  verificarExtras: (pecasIds: readonly string[], papeis: ReadonlyArray<string>) => boolean,
): ResultadoCenario {
  const valErros = validarFamilia(f).filter((p) => p.nivel === 'erro');
  const res = resolverFamilia(f);
  const conf = conferirFamilia({
    familia: f,
    pecas: res.pecas,
    env: res.env,
    errosResolucao: res.erros,
  });
  const errosConf = conf.achados.filter((a) => a.gravidade === 'erro');
  const avisosConf = conf.achados.filter((a) => a.gravidade === 'aviso');
  const linhas = listaDePecas(res.pecas);
  const resumo = resumirLista(linhas);
  const extrasOk = verificarExtras(
    res.pecas.map((p) => p.id),
    res.pecas.map((p) => p.papel),
  );

  let nota = 10;
  if (valErros.length > 0 || res.erros.length > 0) nota -= 3;
  if (errosConf.length > 0) nota -= 2 * errosConf.length;
  if (avisosConf.length > 0) nota -= 0.5 * avisosConf.length;
  if (linhas.length === 0 || resumo.areaM2 <= 0) nota -= 2;
  if (!extrasOk) nota -= 3;
  nota = Math.max(0, Math.min(10, Math.round(nota * 10) / 10));

  return {
    nome,
    nota,
    pecas: res.pecas.length,
    linhasCorte: linhas.length,
    erros: errosConf.length + valErros.length + res.erros.length,
    avisos: avisosConf.length,
  };
}

function portaAltaCincoPrateleiras(): Familia {
  const f = criarFamiliaCaixaria({ id: 'cen_porta_5_prat', nome: 'Porta alta 5 prateleiras' });
  expect(definirMedidaFinal(f, 'L', 800)).toBeNull();
  expect(definirMedidaFinal(f, 'A', 2000)).toBeNull();
  expect(definirMedidaFinal(f, 'P', 450)).toBeNull();
  expect(dividirVaoEmIguais(f, 'raiz', 'z', 6)).toBeNull();
  const r = desenharPortaNaFachada(
    f.caixaria!,
    { x0: 0, x1: 800, z0: 0, z1: 2000 },
    { folhas: 2, sobreposicao: 'sobreposta' },
    { L: 800, A: 2000, esp: 18 },
  );
  expect(r.erro).toBeNull();
  sincronizarCaixaria(f);
  return f;
}

function duasPortasAtravessandoDivisoria(): Familia {
  const f = criarFamiliaCaixaria({ id: 'cen_2p_atravessa_div', nome: '2 portas atravessando divisória' });
  expect(definirMedidaFinal(f, 'L', 1200)).toBeNull();
  expect(definirMedidaFinal(f, 'A', 1200)).toBeNull();
  expect(definirMedidaFinal(f, 'P', 500)).toBeNull();
  expect(dividirVao(f, 'raiz', 'x', 'proporcional', 0.5)).toBeNull();
  const r = desenharPortaNaFachada(
    f.caixaria!,
    { x0: 0, x1: 1200, z0: 0, z1: 1200 },
    { folhas: 2, sobreposicao: 'sobreposta' },
    { L: 1200, A: 1200, esp: 18 },
  );
  expect(r.erro).toBeNull();
  sincronizarCaixaria(f);
  return f;
}

describe('9 cenários-mestre do editor de móveis (nota 0–10)', () => {
  it('todos os 9 cenários atingem nota >= 6 e média >= 8,5', () => {
    const modelo = (id: string): Familia => MODELOS_PARTIDA.find((m) => m.id === id)!.construir();

    const resultados: ResultadoCenario[] = [
      avaliarCenario('1. Balcão 2 portas + gaveta', modelo('fam_partida_balcao'), (_, p) => p.includes('porta') && p.includes('frente_gaveta')),
      avaliarCenario('2. Aéreo 2 portas', modelo('fam_partida_aereo'), (_, p) => p.filter((x) => x === 'porta').length === 2),
      avaliarCenario('3. Torre de forno (nicho 600)', modelo('fam_partida_torre_forno'), (_, p) => p.includes('porta') && p.includes('frente_gaveta')),
      avaliarCenario('4. Roupeiro (cabideiro + gavetas internas + correr)', modelo('fam_partida_roupeiro'), (ids, p) => p.includes('porta') && ids.some((id) => id.includes('cabideiro')) && ids.some((id) => id.includes('gav'))),
      avaliarCenario('5. Painel de TV (ripa + nicho)', modelo('fam_partida_painel_tv'), (ids) => ids.some((id) => id.includes('ripa'))),
      avaliarCenario('6. Nicho aberto', modelo('fam_partida_nicho'), (_, p) => p.includes('divisoria') && !p.includes('porta')),
      avaliarCenario('7. Gaveteiro (4 gavetas na fachada)', modelo('fam_partida_gaveteiro'), (_, p) => p.filter((x) => x === 'frente_gaveta').length === 4),
      avaliarCenario('8. Porta alta cobrindo 5 prateleiras', portaAltaCincoPrateleiras(), (_, p) => p.filter((x) => x === 'prateleira').length === 5 && p.filter((x) => x === 'porta').length === 2),
      avaliarCenario('9. 2 portas atravessando divisória', duasPortasAtravessandoDivisoria(), (_, p) => p.includes('divisoria') && p.filter((x) => x === 'porta').length === 2),
    ];

    const media = Math.round((resultados.reduce((s, r) => s + r.nota, 0) / resultados.length) * 100) / 100;
    console.info('\n[Cenários-mestre 0.2.7]\n' + resultados.map((r) => `  ${r.nome}: nota=${r.nota}/10 (pecas=${r.pecas}, corte=${r.linhasCorte}, erros=${r.erros}, avisos=${r.avisos})`).join('\n') + `\n  Média geral: ${media}/10`);

    for (const r of resultados) {
      expect(r.nota, r.nome).toBeGreaterThanOrEqual(6);
      expect(r.erros, `${r.nome} erros`).toBe(0);
    }
    expect(media).toBeGreaterThanOrEqual(8.5);
  });
});
