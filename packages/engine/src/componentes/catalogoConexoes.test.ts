import { describe, expect, it } from 'vitest';
import {
  avaliarPecaNoCatalogo,
  CATALOGO_DAS_SERIES,
  catalogoDaSerie,
  comporPecaNoCatalogo,
  motivoDaPecaEmTexto,
  type CatalogoDaSerie,
} from './catalogoConexoes.ts';
import { TIPOS_TUBULACAO } from './tiposTubulacao.ts';

/* Catálogo de conexões por série (ficha catálogo): peça única, combinação e motivo estruturado com o nome da peça. */

const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const cat = (serie: CatalogoDaSerie) => serie;

describe('dados do catálogo', () => {
  it('toda peça declarada só usa bitolas que o tipo da série permite', () => {
    for (const tipo of TIPOS_TUBULACAO) {
      const catalogo = catalogoDaSerie(tipo.regras.tubo);
      if (!catalogo || tipo.bitolas === null) continue;
      for (const [peca, def] of Object.entries(catalogo.pecas)) {
        if (!def || def.bitolas === null) continue;
        for (const b of def.bitolas) expect(tipo.bitolas, `${tipo.id}.${peca}`).toContain(b);
      }
    }
  });

  it('a série de esgoto vende tê até DN 200, não em DN 250; a redução 100 x 50 existe', () => {
    const catalogo = catalogoDaSerie(ESGOTO)!;
    expect(avaliarPecaNoCatalogo(catalogo, 'te', [200, 200, 200])).toEqual({ status: 'ok' });
    expect(avaliarPecaNoCatalogo(catalogo, 'reducao', [100, 50])).toEqual({ status: 'ok' });
    const r = avaliarPecaNoCatalogo(catalogo, 'te', [250, 250, 250]);
    expect(r.status).toBe('sem_peca');
    if (r.status === 'sem_peca') {
      expect(r.motivo).toMatchObject({ codigo: 'bitola_fora_da_serie', peca: 'te', dn: 250 });
      expect(r.motivo.nome).toBe('tê DN 250');
      expect(r.motivo.bitolas).toEqual([50, 75, 100, 150, 200]);
    }
  });

  it('série sem catálogo ou peça não declarada não restringe (família acrescentada ao tipo continua valendo)', () => {
    expect(avaliarPecaNoCatalogo(undefined, 'te', [9999])).toEqual({ status: 'ok' });
    expect(avaliarPecaNoCatalogo(cat({ serie: 'x', pecas: {} }), 'luva', [9999])).toEqual({ status: 'ok' });
  });
});

describe('motivo estruturado', () => {
  it('peça que a série declara não vender: peca_inexistente com o nome', () => {
    const catalogo = cat({ serie: 'série de teste', pecas: { te: { bitolas: null, disponivel: false } } });
    const r = avaliarPecaNoCatalogo(catalogo, 'te', [100, 100, 100]);
    expect(r.status).toBe('sem_peca');
    if (r.status === 'sem_peca') {
      expect(r.motivo).toMatchObject({ codigo: 'peca_inexistente', peca: 'te', serie: 'série de teste' });
      expect(r.motivo.nome).toBe('tê DN 100');
    }
  });

  it('ângulo não vendido: angulo_nao_vendido com o ângulo e os vendidos', () => {
    const catalogo = cat({ serie: 'série de teste', pecas: { curva90: { bitolas: [100], angulos: [90] } } });
    const r = avaliarPecaNoCatalogo(catalogo, 'curva90', [100], 45);
    expect(r.status).toBe('sem_peca');
    if (r.status === 'sem_peca') expect(r.motivo).toMatchObject({ codigo: 'angulo_nao_vendido', peca: 'curva90', angulo: 45, angulos: [90] });
  });

  it('o texto do motivo nomeia a peça que faltou e a série', () => {
    const r = avaliarPecaNoCatalogo(catalogoDaSerie(ESGOTO), 'curva90', [250], 90);
    if (r.status !== 'sem_peca') throw new Error('esperava sem_peca');
    expect(motivoDaPecaEmTexto(r.motivo)).toBe(
      'A série esgoto PVC não vende joelho ou curva de 90° DN 250. Bitolas vendidas: 40, 50, 75, 100, 150, 200. O encontro fica sem essa conexão.',
    );
  });
});

describe('combinação possível', () => {
  it('tê com ramal menor: tê da corrida + redução do ramal', () => {
    const composicao = comporPecaNoCatalogo(catalogoDaSerie(ESGOTO), 'te', [100, 100, 50]);
    expect(composicao).toEqual([
      { peca: 'te', dn: 100 },
      { peca: 'reducao', dn: 100, dn2: 50 },
    ]);
    const r = avaliarPecaNoCatalogo(catalogoDaSerie(ESGOTO), 'te', [100, 100, 50]);
    expect(r.status).toBe('composicao');
    if (r.status === 'composicao') expect(r.motivo).toContain('tê DN 100 + redução DN 100 x 50');
  });

  it('redução que a série não vende inteira: cadeia de duas reduções', () => {
    const r = avaliarPecaNoCatalogo(catalogoDaSerie('fam_tubo_pluvial'), 'reducao', [150, 50]);
    expect(r.status).toBe('composicao');
    if (r.status === 'composicao') {
      expect(r.pecas).toEqual([
        { peca: 'reducao', dn: 150, dn2: 100 },
        { peca: 'reducao', dn: 100, dn2: 50 },
      ]);
      expect(r.motivo).toContain('redução DN 150 x 100 + redução DN 100 x 50');
    }
  });

  it('redução sem caminho na série: motivo com os pares vendidos', () => {
    const catalogo = cat({ serie: 'série de teste', pecas: { reducao: { bitolas: null, pares: [[75, 50]] } } });
    const r = avaliarPecaNoCatalogo(catalogo, 'reducao', [200, 25]);
    expect(r.status).toBe('sem_peca');
    if (r.status === 'sem_peca') expect(r.motivo).toMatchObject({ codigo: 'bitola_fora_da_serie', peca: 'reducao', dn: 200, dn2: 25, pares: [[75, 50]] });
  });
});

describe('integridade das séries', () => {
  it('as séries com família de tubo têm um catálogo com nome e peças', () => {
    for (const [tubo, catalogo] of Object.entries(CATALOGO_DAS_SERIES)) {
      expect(catalogo.serie, tubo).not.toBe('');
      expect(Object.keys(catalogo.pecas).length, tubo).toBeGreaterThan(0);
    }
  });
});
