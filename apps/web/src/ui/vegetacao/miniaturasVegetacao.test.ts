import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATALOGO_VEGETACAO } from '@hestia/render';
import { arquivoDaMiniatura } from './MiniaturaEspecie.tsx';

const publico = new URL('../../../public/', import.meta.url);

describe('miniaturas da vegetação', () => {
  it('toda espécie do catálogo tem a imagem do próprio modelo, e não sobra imagem sem espécie', () => {
    const semImagem = CATALOGO_VEGETACAO.filter((sp) => !existsSync(new URL(arquivoDaMiniatura(sp.id), publico))).map((sp) => sp.id);
    expect(semImagem).toEqual([]);
    expect(readdirSync(new URL('miniaturas-vegetacao/', publico))).toHaveLength(CATALOGO_VEGETACAO.length);
  });
});
