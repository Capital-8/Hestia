import type { Corpo } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FamiliaCorpoMaterial } from './FamiliaCorpoMaterial.tsx';

/* 0.2.9: no corpo de um móvel o seletor oferece acabamentos de móvel, não a lista de tubulação. */

const corpo: Corpo = { id: 'c1', nome: 'Corpo', papel: 'generico', forma: { tipo: 'extrusao', perfil: { tipo: 'circulo', diametro: '50' }, comprimento: '500' }, quadro: { origem: ['0', '0', '0'] } };

describe('seletor de material do corpo', () => {
  it('num móvel lista madeira/MDF/tecido/metal/vidro e não lista PVC/cobre', () => {
    const html = renderToStaticMarkup(createElement(FamiliaCorpoMaterial, { corpo, movel: true, aplicar: () => undefined }));
    expect(html).toContain('MDF Carvalho Natural');
    expect(html).toContain('Tecido Linho');
    expect(html).toContain('Vidro Incolor');
    expect(html).not.toContain('mat_pvc_branco');
    expect(html).not.toContain('mat_cobre');
  });

  it('numa família de instalações continua com a lista de PVC, cobre e aço', () => {
    const html = renderToStaticMarkup(createElement(FamiliaCorpoMaterial, { corpo, movel: false, aplicar: () => undefined }));
    expect(html).toContain('PVC branco');
    expect(html).toContain('Cobre');
    expect(html).not.toContain('Tecido Linho');
  });
});
