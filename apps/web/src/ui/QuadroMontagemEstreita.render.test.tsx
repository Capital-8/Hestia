import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, ID_QUADRO_ELETRICO, type Component, type Familia, type ModuloQuadro } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useI18n } from '../editor/i18n.ts';
import { ComponentePropriedadesQuadro } from './ComponentePropriedadesQuadro.tsx';

/*
 * E8: painel "Montagem interna" em largura estreita (280 px). Renderiza a lista com vários módulos e confere no CSS as
 * regras que garantem recuo, quebra de linha do texto, rolagem da lista e botão "Adicionar módulo" sempre visível.
 */

const css = readFileSync(new URL('./quadroPropriedades.css', import.meta.url), 'utf8');
const regra = (seletor: string): string => {
  const inicio = css.indexOf(`${seletor} {`);
  expect(inicio, seletor).toBeGreaterThanOrEqual(0);
  const fim = css.indexOf('}', inicio);
  return css.slice(inicio, fim);
};

const MODULOS: ModuloQuadro[] = Array.from({ length: 7 }, (_, i) => ({
  id: `m${i + 1}`, tipo: i === 1 ? 'DR2P' : '1P', polos: i === 1 ? 2 : 1, corrente: i === 1 ? 40 : 16,
  ...(i === 0 ? { circuitoId: 'c1' } : {}),
}));

function projetoCom(): { familia: Familia; componente: Component } {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  const componente: Component = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1',
    values: { mostrarInterior: true, modulosDIN: 12 }, modulos: MODULOS,
  };
  p.elements.qd = componente;
  editor.load(p, 'quadro-estreito.hestia.json');
  return { familia, componente };
}

describe('painel Montagem interna do quadro em largura estreita (280 px)', () => {
  it('renderiza lista, metadados e botão Adicionar módulo e o CSS garante recuo, quebra, rolagem e botão visível', () => {
    useI18n.setState({ lang: 'pt' });
    const { familia, componente } = projetoCom();
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesQuadro, { familia, components: [componente] }));
    expect(html).toContain('class="qp-lista"');
    expect(html).toContain('class="qp-item"');
    expect(html.match(/class="qp-item"/g)).toHaveLength(7);
    for (const texto of ['Montagem interna', 'Módulo 1', 'DR 2P', 'Corrente (A): 40 A', 'Sem circuito', 'c1', 'Adicionar módulo']) {
      expect(html, texto).toContain(texto);
    }
    expect(html).toContain('class="qp-form-acoes"');
    expect(html).toContain('class="qp-item-meta"');
    expect(html).toContain('class="qp-item-acoes"');

    expect(regra('.qp-lista')).toMatch(/overflow-y:\s*auto/);
    expect(regra('.qp-lista')).toMatch(/max-height:\s*min\(240px,\s*38vh\)/);
    expect(regra('.qp-lista')).toMatch(/margin:\s*4px 8px 8px/);
    expect(regra('.qp-item')).toMatch(/flex-wrap:\s*wrap/);
    expect(regra('.qp-item-meta')).toMatch(/white-space:\s*normal/);
    expect(regra('.qp-item-meta')).toMatch(/overflow-wrap:\s*anywhere/);
    expect(regra('.qp-form')).toMatch(/padding:\s*0 8px 4px/);
    expect(regra('.qp-form-acoes')).toMatch(/position:\s*sticky/);
    expect(regra('.qp-form-acoes')).toMatch(/bottom:\s*0/);
    expect(regra('.qp-acoes')).toMatch(/margin:\s*4px 8px 8px/);
    expect(css).not.toMatch(/white-space:\s*nowrap/);
    expect(css).not.toMatch(/text-overflow:\s*ellipsis/);
  });
});
