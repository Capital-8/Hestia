import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  type CircuitoEletrico,
  type Component,
  type Familia,
  type ModuloQuadro,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { ComponentePropriedadesQuadro } from './ComponentePropriedadesQuadro.tsx';
import {
  aplicarAutoMontagem,
  apagarModuloDoQuadro,
  atualizarModuloDoQuadro,
  duplicarModuloDoQuadro,
  inserirModuloDoCatalogo,
  moverModuloDoQuadro,
  preverAutoMontagem,
} from './quadroMontagemAcoes.ts';

const MODULOS: ModuloQuadro[] = [
  { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true, fase: 'R', rotulo: 'Geral' },
  { id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'B', ligado: true, fase: 'R', circuitoId: 'c1' },
  { id: 'dr', tipo: 'DR2P', polos: 2, corrente: 40, curva: 'C', ligado: true, fase: 'S', circuitoId: 'c2', circuitosIds: ['c1', 'c2'] },
];

const CIRCUITOS: Record<string, CircuitoEletrico> = {
  c1: { id: 'c1', nome: 'C1 Luz', tipo: 'iluminacao', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 'p', potenciaVA: 600 }] },
  c2: { id: 'c2', nome: 'C2 Tomadas', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: 'p2', potenciaVA: 1200 }] },
};

function projetoCom(modulos: ModuloQuadro[] = MODULOS, valores: Record<string, string | number | boolean> = { modulosDIN: 12, mostrarInterior: true }): { familia: Familia; componente: Component } {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  const componente: Component = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: 'dn20', levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: valores, modulos,
  };
  p.elements.qd = componente;
  p.circuitosEletricos = structuredClone(CIRCUITOS);
  editor.load(p, 'quadro-montagem.hestia.json');
  return { familia, componente };
}

describe('painel Montagem do quadro (2D + catálogo + auto-montagem)', () => {
  it('mostra a vista frontal 2D, catálogo completo, etiqueta do circuito, validações e materiais via kit', () => {
    useI18n.setState({ lang: 'pt' });
    const { familia, componente } = projetoCom();
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesQuadro, { familia, components: [componente] }));
    for (const texto of [
      'Montagem', 'Catálogo de módulos', 'Disjuntor 1P', 'Disjuntor 2P', 'Disjuntor 3P', 'DR 2P', 'DR 4P',
      'DPS 1P', 'DPS 2P', 'DPS 3P', 'DPS 4P', 'Geral', 'Interruptor seccionador', 'Contator', 'Relé de impulso',
      'Tomada DIN', 'Bloco cego / reserva', 'Vista frontal do interior', 'Barramentos N e PE', 'Barramento pente (cobre)',
      'Auto-montagem pelos circuitos', 'Mostrar resumo', 'Validações da montagem', 'Lista de materiais do quadro',
      'C1 Luz', 'Geral · 63 A', 'Alavanca ligada', 'Curva', 'Etiqueta',
    ]) {
      expect(html, texto).toContain(texto);
    }
    expect(html).toContain('data-vista-frontal="quadro"');
    expect(html).toContain('class="qp-vista"');
    expect(html).toContain('data-modulo-id="m1"');
    expect(html).toContain('class="kit-secao');
    expect(html).not.toContain('style="');
  });

  it('mostra aviso de montagem (módulo sem circuito) na vista do painel', () => {
    useI18n.setState({ lang: 'pt' });
    const { familia, componente } = projetoCom([{ id: 'm1', tipo: '1P', polos: 1, corrente: 16 }], { modulosDIN: 12 });
    const html = renderToStaticMarkup(createElement(ComponentePropriedadesQuadro, { familia, components: [componente] }));
    expect(html).toContain('sem circuito atribuído');
    expect(html).toContain('class="kit-aviso aviso"');
  });

  it('os textos novos existem nos sete idiomas', () => {
    const chaves = [
      'qx_modo_montagem', 'qx_catalogo', 'qx_arraste_dica', 'qx_vista_frontal', 'qx_trilho', 'qx_barras_n_pe', 'qx_pente',
      'qx_modulo_sel', 'qx_curva', 'qx_alavanca', 'qx_fase', 'qx_etiqueta', 'qx_editar_modulo', 'qx_duplicar', 'qx_apagar',
      'qx_auto_montagem', 'qx_auto_prever', 'qx_auto_aplicar', 'qx_auto_resumo', 'qx_auto_fases', 'qx_validacao',
      'qx_sem_problemas', 'qx_materiais', 'qx_material_linha', 'qx_material_vazio', 'qx_mostrar_interior_3d',
      'qx_cat_disjuntor_1p', 'qx_cat_disjuntor_2p', 'qx_cat_disjuntor_3p', 'qx_cat_dr_2p', 'qx_cat_dr_4p', 'qx_cat_dps_1p',
      'qx_cat_dps_2p', 'qx_cat_dps_3p', 'qx_cat_dps_4p', 'qx_cat_geral', 'qx_cat_seccionador', 'qx_cat_contator',
      'qx_cat_rele_impulso', 'qx_cat_tomada_din', 'qx_cat_cego', 'qx_tipo_SECCIONADOR', 'qx_tipo_CONTATOR',
      'qx_tipo_RELE_IMPULSO', 'qx_tipo_TOMADA_DIN', 'qx_tipo_CEGO',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      for (const k of chaves) expect(dic[k]?.trim(), `${lang}/${k}`).toBeTruthy();
    }
    expect((I18N.en as Record<string, string>).qx_modo_montagem).toBe('Assembly');
    expect((I18N.es as Record<string, string>).qx_modo_montagem).toBe('Montaje');
  });
});

