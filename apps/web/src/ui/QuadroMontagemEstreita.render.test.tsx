import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, ID_QUADRO_ELETRICO, type Component, type Familia } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useI18n } from '../editor/i18n.ts';
import { ComponentePropriedadesQuadro } from './ComponentePropriedadesQuadro.tsx';

/*
 * Painel do quadro em largura estreita (280 px) e janela de montagem em tela pequena: o CSS garante quebra de linha,
 * sem cortar texto, e as três colunas da janela empilhadas.
 */

const painel = readFileSync(new URL('./quadroPropriedades.css', import.meta.url), 'utf8');
const janela = readFileSync(new URL('./quadroJanela/quadroJanela.css', import.meta.url), 'utf8');

describe('painel e janela do quadro em largura estreita', () => {
  it('o painel mostra o resumo e o botão sem cortar texto', () => {
    useI18n.setState({ lang: 'pt' });
    const p = createEmptyProject('pt');
    const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
    p.componentFamilies = { [familia.id]: familia };
    const componente: Component = {
      id: 'qd', kind: 'component', familyId: familia.id, typeId: 'dn20', levelId: 'lv_0', order: 1,
      x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 12 },
    };
    p.elements.qd = componente;
    editor.load(p, 'quadro-estreito.hestia.json');
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesQuadro, { familia, components: [componente] }));
    expect(html).toContain('Quadro ainda vazio.');
    expect(html).toContain('Montar quadro');
    expect(painel).toMatch(/\.qp-acoes \{[^}]*flex-wrap: wrap/);
    expect(painel).not.toMatch(/white-space:\s*nowrap/);
    expect(painel).not.toMatch(/text-overflow:\s*ellipsis/);
  });

  it('a janela empilha as colunas em tela estreita', () => {
    const estreito = janela.slice(janela.indexOf('@media (max-width: 700px)'));
    expect(estreito).toMatch(/\.qmj-corpo \{[^}]*flex-direction: column/);
    expect(janela).toMatch(/\.qmj-coluna \{[^}]*overflow: auto/);
  });
});
