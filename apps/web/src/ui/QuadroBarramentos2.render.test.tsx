import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  FAMILIA_QUADRO_ELETRICO,
  ID_QUADRO_ELETRICO,
  TIPOS_BARRAMENTO_QUADRO,
  createEmptyProject,
  trilhosDoQuadro,
  type Component,
  type Familia,
  type ModuloQuadro,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { ComponentePropriedadesQuadro } from './ComponentePropriedadesQuadro.tsx';
import {
  adicionarBarramentoDoQuadro,
  atualizarBarramentoDoQuadro,
  duplicarBarramentoDoQuadro,
  moverTrilhoDoQuadro,
  removerBarramentoDoQuadro,
} from './quadroInteriorAcoes.ts';

const css = readFileSync(new URL('./quadroPropriedades.css', import.meta.url), 'utf8');

const MODULOS: ModuloQuadro[] = [
  { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true, fase: 'R', rotulo: 'Geral' },
  { id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'B', ligado: true, fase: 'R', rotulo: 'C1' },
];

const VALORES = { modulosDIN: 24, mostrarInterior: true } as const;

function projetoCom(modulos: ModuloQuadro[] = MODULOS): { familia: Familia; componente: Component } {
  const p = createEmptyProject('pt');
  const familia = structuredClone(FAMILIA_QUADRO_ELETRICO);
  p.componentFamilies = { [familia.id]: familia };
  const componente: Component = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { ...VALORES }, modulos,
    barramentosQuadro: [
      { id: 'b1', funcao: 'neutro', terminais: 8, montagem: 'fundo', lado: 'base', xMm: 60, zMm: 27, distanciaMm: 20, rotacao: 0, rotulo: '' },
      { id: 'b2', funcao: 'terra', terminais: 8, montagem: 'fundo', lado: 'base', xMm: 270, zMm: 27, distanciaMm: 20, rotacao: 0, rotulo: '' },
    ],
  };
  p.elements.qd = componente;
  editor.load(p, 'quadro-barramentos-2.hestia.json');
  return { familia, componente };
}

function montarHtml(componente: Component): string {
  const p = editor.store.project;
  const familia = p.componentFamilies?.[ID_QUADRO_ELETRICO] ?? FAMILIA_QUADRO_ELETRICO;
  return renderToStaticMarkup(createElement(ComponentePropriedadesQuadro, { familia, components: [componente] }));
}

describe('painel Barramentos e trilhos distribuídos na aba de montagem', () => {
  it('mostra a seção Barramentos com tipo/lado, lista, ações e validações usando o kit e sem estilo solto', () => {
    useI18n.setState({ lang: 'pt' });
    const { componente } = projetoCom();
    const html = montarHtml(componente);
    for (const texto of [
      'Barramentos', 'Tipo do novo barramento', 'Lado do novo barramento', 'Adicionar barramento',
      'Neutro', 'Terra', 'Fase R', 'Ponte / equipotencial', 'Outro', 'Lado / posição', 'Base',
      'Topo', 'Lateral esquerda', 'Lateral direita', 'Livre (x, y)', 'Orientation', 'Orientação',
      'Altura do trilho (mm a partir da base do espelho)', 'Duplicar', 'Remover barramento', 'Terminais',
    ]) {
      if (texto === 'Orientation') continue;
      expect(html, texto).toContain(texto);
    }
    expect(html).toContain('data-barramento-id="b1"');
    expect(html).toContain('data-barramento-id="b2"');
    expect(html).toContain('class="kit-secao');
    expect(html).not.toContain('style="');
    expect(css).toContain('.qm-barra-faseR');
    expect(css).toContain('.qm-barra-ponte');
    expect(css).toContain('.qm-barra-outro');
  });

  it('os textos novos existem nos sete idiomas', () => {
    const chaves = [
      'qtr_altura_trilho', 'qtr_barramentos_dica', 'qtr_barramento_novo_tipo', 'qtr_barramento_novo_lado',
      'qtr_barramento_tipo', 'qtr_barramento_nome', 'qtr_barramento_cor', 'qtr_funcao_faseR',
      'qtr_funcao_faseS', 'qtr_funcao_faseT', 'qtr_funcao_ponte', 'qtr_funcao_outro', 'qtr_lado_posicao',
      'qtr_lado_topo', 'qtr_lado_base', 'qtr_lado_esquerda', 'qtr_lado_direita', 'qtr_lado_livre',
      'qtr_orientacao', 'qtr_orientacao_horizontal', 'qtr_orientacao_vertical', 'qtr_orientacao_automatica',
      'qtr_distancia_borda', 'qtr_y_livre', 'qtr_cor_cobre', 'qtr_cor_latao',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      for (const k of chaves) expect(dic[k]?.trim(), `${lang}/${k}`).toBeTruthy();
    }
    expect((I18N.en as Record<string, string>).qtr_funcao_ponte).toContain('Bridge');
    expect(TIPOS_BARRAMENTO_QUADRO).toEqual(['neutro', 'terra', 'faseR', 'faseS', 'faseT', 'ponte', 'outro']);
  });
});