describe('ações da montagem com desfazer', () => {
  it('inserir, mover, trocar tipo/curva/alavanca, duplicar e apagar usam comandos com histórico', () => {
    projetoCom([], { modulosDIN: 12 });
    const s = editor.store;
    const a = inserirModuloDoCatalogo(s, 'qd', 'disjuntor-2p', 1, 0);
    expect(a.ok).toBe(true);
    const idA = a.ok ? a.valor.id : '';
    expect((s.project.elements.qd as Component).modulos![0]).toMatchObject({ tipo: '2P', polos: 2, corrente: 25, trilho: 1, slot: 0 });

    const colide = inserirModuloDoCatalogo(s, 'qd', 'disjuntor-1p', 1, 1);
    expect(colide).toMatchObject({ ok: false, codigo: 'quadro-colisao-modulo' });
    const estoura = inserirModuloDoCatalogo(s, 'qd', 'disjuntor-1p', 1, 12);
    expect(estoura).toMatchObject({ ok: false, codigo: 'quadro-trilho-excede' });

    const b = inserirModuloDoCatalogo(s, 'qd', 'disjuntor-1p', 1, 4);
    expect(b.ok).toBe(true);
    expect(atualizarModuloDoQuadro(s, 'qd', idA, { corrente: 32, curva: 'B', ligado: false, fase: 'T', rotulo: 'Cozinha' })).toEqual({ ok: true });
    expect((s.project.elements.qd as Component).modulos!.find((m) => m.id === idA)).toMatchObject({ corrente: 32, curva: 'B', ligado: false, fase: 'T', rotulo: 'Cozinha' });
    s.undo();

    expect(moverModuloDoQuadro(s, 'qd', idA, 1, 2)).toEqual({ ok: true });
    expect((s.project.elements.qd as Component).modulos!.find((m) => m.id === idA)).toMatchObject({ trilho: 1, slot: 2 });
    expect(moverModuloDoQuadro(s, 'qd', idA, 1, 4)).toMatchObject({ ok: false, codigo: 'quadro-colisao-modulo' });
    s.undo();

    const dup = duplicarModuloDoQuadro(s, 'qd', idA);
    expect(dup.ok).toBe(true);
    expect(dup.ok ? dup.valor.id : '').not.toBe(idA);
    s.undo();
    expect((s.project.elements.qd as Component).modulos!.filter((m) => m.id === idA)).toHaveLength(1);

    const totalAntes = (s.project.elements.qd as Component).modulos!.length;
    expect(apagarModuloDoQuadro(s, 'qd', idA)).toEqual({ ok: true });
    expect((s.project.elements.qd as Component).modulos!.length).toBe(totalAntes - 1);
    s.undo();
    expect((s.project.elements.qd as Component).modulos!.some((m) => m.id === idA)).toBe(true);
  });

  it('prévia da auto-montagem não altera o projeto; aplicar entra em um passo e desfazer restaura', () => {
    projetoCom([{ id: 'antigo', tipo: '1P', polos: 1, corrente: 16 }], { modulosDIN: 24 });
    const s = editor.store;
    const antes = structuredClone((s.project.elements.qd as Component).modulos);
    const previa = preverAutoMontagem(s, 'qd');
    expect(previa.resumo.circuitos).toBe(2);
    expect(previa.resumo.disjuntores).toBe(2);
    expect((s.project.elements.qd as Component).modulos).toEqual(antes);
    const aplicado = aplicarAutoMontagem(s, 'qd');
    expect((s.project.elements.qd as Component).modulos!.length).toBe(aplicado.modulos.length);
    expect((s.project.elements.qd as Component).modulos!.some((m) => m.tipo === 'GERAL')).toBe(true);
    expect((s.project.elements.qd as Component).modulos!.some((m) => m.tipo === 'CEGO')).toBe(true);
    s.undo();
    expect((s.project.elements.qd as Component).modulos).toEqual(antes);
  });
});
