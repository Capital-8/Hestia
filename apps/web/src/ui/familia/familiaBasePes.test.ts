import { alterarEstruturaCaixaria, alturaPermitidaDoPe, CATALOGO_PADRAO, criarFamiliaCaixaria, definirMedidaFinal, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { avisoAlturaPes, comprimentoDaSapata, contagemDePes, itensDePesDoCatalogo, resumoDoPe } from './familiaBasePes.ts';
import { useFamilia } from './familiaStore.ts';

/* Painel "Base do módulo" (ficha M-C1c): valores LITERAIS. Caixaria padrão 800 x 560, altura de pés 120 mm. */

const estado = () => useFamilia.getState();
const familia = (): Familia => estado().familia();

beforeEach(() => { estado().novaFamilia(criarFamiliaCaixaria()); });

describe('painel Base do módulo: edição com um passo de desfazer', () => {
  it('pés com altura 120 e lado 60 viram um passo; desfazer volta ao rodapé nenhum', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120, pesLado: 60 } }))).toBeNull();
    expect(familia().caixaria?.rodape).toEqual({ tipo: 'pes', altura: 120, recuo: 50, pesLado: 60 });
    expect(estado().desfazer()).toBe(true);
    expect(familia().caixaria?.rodape).toEqual({ tipo: 'nenhum', altura: 0, recuo: 50 });
  });

  it('altura -5 é recusada: devolve o motivo e nada muda', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { altura: -5 } }))).toBe('altura do rodapé inválida');
    expect(familia().caixaria?.rodape).toEqual({ tipo: 'nenhum', altura: 0, recuo: 50 });
  });
});

describe('avisoAlturaPes', () => {
  it('sem aviso em 100 e em 150', () => {
    expect(avisoAlturaPes(100)).toBeNull();
    expect(avisoAlturaPes(150)).toBeNull();
  });
  it('aviso com o texto exato fora da faixa de 100 a 150 mm', () => {
    expect(avisoAlturaPes(99)).toBe('fora da faixa regulável de 100 a 150 mm');
    expect(avisoAlturaPes(151)).toBe('fora da faixa regulável de 100 a 150 mm');
  });
});

describe('contagemDePes', () => {
  it('800 x 560 com pés: 4 pés', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120 } }))).toBeNull();
    expect(contagemDePes(familia())).toBe(4);
  });
  it('após P = 600: 6 pés', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'pes', altura: 120 } }))).toBeNull();
    expect(estado().executar('Medidas finais', (f) => definirMedidaFinal(f, 'P', 600))).toBeNull();
    expect(contagemDePes(familia())).toBe(6);
  });
  it('sem rodape pes: 0 pés', () => {
    expect(contagemDePes(familia())).toBe(0);
  });
  it('roldana 800 x 560: 4 pés', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'roldana', altura: 75 } }))).toBeNull();
    expect(contagemDePes(familia())).toBe(4);
  });
  it('roldana após P = 600: 6 pés', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'roldana', altura: 75 } }))).toBeNull();
    expect(estado().executar('Medidas finais', (f) => definirMedidaFinal(f, 'P', 600))).toBeNull();
    expect(contagemDePes(familia())).toBe(6);
  });
});

describe('comprimentoDaSapata', () => {
  it('sapata no sentido largura: comprimento L = 800', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'sapata', altura: 100 } }))).toBeNull();
    expect(comprimentoDaSapata(familia())).toBe(800);
  });
  it('sapata no sentido profundidade: P − recuo = 560 − 50 = 510', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'sapata', altura: 100, sapataSentido: 'profundidade' } }))).toBeNull();
    expect(comprimentoDaSapata(familia())).toBe(510);
  });
  it('sentido profundidade com P final 600: 600 − 50 = 550', () => {
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'sapata', altura: 100, sapataSentido: 'profundidade' } }))).toBeNull();
    expect(estado().executar('Medidas finais', (f) => definirMedidaFinal(f, 'P', 600))).toBeNull();
    expect(comprimentoDaSapata(familia())).toBe(550);
  });
  it('rodape nenhum: null', () => {
    expect(comprimentoDaSapata(familia())).toBeNull();
  });
});

describe('itensDePesDoCatalogo', () => {
  it('roldana: só os pés com roldana no id, na ordem do catálogo', () => {
    expect(itensDePesDoCatalogo(CATALOGO_PADRAO, 'roldana').map((it) => it.id)).toEqual(['pe_roldana_75', 'pe_roldana_100_freio']);
  });
  it('pes: os pés pe_ sem roldana; o pé regulável antigo (id pe) fica fora', () => {
    expect(itensDePesDoCatalogo(CATALOGO_PADRAO, 'pes').map((it) => it.id)).toEqual([
      'pe_armario_100', 'pe_armario_regulavel_100_150', 'pe_armario_regulavel_150_200', 'pe_nivelador_metal',
    ]);
  });
});

describe('resumoDoPe', () => {
  it('faixa e carga por pé', () => {
    expect(resumoDoPe({ alturaMin: 100, alturaMax: 150, cargaKg: 50 }, 4)).toBe('Altura: 100–150 mm · Carga: 50 kg por pé');
  });
  it('faixa de um só valor aparece como está (75–75)', () => {
    expect(resumoDoPe({ alturaMin: 75, alturaMax: 75, cargaKg: 35 }, 4)).toBe('Altura: 75–75 mm · Carga: 35 kg por pé');
  });
  it('item sem faixa nem carga: null', () => {
    expect(resumoDoPe({}, 4)).toBeNull();
  });
});

describe('rodapé roldana com modelo do catálogo: um passo de desfazer', () => {
  it('altura ajustada pela faixa do modelo (100 a 100) e desfazer volta ao rodapé nenhum', () => {
    const item = CATALOGO_PADRAO.ferragens.find((it) => it.id === 'pe_roldana_100_freio');
    expect(item).toBeDefined();
    const altura = alturaPermitidaDoPe(item!, 75);
    expect(estado().executar('Base do módulo', (f) => alterarEstruturaCaixaria(f, { rodape: { tipo: 'roldana', altura, pesModelo: 'pe_roldana_100_freio' } }))).toBeNull();
    expect(familia().caixaria?.rodape.altura).toBe(100);
    expect(estado().desfazer()).toBe(true);
    expect(familia().caixaria?.rodape).toEqual({ tipo: 'nenhum', altura: 0, recuo: 50 });
  });
});
