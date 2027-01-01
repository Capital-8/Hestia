import { describe, expect, it } from 'vitest';
import { createEmptyProject, migrateProject } from '../index.ts';
import { criarFamiliaCaixaria, dividirVaoEmIguais, preencherVao } from './caixaria.ts';
import { definirChapaDaPeca, definirMaterialDaFuncao, definirMaterialDaFrente, definirMaterialDaPeca, definirMaterialDoCorpo, substituirMaterialNaFamilia } from './caixariaAcabamento.ts';
import { chapaDaEspessura, materialSaiDeChapa } from './caixariaChapas.ts';
import { atualizarChapasDoMaterial } from './caixariaChapasAtualizar.ts';
import { sincronizarCaixaria } from './caixariaCompilar.ts';
import { alterarEstruturaCaixaria, definirTampoCaixaria, desvincularPecaCaixaria, revincularPecaCaixaria } from './caixariaEstrutura.ts';
import { definirValorDeTipo } from './edicao.ts';
import { definirFrente } from './frentesModulo.ts';
import type { Familia, Peca } from './tipos.ts';

const de = (f: Familia, id: string): Peca => {
  const p = f.pecas.find((x) => x.id === id);
  if (p === undefined) throw new Error(`peça ${id} não existe`);
  return p;
};
const parametro = (f: Familia, id: string) => f.parametros.find((p) => p.id === id)!;

/** Balcão 800 × 720 × 560 com duas portas, uma gaveta em cima e tampo de 25 mm. */
function balcao(): Familia {
  const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
  expect(definirTampoCaixaria(f, { espessura: 25, avancoFrente: 20, avancoFundo: 0, avancoEsq: 0, avancoDir: 0 })).toBeNull();
  expect(dividirVaoEmIguais(f, 'raiz', 'z', 2)).toBeNull();
  const [embaixo, emCima] = f.caixaria!.raiz.filhos!;
  expect(preencherVao(f, embaixo!.id, { tipo: 'porta', estilo: 'giro_2', montagem: 'sobreposta' })).toBeNull();
  expect(preencherVao(f, emCima!.id, { tipo: 'gavetas', quantidade: 1, montagem: 'sobreposta' })).toBeNull();
  return f;
}
const PORTA = (f: Familia): string => f.pecas.find((p) => p.papel === 'porta')!.id;
const GAVETA = (f: Familia): string => f.pecas.find((p) => p.papel === 'frente_gaveta')!.id;
const FUNDO_GAVETA = (f: Familia): string => f.pecas.find((p) => p.id.startsWith('cx_gav_fundo'))!.id;

/** O mesmo móvel como era gravado antes: sem `chapa` nessas peças. */
function salvoAntes(): Familia {
  const f = balcao();
  for (const p of f.pecas) delete p.chapa;
  return f;
}

