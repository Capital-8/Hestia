import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MODELOS_PARTIDA, criarFamiliaCaixaria, idDaParteVao, preencherVao } from '@hestia/model';
import { useI18n } from '../../editor/i18n.ts';
import { ParteSelecionada } from './FamiliaFachada.tsx';
import { EditorPreenchimentoVao } from './FamiliaCaixariaPecaCtrl.tsx';
import { FerragensDaParte, FerragensDoEspaco } from './FamiliaFerragens.tsx';
import { opcoesDaPorta } from './fachadaGestoNucleo.ts';

const roupeiro = () => MODELOS_PARTIDA.find((m) => m.id === 'fam_partida_roupeiro')!.construir();

describe('F6 D5: painel da porta de preenchimento na fachada', () => {
  it('mostra a porta de correr do roupeiro como parte selecionada, sem "Parte aberta" nem "Pôr porta aqui"', () => {
    useI18n.setState({ lang: 'pt' });
    const f = roupeiro();
    const html = renderToStaticMarkup(createElement(ParteSelecionada, {
      cx: f.caixaria!,
      medidas: { L: 1800, A: 2400, P: 600, esp: 18 },
      id: idDaParteVao('raiz'),
    }));
    expect(html).toContain('Porta de 3 folha(s)');
    expect(html).toContain('modelo pronto');
    expect(html).not.toContain('Parte aberta (sem porta)');
    expect(html).not.toContain('Pôr porta aqui');
  });
});

describe('F6 D10: folhas, trilho e sem dobradiça na porta de correr', () => {
  it('o preenchimento de correr mostra o número de folhas e não oferece dobradiça', () => {
    useI18n.setState({ lang: 'pt' });
    const f = criarFamiliaCaixaria({ L: 800, A: 720, P: 560 });
    expect(preencherVao(f, 'raiz', { tipo: 'porta', estilo: 'correr', montagem: 'sobreposta', folhasCorrer: 3 })).toBeNull();
    const p = f.caixaria!.raiz.preenchimento!;
    expect(p.tipo).toBe('porta');
    if (p.tipo !== 'porta') throw new Error('esperava porta');
    const html = renderToStaticMarkup(createElement(EditorPreenchimentoVao, { vaoId: 'raiz', p }));
    expect(html).toContain('cx-vao-porta-folhas-correr');
    expect(html).toContain('Número de folhas');
    const fer = renderToStaticMarkup(createElement(FerragensDoEspaco, { vaoId: 'raiz', p }));
    expect(fer).toContain('Ferragens desta porta');
    expect(fer).not.toContain('Dobradiça reta 35 mm');
    expect(fer).not.toContain('famf_fer_dobradica');
  });

  it('FerragensDaParte esconde dobradiça para frente de correr', () => {
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(FerragensDaParte, {
      frente: { id: 'c', area: { id: 'a-c', c0: 0, c1: 0, r0: 0, r1: 0 }, tipo: 'porta', folhas: 3, correr: true },
      medidas: { L: 800, A: 720, P: 560, esp: 18 },
      rodar: () => undefined,
    }));
    expect(html).not.toContain('Dobradiça reta 35 mm');
  });

  it('a ferramenta Desenhar porta aceita Correr com número de folhas', () => {
    const opt = opcoesDaPorta({ folhasDesenho: 3, correrDesenho: true, ladoDesenho: 'esquerda', sobreposicaoDesenho: null, folgaDesenho: null });
    expect(opt).toEqual({ folhas: 3, correr: true });
  });
});
