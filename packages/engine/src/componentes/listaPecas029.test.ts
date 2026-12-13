import {
  alterarEstruturaCaixaria,
  criarFamiliaCaixaria,
  familiaDaBiblioteca,
  preencherVao,
  type Familia,
} from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { listaDePecas, resumirLista } from './listaPecas.ts';
import type { PecaResolvida } from './pecas.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Lista de peças da 0.2.9: ferragens com forma fora da lista, nomes e medidas da peça maciça e corpos de forma livre.
 * Valores literais em mm (peças resolvidas em metros).
 */

const peca = (extra: Partial<PecaResolvida>): PecaResolvida => ({
  id: 'p',
  nome: 'P',
  indice: 1,
  papel: 'painel',
  eixo: 'z',
  vazio: false,
  origem: [0, 0, 0],
  tamanho: [0.5, 0.4],
  espessura: 0.018,
  extensao: [0.5, 0.4, 0.018],
  contorno: null,
  material: null,
  fita: null,
  veio: null,
  grupo: null,
  chapa: null,
  usinagens: [],
  deAninhado: null,
  ...extra,
});

describe('listaDePecas: ferragens com forma', () => {
  const familiaComFerragens = (): Familia => {
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 100 } })).toBeNull();
    expect(preencherVao(f, 'raiz', { tipo: 'gavetas', quantidade: 2, montagem: 'sobreposta' })).toBeNull();
    return f;
  };

  it('puxador, corrediça e pé continuam resolvidos para o 3D, mas ficam fora da lista e dos totais', () => {
    const resolucao = resolverFamilia(familiaComFerragens());
    const ids = new Set(resolucao.pecas.map((p) => p.id));
    expect([...ids].some((id) => id.startsWith('cx_pux_'))).toBe(true);
    expect([...ids].some((id) => id.startsWith('cx_cor_'))).toBe(true);
    expect([...ids].some((id) => id.startsWith('cx_pe_'))).toBe(true);

    const linhas = listaDePecas(resolucao.pecas);
    const idsDasLinhas = new Set(linhas.flatMap((l) => l.ids));
    expect([...idsDasLinhas].some((id) => id.startsWith('cx_pux_'))).toBe(false);
    expect([...idsDasLinhas].some((id) => id.startsWith('cx_cor_'))).toBe(false);
    expect([...idsDasLinhas].some((id) => id.startsWith('cx_pe_'))).toBe(false);

    const resumo = resumirLista(linhas);
    expect(resumo.totalPecas).toBe(linhas.reduce((soma, l) => soma + l.quantidade, 0));
    expect(resolucao.ferragens.some((f) => f.nome === 'Puxador')).toBe(true);
    expect(resolucao.ferragens.some((f) => f.nome.startsWith('Corrediça'))).toBe(true);
    expect(resolucao.ferragens.some((f) => f.nome === 'Pé regulável')).toBe(true);
  });
});

describe('listaDePecas: cabideiro', () => {
  it('a barra existe no 3D e vira ferragem na lista, com material de alumínio', () => {
    const f = criarFamiliaCaixaria({ L: 800, A: 2000, P: 560 });
    expect(preencherVao(f, 'raiz', { tipo: 'cabideiro' })).toBeNull();
    const resolucao = resolverFamilia(f);

    const barra = resolucao.pecas.find((p) => p.id.startsWith('cx_cabideiro_'));
    expect(barra).toBeDefined();
    expect(barra!.vazio).toBe(false);
    expect(barra!.material).toBe('mat_aluminio');
    expect(barra!.grupo).toBe('raiz');
    expect(barra!.detalhe3d).toEqual(['grosso', 'medio', 'fino']);
    expect(resolucao.ferragens.some((g) => g.nome === 'Cabideiro' && g.quantidade === 1)).toBe(true);

    const linhas = listaDePecas(resolucao.pecas);
    expect(linhas.some((l) => l.nome === 'Cabideiro')).toBe(false);
  });
});

describe('listaDePecas: peça maciça', () => {
  it('perna 40 × 40 × 420: comprimento 420, largura 40 e espessura 40 (não a altura)', () => {
    const l = listaDePecas([peca({ id: 'perna', nome: 'Perna', papel: 'bloco', eixo: 'z', tamanho: [0.04, 0.04], espessura: 0.42, extensao: [0.04, 0.04, 0.42], material: 'madeira_macica' })])[0]!;
    expect([l.comprimento, l.largura, l.espessura]).toEqual([420, 40, 40]);
    expect(l.area).toBeCloseTo(0.0168, 9);
  });

  it('braço 160 × 900 × 600: espessura 160 e área da maior face', () => {
    const l = listaDePecas([peca({ id: 'braco', nome: 'Braço', papel: 'bloco', eixo: 'z', tamanho: [0.16, 0.9], espessura: 0.6, extensao: [0.16, 0.9, 0.6], material: 'mat_estofado' })])[0]!;
    expect([l.comprimento, l.largura, l.espessura]).toEqual([900, 600, 160]);
    expect(l.area).toBeCloseTo(0.54, 9);
  });
});

describe('listaDePecas: corpos de forma livre', () => {
  const corpo = {
    id: 'pernaCurva',
    nome: 'Perna curva',
    papel: 'corpo' as const,
    forma: { tipo: 'extrusao' as const, perfil: { tipo: 'retangulo' as const, largura: '40', altura: '40' }, comprimento: '300' },
    quadro: { origem: ['0', '0', '0'] as [string, string, string] },
    material: 'madeira_macica',
  };

  it('a varredura/extrusão entra na lista com material e as três medidas da caixa envolvente', () => {
    const cadeira = structuredClone(familiaDaBiblioteca('fam_cadeira')!);
    cadeira.corpos = [corpo];
    const resolucao = resolverFamilia(cadeira);
    expect(resolucao.erros).toEqual([]);
    expect(resolucao.corpos).toHaveLength(1);

    const linhas = listaDePecas(resolucao.pecas, resolucao.corpos);
    const l = linhas.find((linha) => linha.nome === 'Perna curva');
    expect(l).toBeDefined();
    expect(l!.material).toBe('madeira_macica');
    expect(l!.chapa).toBeNull();
    expect([l!.comprimento, l!.largura, l!.espessura]).toEqual([300, 40, 40]);
    expect(l!.area).toBeCloseTo(0.012, 9);
  });

  it('sem a lista de corpos o corpo continua fora (quem não pede não muda)', () => {
    const cadeira = structuredClone(familiaDaBiblioteca('fam_cadeira')!);
    cadeira.corpos = [corpo];
    const resolucao = resolverFamilia(cadeira);
    expect(listaDePecas(resolucao.pecas).some((linha) => linha.nome === 'Perna curva')).toBe(false);
  });
});

describe('resumirLista: materiais sem chapa', () => {
  it('materiais diferentes na mesma espessura ficam em grupos separados, com o id do material', () => {
    const linhas = listaDePecas([
      peca({ id: 'a', nome: 'A', material: 'mat_mdf_branco', espessura: 0.018, extensao: [0.5, 0.4, 0.018] }),
      peca({ id: 'b', nome: 'B', material: 'mat_carvalho_claro', espessura: 0.018, extensao: [0.5, 0.4, 0.018] }),
    ]);
    const resumo = resumirLista(linhas);
    expect(resumo.porChapa).toHaveLength(2);
    expect(resumo.porChapa.map((item) => item.material).sort()).toEqual(['mat_carvalho_claro', 'mat_mdf_branco']);
    expect(resumo.porChapa.map((item) => item.chapa)).toEqual([null, null]);
  });
});