describe('materiais que saem de chapa', () => {
  it('madeira, laca, MDF e id desconhecido saem; vidro, espelho, pedra, cerâmica, metal e tecido não', () => {
    for (const id of ['mdf18', 'mdf6', 'comp_carvalho', 'mat_freijo', 'comp_branco', 'mat_laca_preta', 'mat_mdf_branco', 'mat_porta', 'mat_do_usuario']) {
      expect(materialSaiDeChapa(id), id).toBe(true);
    }
    for (const id of ['mat_vidro', 'comp_vidro_fume', 'mat_espelho', 'mat_espelho_prata', 'mat_granito_sao_gabriel', 'mat_quartzo', 'mat_marmore', 'mat_porcelanato', 'mat_inox', 'comp_aluminio', 'comp_laton', 'mat_concreto', 'comp_tecido_linho']) {
      expect(materialSaiDeChapa(id), id).toBe(false);
    }
  });

  it('a chapa vem da espessura: corpo, a do catálogo com a mesma medida, ou nenhuma', () => {
    expect(['esp', '6', '15', '18', '25'].map(chapaDaEspessura)).toEqual(['corpo', 'mdf6', 'mdf15', 'mdf18', 'mdf25']);
    expect(['30', '3', '', 'esp + 2', '(esp) + 1'].map(chapaDaEspessura)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});

describe('chapa das portas, gavetas, fundos e tampos do criador', () => {
  it('o móvel novo nasce com a chapa da espessura de cada peça', () => {
    const f = balcao();
    expect([de(f, PORTA(f)).chapa, de(f, GAVETA(f)).chapa, de(f, 'cx_fundo').chapa, de(f, FUNDO_GAVETA(f)).chapa, de(f, 'cx_tampo').chapa])
      .toEqual(['mdf18', 'mdf18', 'mdf6', 'mdf6', 'mdf25']);
    expect(de(f, 'cx_latE').chapa).toBeUndefined(); // o corpo já é a própria chapa (`material: 'corpo'`)
  });

  it('a frente da fachada tem a espessura do corpo e usa a chapa do corpo', () => {
    const f = criarFamiliaCaixaria();
    expect(definirFrente(f.caixaria!, { id: 'p1', area: { id: 'a1', c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'porta' }, 1, 1)).toBeNull();
    sincronizarCaixaria(f);
    expect(de(f, 'cx_frente_p1')).toMatchObject({ espessura: 'esp', material: 'mat_porta', chapa: 'corpo' });
    expect(definirMaterialDaFrente(f, 'p1', 'mat_vidro')).toBeNull();
    expect(de(f, 'cx_frente_p1').chapa).toBeUndefined();
    expect(definirMaterialDaFrente(f, 'p1', 'comp_freijo')).toBeNull();
    expect(de(f, 'cx_frente_p1').chapa).toBe('corpo');
  });

  it('trocar a cor não troca a chapa, por nenhum caminho', () => {
    const f = balcao();
    const chapas = (): (string | undefined)[] => [PORTA(f), GAVETA(f), 'cx_fundo', 'cx_tampo'].map((id) => de(f, id).chapa);
    const antes = chapas();
    parametro(f, 'mat_porta').padrao = 'comp_freijo';
    atualizarChapasDoMaterial(f, 'mat_porta');
    expect(chapas()).toEqual(antes);
    for (const funcao of ['frente', 'fundo', 'tampo'] as const) expect(definirMaterialDaFuncao(f, funcao, 'comp_branco')).toBeNull();
    expect(chapas()).toEqual(antes);
    expect(definirMaterialDaPeca(f, PORTA(f), 'comp_grafite')).toBeNull();
    expect(definirMaterialDoCorpo(f, 'comp_carvalho')).toBeNull();
    expect(substituirMaterialNaFamilia(f, 'comp_branco', 'comp_sage')).toBeNull();
    expect(chapas()).toEqual(antes);
    expect(de(f, PORTA(f)).material).toBe('comp_grafite');
  });

  it('porta de vidro e tampo de pedra ficam fora das chapas, por função, por peça e pelo parâmetro', () => {
    const f = balcao();
    expect(definirMaterialDaFuncao(f, 'tampo', 'mat_granito_sao_gabriel')).toBeNull();
    expect(de(f, 'cx_tampo').chapa).toBeUndefined();
    expect(definirMaterialDaPeca(f, PORTA(f), 'mat_vidro_fume')).toBeNull();
    expect(de(f, PORTA(f)).chapa).toBeUndefined();
    expect(de(f, GAVETA(f)).chapa).toBe('mdf18');
    expect(definirMaterialDaPeca(f, PORTA(f), undefined)).toBeNull();
    expect(de(f, PORTA(f)).chapa).toBe('mdf18');

    parametro(f, 'mat_porta').padrao = 'mat_espelho_prata';
    atualizarChapasDoMaterial(f, 'mat_porta');
    expect([de(f, PORTA(f)).chapa, de(f, GAVETA(f)).chapa]).toEqual([undefined, undefined]);
    parametro(f, 'mat_porta').padrao = 'comp_branco';
    atualizarChapasDoMaterial(f, 'mat_porta');
    expect(de(f, PORTA(f)).chapa).toBe('mdf18');
  });

  it('basta um tipo do móvel ter porta de vidro para ela não entrar como MDF', () => {
    const f = balcao();
    expect(definirValorDeTipo(f, 'P600', 'mat_porta', 'mat_vidro')).toBeNull();
    atualizarChapasDoMaterial(f, 'mat_porta');
    expect(de(f, PORTA(f)).chapa).toBeUndefined();
    expect(de(f, 'cx_fundo').chapa).toBe('mdf6');
  });

  it('a chapa escolhida à mão vence sempre, até em peça de vidro', () => {
    const f = balcao();
    expect(definirChapaDaPeca(f, PORTA(f), 'mdp18')).toBeNull();
    expect(definirMaterialDaPeca(f, PORTA(f), 'mat_vidro')).toBeNull();
    expect(de(f, PORTA(f)).chapa).toBe('mdp18');
    expect(definirMaterialDaPeca(f, PORTA(f), 'comp_branco')).toBeNull();
    expect(definirChapaDaPeca(f, PORTA(f), undefined)).toBeNull();
    expect(de(f, PORTA(f)).chapa).toBe('mdf18');
  });

  it('a chapa acompanha a espessura: tampo e fundo de outra medida, e medida sem chapa no catálogo', () => {
    const f = balcao();
    expect(alterarEstruturaCaixaria(f, { fundo: { tipo: 'espesso', espessura: 15, recuo: 0 } })).toBeNull();
    expect(de(f, 'cx_fundo').chapa).toBe('mdf15');
    expect(definirTampoCaixaria(f, { espessura: 40, avancoFrente: 20, avancoFundo: 0, avancoEsq: 0, avancoDir: 0 })).toBeNull();
    expect(de(f, 'cx_tampo').chapa).toBeUndefined();
    const porta = PORTA(f);
    f.caixaria!.ajustes = { [porta]: { fixaExtensao: [null, 25, null] } };
    sincronizarCaixaria(f);
    expect(de(f, porta)).toMatchObject({ espessura: '25', chapa: 'mdf25' });
  });

  it('trocar um parâmetro que não é material não recompila', () => {
    const f = salvoAntes();
    const antes = structuredClone(f);
    atualizarChapasDoMaterial(f, 'L');
    atualizarChapasDoMaterial(f, 'corpo');
    expect(f).toEqual(antes);
  });
});

describe('móvel salvo antes', () => {
  it('abre igual, sem recompilar', () => {
    const f = salvoAntes();
    const projeto = { ...createEmptyProject(), componentFamilies: { [f.id]: f } };
    const aberto = migrateProject(JSON.parse(JSON.stringify(projeto)));
    expect(aberto.componentFamilies?.[f.id]).toEqual(JSON.parse(JSON.stringify(f)));
  });

  it('ganha as chapas na primeira edição que recompila', () => {
    const f = salvoAntes();
    expect(definirMaterialDaPeca(f, 'cx_latE', 'comp_carvalho')).toBeNull();
    expect([de(f, PORTA(f)).chapa, de(f, GAVETA(f)).chapa, de(f, 'cx_fundo').chapa, de(f, 'cx_tampo').chapa]).toEqual(['mdf18', 'mdf18', 'mdf6', 'mdf25']);
  });

  it('a peça desvinculada fica como está até ser revinculada', () => {
    const f = salvoAntes();
    const porta = PORTA(f);
    desvincularPecaCaixaria(f, porta);
    const antes = structuredClone(de(f, porta));
    sincronizarCaixaria(f);
    expect(de(f, porta)).toEqual(antes);
    expect(de(f, 'cx_fundo').chapa).toBe('mdf6');
    revincularPecaCaixaria(f, porta);
    expect(de(f, porta).chapa).toBe('mdf18');
  });

  it('móvel sem caixaria não muda sozinho: a chapa é escolhida peça por peça', () => {
    const f = salvoAntes();
    for (const p of f.pecas) p.id = p.id.replace(/^cx_/, 'px_');
    delete f.caixaria;
    const antes = structuredClone(f);
    atualizarChapasDoMaterial(f, 'mat_porta');
    expect(f).toEqual(antes);
    expect(definirChapaDaPeca(f, 'px_fundo', 'mdf6')).toBeNull();
    expect(f.caixaria).toBeUndefined();
    expect(de(f, 'px_fundo').chapa).toBe('mdf6');
    expect(de(f, PORTA(f)).chapa).toBeUndefined();
  });
});
