import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GERADORES_MOVEIS, reunirItem, separarItem, type Familia } from '@hestia/model';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FamiliaFaixa } from './FamiliaFaixa.tsx';
import { PainelParteMovel } from './FamiliaPainelParte.tsx';
import { PainelContexto } from './FamiliaPainelContexto.tsx';
import { calcularPartes, indicesDaParte, nomeDaParte, partesDaAba } from './partesMovel.ts';
import { tratarSobrevooParte, tratarSondaParte } from './parteSonda.ts';
import { pontoDePartida } from './criadorMoveis.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';
import { t } from '../../editor/i18n.ts';

/*
 * Criador fácil (itens 2 a 5): faixa só com o que o tipo tem, clique na parte (todos os pés), painel só com o que afeta a
 * parte, "editar só este" (reversível), "converter para editável" e o nome ao passar o mouse.
 */

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});
const reactReal = createRequire(import.meta.url)('react') as typeof React;
const original = reactReal.useSyncExternalStore;
beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => original(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
});
afterAll(() => { reactReal.useSyncExternalStore = original; });

const gerador = (id: string): Familia => structuredClone(GERADORES_MOVEIS.find((f) => f.id === id)!);
function abrir(f: Familia): void {
  const s = useFamilia.getState();
  s.novaFamilia(f);
  s.set({ dialogo: null, camadaAtiva: 'caixa' });
}
const partesAgora = () => {
  const r = resolucaoCorrente();
  return { r, p: calcularPartes(useFamilia.getState().familia(), r.corpos ?? [], r.pecas) };
};
const textoDe = (el: React.ReactElement): string => renderToStaticMarkup(el);

beforeEach(() => { useFamilia.getState().set({ nivel: 'basico' }); });
afterEach(() => { useFamilia.getState().selecionarParteMovel(null); useFamilia.setState({ parteMovelHover: null }); });

describe('faixa por tipo (item 2)', () => {
  it('cadeira: só Assento, Encosto, Pernas e travessas (e Acabamento e Montagem), sem Caixa, Interior nem Fachada', () => {
    abrir(pontoDePartida('cadeira'));
    useFamilia.getState().selecionarCamada('parte_assento');
    const html = textoDe(createElement(FamiliaFaixa));
    for (const nome of ['Assento', 'Encosto', 'Pernas e travessas', 'Acabamento', 'Montagem']) expect(html).toContain(`<span>${nome}</span>`);
    for (const nome of ['Caixa', 'Interior', 'Fachada', 'Braços', 'Tampo']) expect(html).not.toContain(`<span>${nome}</span>`);
  });

  it('mesa: Tampo, Pés e Travessas; cama: Estrutura, Cabeceira, Pés e Colchão e travesseiros; sofá: Assento, Encosto, Braços, Pés', () => {
    const casos: Array<[string, string[]]> = [
      ['mesa', ['Tampo', 'Pés', 'Travessas']],
      ['cama', ['Estrutura', 'Cabeceira', 'Pés', 'Colchão e travesseiros']],
      ['sofa', ['Assento', 'Encosto', 'Braços', 'Pés']],
    ];
    for (const [tipo, abas] of casos) {
      abrir(pontoDePartida(tipo));
      useFamilia.getState().selecionarCamada(`parte_${abas[0] === 'Colchão e travesseiros' ? 'colchao' : 'pes'}` as never);
      const html = textoDe(createElement(FamiliaFaixa));
      for (const nome of abas) expect(html, `${tipo}: ${nome}`).toContain(`<span>${nome}</span>`);
      expect(html).not.toContain('<span>Caixa</span>');
    }
  });

  it('marcenaria continua com Caixa, Interior e Fachada', () => {
    abrir(pontoDePartida('armario'));
    useFamilia.getState().selecionarCamada('caixa');
    const html = textoDe(createElement(FamiliaFaixa));
    for (const nome of ['Caixa', 'Interior', 'Fachada']) expect(html).toContain(`<span>${nome}</span>`);
  });

  it('sem botão sem efeito: no Básico não há Formas nem Sistemas num móvel; o Avançado traz de volta', () => {
    abrir(pontoDePartida('sofa'));
    useFamilia.getState().selecionarCamada('parte_pes');
    const basico = textoDe(createElement(FamiliaFaixa));
    expect(basico).not.toContain('fam-sistemas');
    expect(basico).not.toContain('fam-ferrs-grupo');
    useFamilia.getState().set({ nivel: 'avancado' });
    const avancado = textoDe(createElement(FamiliaFaixa));
    expect(avancado).toContain('fam-sistemas');
    expect(avancado).toContain('fam-ferrs-grupo');
  });
});

