import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GERADORES_MOVEIS, reunirItem, separarItem, type Familia } from '@hestia/model';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { t } from '../../editor/i18n.ts';
import { PainelParteMovel } from './FamiliaPainelParte.tsx';
import { pontoDePartida } from './criadorMoveis.ts';
import { calcularPartes, indicesDaParte } from './partesMovel.ts';
import { tratarSobrevooParte, tratarSondaParte } from './parteSonda.ts';
import { tratarSonda3D } from './familia3dSonda.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

/*
 * Cama, sofá, mesa e armário (itens 3 a 5 do criador fácil): clicar numa parte seleciona o grupo, o painel mostra só o que
 * afeta a parte, "Editar só este" aparece no grupo e o mouse realça e nomeia a parte — inclusive na marcenaria.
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
  s.set({ dialogo: null, camadaAtiva: 'caixa', alvoSelecao: 'peca' });
}
const partesAgora = () => {
  const r = resolucaoCorrente();
  return { r, p: calcularPartes(useFamilia.getState().familia(), r.corpos ?? [], r.pecas) };
};
const textoDe = (el: React.ReactElement): string => renderToStaticMarkup(el);

beforeEach(() => { useFamilia.getState().set({ nivel: 'basico' }); });
afterEach(() => { useFamilia.getState().selecionarParteMovel(null); useFamilia.setState({ parteMovelHover: null }); });

describe('cama, sofá, mesa e armário: clique na parte e painel (itens 3 e 4)', () => {
  it('cama: clicar na cabeceira seleciona a parte e o painel mostra só o que afeta a cabeceira', () => {
    abrir({ ...gerador('fam_gerador_cama'), criadorTipo: 'cama' });
    const { r, p } = partesAgora();
    const indice = (r.corpos ?? []).findIndex((c) => c.id === 'cabeceiraEstofada');
    expect(indice).toBeGreaterThanOrEqual(0);
    const tratou = tratarSondaParte(
      { indicePeca: null, distanciaPeca: 0.1, indiceCorpo: indice, distanciaCorpo: 1, espaco: null, fachada: null, somar: false, alt: false, clientX: 0, clientY: 0 },
      p.partes, r.corpos ?? [], r.pecas,
    );
    expect(tratou).toBe(true);
    const s = useFamilia.getState();
    expect(s.parteMovelSel).toBe('cabeceira');
    expect(s.itemParteSel).toEqual({ tipo: 'corpo', id: 'cabeceiraEstofada' });
    expect(s.camadaAtiva).toBe('parte_cabeceira');
    const html = textoDe(createElement(PainelParteMovel, { camada: 'parte_cabeceira' }));
    expect(html).toContain('Inclinação da cabeceira');
    expect(html).toContain('Raio das quinas');
    expect(html).toContain('Editar só este');
    expect(html).not.toContain('Altura dos pés');
    expect(html).not.toContain('Altura da base');
  });

  it('cama: clicar num pé seleciona todos os pés e o painel do grupo oferece "Editar só este"', () => {
    abrir({ ...gerador('fam_gerador_cama'), criadorTipo: 'cama' });
    const { r, p } = partesAgora();
    const indice = (r.corpos ?? []).findIndex((c) => c.id === 'peP2');
    expect(tratarSondaParte(
      { indicePeca: null, distanciaPeca: null, indiceCorpo: indice, distanciaCorpo: 1, espaco: null, fachada: null, somar: false, alt: false, clientX: 0, clientY: 0 },
      p.partes, r.corpos ?? [], r.pecas,
    )).toBe(true);
    expect(useFamilia.getState().parteMovelSel).toBe('pe');
    expect(indicesDaParte(p.partes.find((x) => x.id === 'pe'), r.corpos ?? [], r.pecas).corpos).toHaveLength(4);
    const html = textoDe(createElement(PainelParteMovel, { camada: 'parte_pes' }));
    expect(html).toContain('Altura dos pés');
    expect(html).toContain('Editar só este');
    expect(html).not.toContain('Fofura do estofado');
  });

  it('sofá: clicar no braço seleciona os braços e o painel não mostra o que é do encosto', () => {
    abrir({ ...gerador('fam_gerador_sofa'), criadorTipo: 'sofa' });
    const { r, p } = partesAgora();
    const indice = (r.corpos ?? []).findIndex((c) => c.id === 'coximBracoE');
    expect(indice).toBeGreaterThanOrEqual(0);
    expect(tratarSondaParte(
      { indicePeca: null, distanciaPeca: null, indiceCorpo: indice, distanciaCorpo: 1, espaco: null, fachada: null, somar: false, alt: false, clientX: 0, clientY: 0 },
      p.partes, r.corpos ?? [], r.pecas,
    )).toBe(true);
    const s = useFamilia.getState();
    expect(s.parteMovelSel).toBe('braco');
    expect(s.camadaAtiva).toBe('parte_bracos');
    expect(indicesDaParte(p.partes.find((x) => x.id === 'braco'), r.corpos ?? [], r.pecas).corpos).toHaveLength(6);
    const html = textoDe(createElement(PainelParteMovel, { camada: 'parte_bracos' }));
    expect(html).toContain('data-testid="par-param-braco"');
    expect(html).toContain('Editar só este');
    expect(html).not.toContain('Inclinação do encosto');
    expect(html).not.toContain('Fofura do estofado');
  });

  it('mesa: clicar no tampo mostra o tampo, e clicar numa perna seleciona todas as pernas', () => {
    abrir({ ...gerador('fam_gerador_mesa'), criadorTipo: 'mesa' });
    const { r: r1, p: p1 } = partesAgora();
    const iTampo = (r1.corpos ?? []).findIndex((c) => c.id === 'tampoRetCorpo');
    expect(tratarSondaParte(
      { indicePeca: null, distanciaPeca: null, indiceCorpo: iTampo, distanciaCorpo: 1, espaco: null, fachada: null, somar: false, alt: false, clientX: 0, clientY: 0 },
      p1.partes, r1.corpos ?? [], r1.pecas,
    )).toBe(true);
    expect(useFamilia.getState().parteMovelSel).toBe('tampo');
    expect(useFamilia.getState().camadaAtiva).toBe('parte_tampo');
    const htmlTampo = textoDe(createElement(PainelParteMovel, { camada: 'parte_tampo' }));
    expect(htmlTampo).toContain('Tampo (madeira)');
    expect(htmlTampo).not.toContain('Perfil da perna');
    expect(htmlTampo).not.toContain('Altura da saia');
    expect(htmlTampo).toContain('Editar só este');

    const iPe = (r1.corpos ?? []).findIndex((c) => c.id === 'pernaConica1');
    expect(tratarSondaParte(
      { indicePeca: null, distanciaPeca: null, indiceCorpo: iPe, distanciaCorpo: 1, espaco: null, fachada: null, somar: false, alt: false, clientX: 0, clientY: 0 },
      p1.partes, r1.corpos ?? [], r1.pecas,
    )).toBe(true);
    expect(useFamilia.getState().parteMovelSel).toBe('pe');
    expect(useFamilia.getState().camadaAtiva).toBe('parte_pes');
    expect(indicesDaParte(p1.partes.find((x) => x.id === 'pe'), r1.corpos ?? [], r1.pecas).corpos).toHaveLength(8);
    const htmlPe = textoDe(createElement(PainelParteMovel, { camada: 'parte_pes' }));
    expect(htmlPe).toContain('Perfil da perna');
    expect(htmlPe).toContain('Editar só este');
    expect(htmlPe).not.toContain('Tampo (madeira)');
  });

  it('armário: o clique na porta não é tratado por grupo; a decisão da marcenaria seleciona a peça, e o grupo segue no painel da parte', () => {
    abrir(pontoDePartida('armario'));
    const { r, p } = partesAgora();
    const indice = r.pecas.findIndex((x) => x.id === 'cx_porta_raiz_1');
    const sonda = { indicePeca: indice, distanciaPeca: 1, indiceCorpo: null, distanciaCorpo: null, espaco: null, fachada: null, somar: false, alt: false, clientX: 0, clientY: 0 };
    expect(indice).toBeGreaterThanOrEqual(0);
    expect(tratarSondaParte(sonda, p.partes, r.corpos ?? [], r.pecas)).toBe(false);
    tratarSonda3D(sonda, r.pecas, r.env, (id, somar = false) => useFamilia.getState().selecionarPeca(id, somar), () => '');
    const s = useFamilia.getState();
    expect(s.sel).toBe('cx_porta_raiz_1');
    expect(s.parteMovelSel).toBeNull();
    s.selecionarParteMovel('porta', { tipo: 'peca', id: 'cx_porta_raiz_1' });
    const sp = useFamilia.getState();
    expect(sp.parteMovelSel).toBe('porta');
    expect(sp.itemParteSel).toEqual({ tipo: 'peca', id: 'cx_porta_raiz_1' });
    expect(indicesDaParte(p.partes.find((x) => x.id === 'porta'), r.corpos ?? [], r.pecas).pecas).toHaveLength(2);
    const html = textoDe(createElement(PainelParteMovel, { camada: 'caixa' }));
    expect(html).toContain('Portas (2)');
    expect(html).toContain('Largura');
    expect(html).toContain('Altura');
    expect(html).not.toContain('Profundidade');
    expect(html).toContain('Editar só este');
  });

  it('armário: "Editar só este" separa a porta, desfazer devolve e "Voltar ao grupo" recompõe a família', () => {
    abrir(pontoDePartida('armario'));
    const s = useFamilia.getState();
    const antes = structuredClone(s.familia());
    expect(s.executar('Editar só este', (f) => separarItem(f, 'peca', 'cx_porta_raiz_1'))).toBeNull();
    expect(partesAgora().p.partes.some((x) => x.id === 'solo:cx_porta_raiz_1')).toBe(true);
    s.desfazer();
    expect(useFamilia.getState().familia()).toEqual(antes);
    useFamilia.getState().refazer();
    expect(useFamilia.getState().executar('Voltar ao grupo', (f) => reunirItem(f, 'peca', 'cx_porta_raiz_1'))).toBeNull();
    expect(useFamilia.getState().familia()).toEqual(antes);
  });
});

describe('realce e nome ao passar o mouse nos quatro tipos, inclusive marcenaria (item 5)', () => {
  it('armário: passar o mouse na porta nomeia o grupo e usa o índice da peça', () => {
    abrir(pontoDePartida('armario'));
    const { r, p } = partesAgora();
    const indice = r.pecas.findIndex((x) => x.id === 'cx_porta_raiz_1');
    tratarSobrevooParte({ indiceCorpo: null, indicePeca: indice, clientX: 150, clientY: 90 }, p.partes, r.corpos ?? [], r.pecas, { left: 100, top: 50 }, (k, a) => t('pt', k, a));
    const h = useFamilia.getState().parteMovelHover!;
    expect(h.parteId).toBe('porta');
    expect(h.nome).toBe('Portas · 2 itens');
    expect([h.x, h.y]).toEqual([50, 40]);
    expect(indicesDaParte(p.partes.find((x) => x.id === 'porta'), r.corpos ?? [], r.pecas).pecas).toHaveLength(2);
  });

  it('cama, sofá e mesa: o mouse guarda a parte e o nome do grupo', () => {
    const casos: Array<[string, string, string, string]> = [
      ['fam_gerador_cama', 'cama', 'cabeceiraEstofada', 'cabeceira'],
      ['fam_gerador_sofa', 'sofa', 'bracoE', 'braco'],
      ['fam_gerador_mesa', 'mesa', 'tampoRetCorpo', 'tampo'],
    ];
    for (const [id, tipo, corpo, parteId] of casos) {
      abrir({ ...gerador(id), criadorTipo: tipo });
      const { r, p } = partesAgora();
      const indice = (r.corpos ?? []).findIndex((c) => c.id === corpo);
      tratarSobrevooParte({ indiceCorpo: indice, indicePeca: null, clientX: 120, clientY: 70 }, p.partes, r.corpos ?? [], r.pecas, { left: 20, top: 10 }, (k, a) => t('pt', k, a));
      expect(useFamilia.getState().parteMovelHover?.parteId, tipo).toBe(parteId);
    }
  });
});
