import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useI18n } from '../editor/i18n.ts';
import { ComponentePropriedadesPlaca } from './ComponentePropriedadesPlaca.tsx';

const placa = (): Familia => structuredClone(familiaDaBiblioteca('fam_inc_placa_saida') as Familia);

function projetoCom(valores: Record<string, string>): { familia: Familia; componente: Component } {
  const p = createEmptyProject('pt');
  const familia = placa();
  p.componentFamilies = { [familia.id]: familia };
  const componente: Component = {
    id: 'p1', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values: valores,
  };
  p.elements.p1 = componente;
  editor.load(p, 'placa.hestia.json');
  return { familia, componente };
}

describe('painel da placa de sinalização', () => {
  it('mostra conteúdo com miniaturas, modo, tecnologia, face, montagem, tamanho, os dois textos e aplicar às iguais', () => {
    useI18n.setState({ lang: 'pt' });
    const { familia, componente } = projetoCom({ texto: 'SAIDA' });
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesPlaca, { familia, components: [componente] }));
    for (const rotulo of ['Conteúdo', 'Modo', 'Tecnologia', 'Face', 'Montagem', 'Tamanho', 'Texto principal', 'Segunda linha (outro idioma)', 'Aplicar texto às placas iguais']) {
      expect(html).toContain(rotulo);
    }
    expect(html).toContain('aria-label="Conteúdo"');
    expect(html.split('data:image/svg+xml').length - 1).toBe(23);
    expect(html).toContain('250 × 160 mm');
    expect(html).toContain('Fotoluminescente');
    expect(html).toContain('Iluminada');
    expect(html).toContain('Sobre a porta');
    expect(html).toContain('Bandeira');
    expect(html).toContain('Suspensa');
  });

  it('avisa (sem bloquear) quando o projeto é em português e o texto de saída está em outra língua', () => {
    useI18n.setState({ lang: 'pt' });
    const { familia, componente } = projetoCom({ texto: 'EXIT' });
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesPlaca, { familia, components: [componente] }));
    expect(html).toContain('Projeto em português');
    expect(html).toContain('segunda linha');
  });

  it('não mostra o aviso de idioma quando o texto é o padrão em português', () => {
    useI18n.setState({ lang: 'pt' });
    const { familia, componente } = projetoCom({ texto: 'SAÍDA' });
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesPlaca, { familia, components: [componente] }));
    expect(html).not.toContain('Projeto em português');
  });
});