describe('ações de barramentos e trilhos com limites e desfazer', () => {
  it('adicionar por tipo/lado, duplicar, editar lado e remover usam histórico e validam o espelho', () => {
    projetoCom();
    const s = editor.store;
    const antes = (s.project.elements.qd as Component).barramentosQuadro!.length;
    const add = adicionarBarramentoDoQuadro(s, 'qd', 'ponte', 'topo');
    expect(add.ok).toBe(true);
    expect((s.project.elements.qd as Component).barramentosQuadro).toHaveLength(antes + 1);
    s.undo();
    expect((s.project.elements.qd as Component).barramentosQuadro).toHaveLength(antes);

    const dup = duplicarBarramentoDoQuadro(s, 'qd', 'b1');
    expect(dup.ok).toBe(true);
    if (dup.ok) {
      expect(dup.valor.id).not.toBe('b1');
      expect(dup.valor.funcao).toBe('neutro');
      expect(dup.valor.terminais).toBe(8);
    }
    s.undo();
    expect((s.project.elements.qd as Component).barramentosQuadro).toHaveLength(antes);

    const moverLado = atualizarBarramentoDoQuadro(s, 'qd', 'b1', { lado: 'topo' });
    expect(moverLado.ok).toBe(true);
    const b1 = (s.project.elements.qd as Component).barramentosQuadro!.find((b) => b.id === 'b1')!;
    expect(b1.lado).toBe('topo');
    expect(b1.xMm).toBeDefined();
    s.undo();
    expect((s.project.elements.qd as Component).barramentosQuadro!.find((b) => b.id === 'b1')!.lado).toBe('base');

    const fora = atualizarBarramentoDoQuadro(s, 'qd', 'b1', { lado: 'livre', xMm: -100, zMm: 20 });
    expect(fora.ok).toBe(false);
    const colide = atualizarBarramentoDoQuadro(s, 'qd', 'b1', { lado: 'livre', xMm: 270, zMm: 27 });
    expect(colide.ok).toBe(false);

    s.exec({
      type: 'setLigacoesQuadro',
      quadroId: 'qd',
      ligacoes: [{ id: 'l1', origem: 'bus_b1_t1', destino: 'borne_neutro_m1', tipo: 'neutro', secaoMm2: 1.5 }],
    });
    const rem = removerBarramentoDoQuadro(s, 'qd', 'b1');
    expect(rem.ok).toBe(true);
    expect((s.project.elements.qd as Component).barramentosQuadro!.some((b) => b.id === 'b1')).toBe(false);
    expect((s.project.elements.qd as Component).ligacoesQuadro ?? []).toHaveLength(0);
    s.undo();
    expect((s.project.elements.qd as Component).barramentosQuadro!.some((b) => b.id === 'b1')).toBe(true);
    expect((s.project.elements.qd as Component).ligacoesQuadro).toHaveLength(1);
  });

  it('arrastar/editar a altura do trilho respeita limites de espelho e de vizinho', () => {
    projetoCom();
    const s = editor.store;
    const c0 = s.project.elements.qd as Component;
    const trilhos = trilhosDoQuadro(s.project, c0);
    expect(trilhos).toHaveLength(2);
    const t1 = trilhos[0]!;
    const t2 = trilhos[1]!;
    expect(moverTrilhoDoQuadro(s, 'qd', t1.id, 0).ok).toBe(false);
    expect(moverTrilhoDoQuadro(s, 'qd', t1.id, t2.z + 40).ok).toBe(false);
    const alvo = t1.z + 10;
    expect(moverTrilhoDoQuadro(s, 'qd', t1.id, alvo).ok).toBe(true);
    expect((s.project.elements.qd as Component).trilhosQuadro!.find((t) => t.id === t1.id)!.z).toBeCloseTo(alvo, 6);
    s.undo();
    const cUndo = s.project.elements.qd as Component;
    expect(trilhosDoQuadro(s.project, cUndo).find((t) => t.id === t1.id)!.z).toBeCloseTo(t1.z, 6);
  });
});