describe('clicar na parte e editar a parte (itens 3 e 4)', () => {
  it('clicar num pé do sofá seleciona TODOS os pés e leva a faixa para a aba Pés', () => {
    abrir(gerador('fam_gerador_sofa'));
    useFamilia.getState().set({ camadaAtiva: 'parte_assento' });
    useFamilia.getState().novaFamilia({ ...gerador('fam_gerador_sofa'), criadorTipo: 'sofa' });
    useFamilia.getState().set({ dialogo: null });
    const { r, p } = partesAgora();
    const indicePe = (r.corpos ?? []).findIndex((c) => c.id === 'peP2');
    expect(indicePe).toBeGreaterThanOrEqual(0);
    const tratou = tratarSondaParte({ indicePeca: null, distanciaPeca: null, indiceCorpo: indicePe, distanciaCorpo: 1, espaco: null, fachada: null, somar: false, alt: false, clientX: 0, clientY: 0 }, p.partes, r.corpos ?? [], r.pecas);
    expect(tratou).toBe(true);
    const s = useFamilia.getState();
    expect(s.parteMovelSel).toBe('pe');
    expect(s.itemParteSel).toEqual({ tipo: 'corpo', id: 'peP2' });
    expect(s.camadaAtiva).toBe('parte_pes');
    const idx = indicesDaParte(p.partes.find((x) => x.id === 'pe'), r.corpos ?? [], r.pecas);
    expect(idx.corpos.length).toBe(4);
  });

  it('o painel da parte mostra só o que afeta os pés da cadeira', () => {
    abrir({ ...gerador('fam_gerador_cadeira'), criadorTipo: 'cadeira' });
    useFamilia.getState().selecionarParteMovel('pe', null);
    useFamilia.getState().set({ camadaAtiva: 'parte_pes_travessas' });
    const html = textoDe(createElement(PainelParteMovel, { camada: 'parte_pes_travessas' }));
    expect(html).toContain('data-testid="painel-parte"');
    expect(html).toContain('Material da estrutura (pernas)');
    expect(html).toContain('Altura do assento');
    expect(html).not.toContain('Fofura do estofado');
    expect(html).not.toContain('Estofado (tecido ou couro)');
    expect(html).toContain('Editar só este');
  });

  it('o painel de contexto troca para a parte clicada e volta quando nada está selecionado', () => {
    abrir({ ...gerador('fam_gerador_mesa'), criadorTipo: 'mesa' });
    useFamilia.getState().selecionarParteMovel('tampo', null);
    expect(textoDe(createElement(PainelContexto))).toContain('Parte do móvel');
    useFamilia.getState().selecionarParteMovel(null);
    expect(textoDe(createElement(PainelContexto))).not.toContain('Parte do móvel');
  });

  it('"Editar só este" separa o item (um passo de desfazer) e "Voltar ao grupo" desfaz', () => {
    abrir({ ...gerador('fam_gerador_banqueta'), criadorTipo: 'banqueta' });
    const antes = structuredClone(useFamilia.getState().familia());
    const { p } = partesAgora();
    expect(p.partes.find((x) => x.id === 'pe')!.itens.length).toBe(4);
    const html = textoDe(createElement(PainelParteMovel, { camada: 'parte_pes_travessas' }));
    expect(html).toContain('par-editar-so-este');
    const s = useFamilia.getState();
    expect(s.executar('Editar só este', (f) => separarItem(f, 'corpo', 'pernaR1'))).toBeNull();
    const parte = partesAgora().p;
    expect(parte.partes.map((x) => x.id)).toContain('solo:pernaR1');
    expect(parte.partes.find((x) => x.id === 'pe')!.itens.length).toBe(3);
    // um passo de desfazer devolve tudo
    useFamilia.getState().desfazer();
    expect(useFamilia.getState().familia()).toEqual(antes);
    // voltar ao grupo também é um passo e reconstrói o conjunto
    useFamilia.getState().refazer();
    expect(useFamilia.getState().executar('Voltar ao grupo', (f) => reunirItem(f, 'corpo', 'pernaR1'))).toBeNull();
    expect(useFamilia.getState().familia()).toEqual(antes);
  });

  it('parte sem parâmetro nenhum oferece "Converter para editável"', () => {
    const f = pontoDePartida('cabeceira');
    f.corpos = [{ id: 'fixo', nome: 'Pé fixo', papel: 'corpo', forma: { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: '50', altura: '50' }, comprimento: '300' }, quadro: { origem: ['0', '0', '0'] } }];
    f.criadorTipo = 'mesa';
    abrir(f);
    useFamilia.getState().selecionarParteMovel('pe', null);
    const html = textoDe(createElement(PainelParteMovel, { camada: 'parte_pes' }));
    expect(html).toContain('Converter para editável');
    expect(html).toContain('par-converter');
  });
});

describe('nome e realce ao passar o mouse (item 5)', () => {
  it('guarda a parte e o nome (com a quantidade) e limpa ao sair', () => {
    abrir({ ...gerador('fam_gerador_sofa'), criadorTipo: 'sofa' });
    const { r, p } = partesAgora();
    const i = (r.corpos ?? []).findIndex((c) => c.id === 'bracoE');
    tratarSobrevooParte({ indiceCorpo: i, indicePeca: null, clientX: 150, clientY: 90 }, p.partes, r.corpos ?? [], r.pecas, { left: 100, top: 50 }, (k, a) => t('pt', k, a));
    const h = useFamilia.getState().parteMovelHover!;
    expect(h.parteId).toBe('braco');
    expect(h.nome).toBe('Braços · 6 itens');
    expect([h.x, h.y]).toEqual([50, 40]);
    tratarSobrevooParte(null, p.partes, r.corpos ?? [], r.pecas, { left: 0, top: 0 }, (k, a) => t('pt', k, a));
    expect(useFamilia.getState().parteMovelHover).toBeNull();
  });

  it('o nome da parte vem do dicionário e a aba lista as partes dela', () => {
    abrir({ ...gerador('fam_gerador_cama'), criadorTipo: 'cama' });
    const { p } = partesAgora();
    const colchao = partesDaAba(p.partes, 'colchao').map((x) => nomeDaParte(x, (k, a) => t('pt', k, a)));
    expect(colchao).toEqual(['Colchão', 'Travesseiros']);
  });
});
