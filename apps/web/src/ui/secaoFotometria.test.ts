import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { FAMILIA_ARMARIO, familiaDaBiblioteca, type Component, type Familia } from '@hestia/model';
import { ComponentFotometria } from './ComponentFotometria.tsx';

/*
 * Render da seção **Fotometria** (ficha L4): o que aparece para uma família de iluminação, o IES desabilitado ("em breve")
 * e a ausência da seção para família sem o bloco `luz`. O idioma de partida dos testes é o PT.
 */

const componente = (f: Familia): Component => ({
  id: 'cm1',
  kind: 'component',
  familyId: f.id,
  typeId: null,
  levelId: 'lv_0',
  order: 0,
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  mirrored: false,
  mark: 'L1',
});

const render = (f: Familia, mudancas: Partial<Component> = {}): string =>
  renderToStaticMarkup(createElement(ComponentFotometria, { familia: f, components: [{ ...componente(f), ...mudancas }] }));

describe('seção Fotometria das propriedades', () => {
  it('spot de embutir: fluxo, temperatura, os dois ângulos, sombra e IES desabilitado', () => {
    const html = render(familiaDaBiblioteca('fam_luz_spot_embutir')!);
    expect(html).toContain('Fotometria');
    expect(html).toContain('Fluxo luminoso');
    expect(html).toContain('Temperatura de cor');
    expect(html).toContain('Ângulo interno');
    expect(html).toContain('Ângulo externo');
    expect(html).toContain('Projeta sombra');
    expect(html).toContain('Arquivo IES');
    expect(html).toContain('Importar .ies');
    expect(html).toMatch(/id="p-luz-ies"[^>]*accept="\.ies"/);
    // A faixa do fluxo e a unidade aparecem como no catálogo: 1 a 1.000.000 lm.
    expect(html).toContain('1 a 1.000.000');
    // Spot não tem medida de fonte: nenhuma linha de largura/altura/raio.
    expect(html).not.toContain('Largura da fonte');
  });

  it('painel LED: mostra largura e altura da fonte em mm e nenhum ângulo', () => {
    const html = render(familiaDaBiblioteca('fam_luz_painel_led')!);
    expect(html).toContain('Largura da fonte');
    expect(html).toContain('Altura da fonte');
    expect(html).not.toContain('Ângulo interno');
  });

  it('família sem bloco luz não tem a seção', () => {
    expect(render(FAMILIA_ARMARIO)).toBe('');
  });

  it('controles da instância (W67): "Acesa" marcada e deslizador "Intensidade (%)" de 0 a 100 em 100%', () => {
    const html = render(familiaDaBiblioteca('fam_luz_spot_embutir')!);
    expect(html).toContain('Acesa');
    expect(html).toContain('Intensidade (%)');
    expect(html).toMatch(/<input id="p-luz-acesa"[^>]*checked/);
    expect(html).toMatch(/<input id="p-luz-intensidade"[^>]*type="range"[^>]*min="0"[^>]*max="100"/);
    expect(html).toContain('100%');
  });

  it('instância desligada a 40%: caixa desmarcada e deslizador em 40%', () => {
    const html = render(familiaDaBiblioteca('fam_luz_spot_embutir')!, { lightOn: false, lightDimmer: 0.4 });
    expect(html).not.toMatch(/<input id="p-luz-acesa"[^>]*checked/);
    expect(html).toMatch(/<input id="p-luz-intensidade"[^>]*value="40"/);
    expect(html).toContain('40%');
  });
});
