/**
 * Grade da galeria HDRI (0.3.0, ajuste de layout): cartões em grade regular de células iguais,
 * 2 ou 3 colunas conforme a largura do grupo (consulta de contêiner no CSS), item aplicado com aria-pressed.
 */

import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { HdriSection } from './HdriSection.tsx';

const CSS = readFileSync(new URL('../renderView.css', import.meta.url), 'utf8');

function marcadoComSkybox(file: string): string {
  return renderToStaticMarkup(
    createElement(HdriSection, {
      skybox: { file, rotation: 0, brightness: 1, sunFromBrightest: true, showBackground: false },
      onCommit: () => undefined,
    }),
  );
}

/** Abertura de cada cartão da galeria (um por item; o botão "arquivo próprio" fica de fora). */
function cartoes(marcado: string): string[] {
  return (marcado.match(/<button[^>]*data-hdri-gallery="[^"]+"[^>]*>/g) ?? []).filter((tag) => !tag.includes('data-hdri-gallery="proprio"'));
}

describe('galeria HDRI — grade e estado aplicado', () => {
  it('usa grade regular de cartões e marca o item aplicado com aria-pressed', () => {
    const marcado = marcadoComSkybox('hdri-estudio.hdr');
    expect(marcado).toContain('rp-mat-grid');
    expect(marcado).toContain('rp-hdri-grid');
    const lista = cartoes(marcado);
    expect(lista.length).toBe(6);
    const pressionados = lista.filter((tag) => tag.includes('aria-pressed="true"'));
    expect(pressionados.map((tag) => /data-hdri-gallery="([^"]+)"/.exec(tag)?.[1])).toEqual(['estudio']);
    const ceu = lista.find((tag) => tag.includes('data-hdri-gallery="ceu-limpo"'));
    expect(ceu).toBeDefined();
    expect(ceu).toContain('aria-pressed="false"');
  });

  it('cartões têm classe do kit e nenhum estilo inline (cores e proporção vêm da folha de estilo)', () => {
    const marcado = marcadoComSkybox('hdri-ceu-limpo.hdr');
    const lista = cartoes(marcado);
    expect(lista.length).toBe(6);
    for (const tag of lista) {
      expect(tag).toContain('class="rp-mat-card"');
      expect(tag).not.toContain('style=');
    }
    expect(marcado).not.toMatch(/<img[^>]*style=/);
    const pressionado = lista.find((tag) => tag.includes('aria-pressed="true"'));
    expect(pressionado).toContain('data-hdri-gallery="ceu-limpo"');
  });

  it('nenhum item aplicado quando o arquivo não é da galeria', () => {
    const lista = cartoes(marcadoComSkybox('minha-cena.hdr'));
    expect(lista.length).toBe(6);
    expect(lista.every((tag) => tag.includes('aria-pressed="false"'))).toBe(true);
  });

  it('2 colunas no painel estreito e 3 a partir de 300 px do grupo, com miniatura 2:1 em células iguais', () => {
    expect(CSS).toMatch(/\.rp-hdri-grupo\s*\{[^}]*container-type:\s*inline-size/);
    expect(CSS).toMatch(/\.rp-mat-grid\s*\{[^}]*repeat\(2, minmax\(0, 1fr\)\)/);
    expect(CSS).toMatch(
      /@container \(min-width: 300px\)\s*\{\s*\.rp-hdri-grupo \.rp-hdri-grid\s*\{\s*grid-template-columns:\s*repeat\(3, minmax\(0, 1fr\)\)/,
    );
    expect(CSS).toMatch(/\.rp-hdri-grupo \.rp-mat-card img\s*\{[^}]*aspect-ratio:\s*2 \/ 1/);
  });
});
