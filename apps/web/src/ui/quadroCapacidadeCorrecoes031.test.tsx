import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  ProjectStore,
  capacidadeFisicaDoQuadro,
  createEmptyProject,
  dimensoesMontagemDoQuadro,
  familiaDaBiblioteca,
  makeWall,
  problemasDoInteriorQuadro,
  validarMontagemQuadro,
  type Component,
  type Familia,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, t, useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { ComponentePropriedadesQuadro } from './ComponentePropriedadesQuadro.tsx';
import { aplicarValorDeParametro } from './componentPropAcoes.ts';
import { inserirModuloNoPrimeiroLivre } from './quadroMontagemAcoes.ts';
import {
  cancelarInsercaoBloco,
  confirmarInsercaoBloco,
  iniciarInsercaoBloco,
  moverInsercaoBloco,
} from './viewport/inserirBloco.ts';

/*
 * Ficha elet-fix-quadro-capacidade (0.3.1): seleção do tamanho no painel (caixa + trilhos + capacidade), inserção de
 * 12 módulos no quadro de 24 DIN e mensagens de inserção neutras nos sete idiomas.
 */

function quadroInserido(): { store: ProjectStore; familia: Familia } {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) ?? FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  const store = new ProjectStore(p);
  store.exec({
    type: 'addComponent',
    component: {
      id: 'qd', kind: 'component', familyId: ID_QUADRO_ELETRICO, typeId: null, levelId: 'lv_0',
      x: 2, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    },
  });
  return { store, familia };
}

describe('painel do quadro: seletor de tamanho acompanha caixa, trilhos e capacidade', () => {
  it('24 DIN no painel mostra 24 posições em 2 fileiras de 12 e reserva 12 módulos completos (antes 1×12)', () => {
    const { store, familia } = quadroInserido();
    expect(aplicarValorDeParametro(store, ['qd'], 'modulosDIN', 24)).toEqual({ ok: true });
    const c = store.project.elements.qd as Component;
    expect(c.values).toMatchObject({ modulosDIN: 24, L: 346, A: 436, P: 108, posicoes: 24 });
    expect(c.trilhosQuadro).toHaveLength(2);
    expect(c.trilhosQuadro!.map((x) => x.comprimentoModulos)).toEqual([12, 12]);
    expect(capacidadeFisicaDoQuadro(dimensoesMontagemDoQuadro(store.project, c))).toBe(24);
    expect(problemasDoInteriorQuadro(store.project, c)).toEqual([]);
    expect(validarMontagemQuadro(store.project, c).filter((x) => x.severidade === 'erro')).toEqual([]);

    editor.load(store.project, 'quadro-capacidade.hestia.json');
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesQuadro, { familia, components: [c] }));
    expect(html).toContain('Capacidade física: 24 posição(ões) DIN · 2 fileira(s) de 12 posição(ões)');
    expect(html).not.toContain('trilho 1 não cabe');
    expect(html).not.toContain('Capacidade física: 15 posição(ões)');
  });

  it('os 12 módulos pedidos entram no quadro de 24 DIN (antes só 5 entravam)', () => {
    const { store } = quadroInserido();
    expect(aplicarValorDeParametro(store, ['qd'], 'modulosDIN', 24)).toEqual({ ok: true });
    const catalogo = ['geral', 'dr-4p', 'dr-2p', 'dps-2p', ...Array.from({ length: 8 }, () => 'disjuntor-1p')];
    for (const item of catalogo) expect(inserirModuloNoPrimeiroLivre(store, 'qd', item).ok, item).toBe(true);
    const c = store.project.elements.qd as Component;
    expect(c.modulos).toHaveLength(12);
    expect(new Set(c.modulos!.map((m) => m.trilho))).toEqual(new Set([1, 2]));
    expect(validarMontagemQuadro(store.project, c).filter((x) => x.severidade === 'erro')).toEqual([]);
  });
});

describe('mensagens de inserção neutras (sem concordância de gênero) nos sete idiomas', () => {
  beforeEach(() => cancelarInsercaoBloco());

  it('Lâmpada e Arandela de parede aparecem como "Inserção: <nome>" em todos os idiomas', () => {
    const store = new ProjectStore(createEmptyProject('mensagens'));
    const levelId = store.project.levels[0]!.id;
    store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId, a: { x: 0, y: 2 }, b: { x: 4, y: 2 } }) });
    useUi.setState({ levelId, selection: [], view: '3d' });
    const casos = [
      { id: 'fam_lampada', nome: 'Lâmpada' },
      { id: 'fam_luz_arandela', nome: 'Arandela de parede (com luz)' },
    ] as const;
    const proibido = /\b(inserido|inserida|insertado|insertada|inserted|inséré|insérée|inserito|inserita|eingefügt|wstawiony|wstawiona)\b/i;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      useI18n.setState({ lang });
      expect((I18N[lang] as Record<string, string>).m44_insercao_feita, lang).toContain('{nome}');
      for (const caso of casos) {
        cancelarInsercaoBloco();
        expect(iniciarInsercaoBloco(caso.id, 'clique', store), `${lang}/${caso.id}`).toBe(true);
        if (caso.id === 'fam_luz_arandela') {
          moverInsercaoBloco({ x: 2, y: 1.7 }, { semEncaixe: false, cameraPos: { x: 2, y: -1 } });
        } else {
          moverInsercaoBloco({ x: 2, y: 1 }, { semEncaixe: true });
        }
        expect(confirmarInsercaoBloco(false, store), `${lang}/${caso.id}`).not.toBeNull();
        const status = useUi.getState().status;
        // A lâmpada solta sem soquete por perto avisa antes da confirmação da inserção.
        const aviso = caso.id === 'fam_lampada' ? `${t(lang, 'mep_lampada_fora_soquete')} · ` : '';
        expect(status, `${lang}/${caso.id}`).toBe(`${aviso}${t(lang, 'm44_insercao_feita', { nome: caso.nome })}`);
        expect(status, `${lang}/${caso.id}`).not.toMatch(proibido);
      }
      expect(t(lang, 'mov_inserido_familia', { nome: 'Lâmpada' }), lang).not.toMatch(proibido);
    }
    useI18n.setState({ lang: 'pt' });
  });
});
