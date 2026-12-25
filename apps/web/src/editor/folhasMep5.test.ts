import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  DETALHES_PREVENTIVO,
  capacidadeDaSecaoA,
  createEmptyProject,
  definicaoDoDetalhePreventivo,
  familiaDaBiblioteca,
  gerarAutoMontagem,
  migrateProject,
  projectSheets,
  sheetInnerBox,
  stampBoxOf,
  type CircuitoEletrico,
  type Component,
  type Familia,
  type ModuloQuadro,
  type Project,
} from '@hestia/model';
import {
  cabosPorSecaoECor,
  fiacaoDoProjeto,
  montarDiagramaUnifilar,
  quantitativosEletricosDoProjeto,
} from '@hestia/engine';
import {
  desenhoDoDetalhe,
  mepSheetPartsOf,
  mepSheetSizeMm,
  t as tr,
  tamanhoDoUnifilarMm,
  textoPreventivo,
  unifilarPartsOf,
} from '@hestia/render';
import { regerarFolhasDeInstalacoes } from './sheetInsert.ts';

const L0 = 'lv_0';
const fam = (id: string): Familia => {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id) ?? familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
};
const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: L0, order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});
const ligar = (els: Component[], pares: [string, string, string, string][]): Component[] => {
  const por = new Map(els.map((e) => [e.id, { ...e, ligacoes: { ...(e.ligacoes ?? {}) } }]));
  for (const [a, la, b, lb] of pares) {
    por.get(a)!.ligacoes![la] = { componenteId: b, ligacaoId: lb };
    por.get(b)!.ligacoes![lb] = { componenteId: a, ligacaoId: la };
  }
  return [...por.values()];
};

function redePontos(circuitos: Record<string, CircuitoEletrico>): Project {
  const ids = ['fam_quadro_distribuicao_eletrico', 'fam_eletroduto_rigido', 'fam_caixa_octogonal', 'fam_tomada_2p_t'];
  const els = ligar(
    [
      comp('qd', 'fam_quadro_distribuicao_eletrico'),
      comp('t1', 'fam_eletroduto_rigido', { typeId: 'dn20', values: { L: 3000 } }),
      comp('cx', 'fam_caixa_octogonal'),
      comp('t2', 'fam_eletroduto_rigido', { typeId: 'dn20', values: { L: 2000 } }),
      comp('tom1', 'fam_tomada_2p_t'),
    ],
    [['qd', 'a', 't1', 'a'], ['t1', 'b', 'cx', 'a'], ['cx', 'b', 't2', 'a'], ['t2', 'b', 'tom1', 'a']],
  );
  const p = createEmptyProject('fiacao-220');
  p.componentFamilies = Object.fromEntries(ids.map((id) => [id, fam(id)]));
  p.elements = Object.fromEntries(els.map((e) => [e.id, e]));
  p.circuitosEletricos = circuitos;
  p.dimensionamentoEletrico = { escolhas: { c220: { secaoMm2: 2.5 }, c127: { secaoMm2: 2.5 } } };
  return p;
}

describe('item 1: condutores por tensão e quantitativo por bitola', () => {
  it('127 V = fase + neutro + terra; 220 V fase-fase = duas fases + terra, sem neutro salvo declaração', () => {
    const p = redePontos({
      c220: { id: 'c220', nome: 'C220', tipo: 'tomadas_uso_especifico', quadroId: 'qd', tensao: 220, cor: '#d9480f', pontos: [{ componenteId: 'tom1', potenciaVA: 1000 }] },
      c127: { id: 'c127', nome: 'C127', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#1c7ed6', pontos: [{ componenteId: 'tom1', potenciaVA: 1000 }] },
    });
    const f = fiacaoDoProjeto(p);
    const papeis = (id: string) => f.condutores.filter((c) => c.circuitoId === id).map((c) => c.papel).sort();
    expect(papeis('c220')).toEqual(['fase', 'fase', 'terra']);
    expect(papeis('c127')).toEqual(['fase', 'neutro', 'terra']);
    const comNeutro = { ...p, circuitosEletricos: { ...p.circuitosEletricos, c220: { ...p.circuitosEletricos!.c220!, neutro: true } } };
    expect(fiacaoDoProjeto(comNeutro).condutores.filter((c) => c.circuitoId === 'c220').map((c) => c.papel).sort()).toEqual(['fase', 'fase', 'neutro', 'terra']);
    // Soma por circuito e por bitola do quantitativo é a dos condutores derivados (desenhados na planta).
    const q = quantitativosEletricosDoProjeto(p);
    for (const id of ['c220', 'c127']) {
      const qc = q.circuitos.find((c) => c.circuitoId === id)!;
      const derivados = f.condutores.filter((c) => c.circuitoId === id);
      expect(qc.cabos!.reduce((s, l) => s + l.condutores, 0)).toBe(derivados.length);
      expect(qc.cabos!.find((l) => l.corNome === 'preto')!.condutores).toBe(id === 'c220' ? 2 : 1);
      expect(qc.cabos!.find((l) => l.corNome === 'azul')?.condutores ?? 0).toBe(id === 'c220' ? 0 : 1);
    }
    expect(cabosPorSecaoECor(p, 'c220').map((l) => [l.corNome, l.condutores])).toEqual([['preto', 2], ['verde', 1]]);
  });
});

describe('item 2: nomes de gente nos materiais do quadro nos sete idiomas', () => {
  const modulos: ModuloQuadro[] = [
    { id: 'g', tipo: 'CAIXA_MOLDADA', polos: 3, corrente: 200, curva: 'C', ligado: true },
    { id: 'd', tipo: 'DR4P', polos: 4, corrente: 25, curva: 'C', ligado: true, circuitoId: 'c1', circuitosIds: ['c1'] },
    { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, capacidadeInterrupcaoKa: 20 },
    { id: 'ce', tipo: 'CEGO', polos: 2, corrente: 16, curva: 'C', ligado: true },
    { id: 'ge', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true },
  ];
  function projetoTabela(lang: 'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl'): Project {
    const p = createEmptyProject('tab', lang);
    const qd = fam('fam_quadro_distribuicao_eletrico');
    const tom = fam('fam_tomada_2p_t');
    p.componentFamilies = { [qd.id]: qd, [tom.id]: tom };
    p.elements.qd = comp('qd', qd.id, { modulos });
    p.elements.t1 = comp('t1', tom.id, { x: 1, y: 1 });
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 600 }] } };
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD 1' } };
    return p;
  }
  it('traduz caixa moldada, DR, DPS em grupo próprio, geral e tampa cega sem corrente; sem nomes crus nos 7 idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const p = projetoTabela(lang);
      const view = { kind: 'mepTable' as const, table: 'eletrico' as const };
      const size = mepSheetSizeMm(p, view, lang)!;
      const partes = mepSheetPartsOf(p, { id: 'vp', view, at: { x: 20, y: 20 }, size, scale: 100 }, view, lang);
      const textos = partes.texts.map((t) => t.text);
      for (const cru of ['CAIXA_MOLDADA', 'CEGO', 'DR4P', 'GERAL', 'DPS 20 A']) expect(textos, `${lang}: ${cru}`).not.toContain(cru);
      expect(textos.some((x) => x.includes('CAIXA_MOLDADA') || x.includes('DR4P') || x.includes('CEGO'))).toBe(false);
      const tudo = textos.join(' | ');
      expect(tudo).toContain(`${tr(lang, 'rn_unif_dps')} | ${tr(lang, 'rn_unif_dps')} 20 kA`);
      expect(tudo).not.toContain(`${tr(lang, 'rn_mat_group_diferencial')} | ${tr(lang, 'rn_unif_dps')} 20 kA`);
      expect(tudo).toContain(tr(lang, 'rn_mat_tampa_cega'));
      expect(tudo).not.toMatch(/Tampa cega \| [0-9]+ A/);
      expect(tudo).toContain(`${tr(lang, 'rn_mat_group_acessorio')} | ${tr(lang, 'rn_mat_tampa_cega')} |`);
      expect(tudo).toContain(`${tr(lang, 'rn_mat_group_disjuntor')} | ${tr(lang, 'rn_mat_caixa_moldada', { a: '200' })}`);
      expect(tudo).toContain(`${tr(lang, 'rn_mat_group_diferencial')} | ${tr(lang, 'rn_mat_dr_tetrapolar', { a: '25' })}`);
    }
  });
});

describe('item 3: geral automático limitado pela capacidade do condutor', () => {
  it('carga do quadro <= geral <= capacidade do alimentador; valor manual não muda', () => {
    const p = createEmptyProject('geral-cap');
    const qd = fam('fam_quadro_distribuicao_eletrico');
    const tom = fam('fam_tomada_2p_t');
    p.componentFamilies = { [qd.id]: qd, [tom.id]: tom };
    p.elements.qd = comp('qd', qd.id, { mark: 'QD2', ligacoesQuadro: [{ id: 'l1', origem: 'entrada_geral', destino: 'borne_entrada', tipo: 'fase', secaoMm2: 50 }] });
    p.elements.t1 = comp('t1', tom.id, { x: 1, y: 1 });
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_especifico', quadroId: 'qd', tensao: 220, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 14000 }] } };
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD2' } };
    const ib = 14000 / 220;
    const cap = capacidadeDaSecaoA(50);
    const auto = gerarAutoMontagem(p, 'qd');
    expect(auto.modulos[0]!.corrente).toBeGreaterThanOrEqual(ib - 1e-9);
    expect(auto.modulos[0]!.corrente).toBeLessThanOrEqual(cap + 1e-9);
    // O geral calculado do diagrama também respeita a capacidade.
    const pSem = { ...p, elements: { ...p.elements, qd: { ...(p.elements.qd as Component), modulos: [] } } };
    const sugestao = montarDiagramaUnifilar(pSem, 'qd').alimentacao;
    expect(sugestao.disjuntorGeralA).not.toBeNull();
    expect(sugestao.disjuntorGeralA!).toBeLessThanOrEqual(cap + 1e-9);
    // Valor posto à mão permanece.
    p.elements.qd = { ...(p.elements.qd as Component), modulos: [{ id: 'm1', tipo: 'CAIXA_MOLDADA', polos: 3, corrente: 200, curva: 'C', ligado: true }] };
    expect(montarDiagramaUnifilar(p, 'qd').alimentacao.disjuntorGeralA).toBe(200);
  });
});

describe('item 7: rótulos do unifilar fora das linhas', () => {
  it('a linha do DPS não atravessa o texto DPS 20 A · 20 kA', () => {
    const p = createEmptyProject('unif-dps');
    const qd = fam('fam_quadro_distribuicao_eletrico');
    const tom = fam('fam_tomada_2p_t');
    p.componentFamilies = { [qd.id]: qd, [tom.id]: tom };
    p.elements.qd = comp('qd', qd.id, { mark: 'QD', modulos: [
      { id: 'g', tipo: 'GERAL', polos: 3, corrente: 63, curva: 'C', ligado: true },
      { id: 'dps', tipo: 'DPS', polos: 2, corrente: 20, curva: 'C', ligado: true, capacidadeInterrupcaoKa: 20 },
      { id: 'm1', tipo: '1P', polos: 1, corrente: 16, curva: 'C', ligado: true, circuitoId: 'c1' },
    ] });
    p.elements.t1 = comp('t1', tom.id, { x: 1, y: 1 });
    for (let i = 1; i <= 5; i++) p.elements[`t${i}`] = comp(`t${i}`, tom.id, { x: i, y: 1 });
    p.circuitosEletricos = Object.fromEntries([1, 2, 3, 4, 5].map((i) => [`c${i}`, { id: `c${i}`, nome: `C${i}`, tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: `t${i}`, potenciaVA: 500 }] }]));
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD 1' } };
    const view = { kind: 'unifilar' as const, quadroId: 'qd' };
    const vp = { id: 'v', view, at: { x: 20, y: 30 }, size: tamanhoDoUnifilarMm(p, view, 50), scale: 50 };
    const partes = unifilarPartsOf(p, vp, 'pt');
    const texto = partes.texts.find((t) => t.text.startsWith('DPS'))!;
    expect(texto.text).toContain('DPS 20 A · 20 kA');
    const w = texto.text.length * 0.56 * texto.sizeMm;
    const x0 = texto.at.x - w / 2, x1 = texto.at.x + w / 2;
    const y0 = texto.at.y, y1 = texto.at.y + texto.sizeMm;
    for (const s of partes.paths) {
      for (let i = 0; i + 1 < s.pts.length; i++) {
        const a = s.pts[i]!, b = s.pts[i + 1]!;
        // Segmento vertical/horizontal contra a caixa do texto (amostragem).
        for (let k = 0; k <= 200; k++) {
          const x = a.x + (b.x - a.x) * (k / 200);
          const y = a.y + (b.y - a.y) * (k / 200);
          expect(!(x > x0 + 0.05 && x < x1 - 0.05 && y > y0 + 0.05 && y < y1 - 0.05), `traço (${a.x},${a.y})-(${b.x},${b.y}) cruza o texto DPS`).toBe(true);
        }
      }
    }
  });
});

describe('item 9: cotas e chamadas dos detalhes do preventivo', () => {
  it('o botijão P13 não fica sobre a cota de 90 cm (sete idiomas)', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const id = 'abrigo-gas' as const;
      const d = desenhoDoDetalhe({ kind: 'detalhePreventivo', detalhe: id }, definicaoDoDetalhePreventivo(id).escala, lang, ',');
      const textos = d.out.texts;
      const bot = textos.find((t) => t.text === textoPreventivo(lang, 'dg_botijao'))!;
      expect(bot).toBeDefined();
      const cota90 = textos.find((t) => t.text === '90 cm')!;
      expect(cota90).toBeDefined();
      const box = (t: typeof bot, w: number) => ({ x0: t.at.x, y0: t.at.y, x1: t.at.x + w, y1: t.at.y + t.sizeMm });
      const bw = bot.text.length * bot.sizeMm * 0.52;
      const cw = cota90.text.length * cota90.sizeMm * 0.52;
      // Texto da cota de 90 cm é girado; sua caixa aproximada é a faixa ao redor de x=cota90.at.x.
      const cb = (cota90.rotation ?? 0) === 90
        ? { x0: cota90.at.x - cota90.sizeMm, x1: cota90.at.x + 0.8, y0: cota90.at.y - cw / 2, y1: cota90.at.y + cw / 2 }
        : box(cota90, cw);
      const bb = box(bot, bw);
      const cruza = bb.x0 < cb.x1 && cb.x0 < bb.x1 && bb.y0 < cb.y1 && cb.y0 < bb.y1;
      expect(cruza, `${lang}: botijão sobre a cota`).toBe(false);
    }
  });

  it('a cota de 2,30 m tem linhas de extensão até o piso e até a base do bloco de emergência', () => {
    const id = 'placas-altura' as const;
    const escala = definicaoDoDetalhePreventivo(id).escala;
    const d = desenhoDoDetalhe({ kind: 'detalhePreventivo', detalhe: id }, escala, 'pt', ',');
    const cota = d.out.texts.find((t) => t.text.includes('2,30'))!;
    expect(cota).toBeDefined();
    const k = 1 / escala;
    const linhasHoriz = d.out.paths.filter((s) => s.pts.length === 2 && !s.closed && Math.abs(s.pts[0]!.y - s.pts[1]!.y) < 1e-6);
    // Cota vertical em mm reais: 2300 mm acima do piso; há extensão em y=0 e em y=2300 mm (convertidos para papel).
    const ys = linhasHoriz.map((s) => s.pts[0]!.y);
    expect(ys.some((y) => Math.abs(y - 0) < 1e-2 || Math.abs(y - (0 * k)) < 1e-2)).toBe(true);
    // Encontra o texto girado e as duas linhas na mesma faixa horizontal (extensões ligando objeto e cota).
    for (const yAlvo of [0, 2300]) {
      const linha = linhasHoriz.find((s) => Math.abs(s.pts[0]!.y - yAlvo * k) < 1.5);
      expect(linha, `sem extensão em y=${yAlvo}`).toBeDefined();
      expect(Math.abs(linha!.pts[1]!.x - linha!.pts[0]!.x)).toBeGreaterThan(10);
    }
  });
});

describe('itens 4, 5, 6 e 8: folhas automáticas dos modelos reais', () => {
  const home = process.env.HOME ?? '';
  const eleModelo = join(home, 'hestia-tools/julg-eletrica-031/ferr2/com-folhas.hestia.json');
  const hidModelo = join(home, 'hestia-tools/julg-hidro-031/s2/modelo-hidro.hestia.json');
  const temModelos = existsSync(eleModelo) && existsSync(hidModelo);

  it.skipIf(!temModelos)('detalhes juntos, formatos menores, centralizados e com >=55% de ocupação', () => {
    const base = migrateProject(JSON.parse(readFileSync(eleModelo, 'utf8'))) as Project;
    const p = regerarFolhasDeInstalacoes({ ...base, sheets: [] }, { lang: 'pt' });
    const folhas = projectSheets(p);
    const detalhes = folhas.filter((s) => s.viewports.some((v) => v.view.kind === 'detalhePreventivo'));
    expect(detalhes.length).toBeLessThanOrEqual(2);
    expect(detalhes.flatMap((s) => s.viewports).filter((v) => v.view.kind === 'detalhePreventivo')).toHaveLength(DETALHES_PREVENTIVO.length);
    for (const s of detalhes) {
      const inner = sheetInnerBox(s);
      const util = (inner.x1 - inner.x0) * (inner.y1 - inner.y0);
      const ocupado = s.viewports.reduce((a, v) => a + v.size.w * v.size.h, 0);
      expect(ocupado / util).toBeGreaterThanOrEqual(0.55);
      const xs = s.viewports.flatMap((v) => [v.at.x, v.at.x + v.size.w]);
      const ys = s.viewports.flatMap((v) => [v.at.y - 14, v.at.y + v.size.h]);
      expect((Math.min(...xs) + Math.max(...xs)) / 2).toBeCloseTo((inner.x0 + inner.x1) / 2, 4);
      expect((Math.min(...ys) + Math.max(...ys)) / 2).toBeCloseTo((inner.y0 + inner.y1) / 2, 4);
      const stamp = stampBoxOf(p, s);
      for (const v of s.viewports) expect(v.at.x < stamp.x + stamp.w && stamp.x < v.at.x + v.size.w && v.at.y - 14 < stamp.y + stamp.h && stamp.y < v.at.y + v.size.h).toBe(false);
    }
  }, 30000);

  it.skipIf(!temModelos)('nomes pelo conteúdo, sem MEP, unifilar e quadro de cargas juntos; plantas sem marcas/moldura e enquadradas pela obra', () => {
    const base = migrateProject(JSON.parse(readFileSync(eleModelo, 'utf8'))) as Project;
    const p = regerarFolhasDeInstalacoes({ ...base, sheets: [] }, { lang: 'pt' });
    const folhas = projectSheets(p);
    for (const s of folhas) {
      expect(s.name, s.number).not.toMatch(/MEP/i);
      expect(s.name).not.toMatch(/Quadro de cargas 1$|Tabelas e quadros|Tabelas MEP/);
    }
    for (const s of folhas) {
      const uni = s.viewports.filter((v) => v.view.kind === 'unifilar');
      for (const u of uni) {
        if (u.view.kind !== 'unifilar') continue;
        const qid = u.view.quadroId;
        expect(s.viewports.some((v) => v.view.kind === 'loadSchedule' && v.view.quadroId === qid)).toBe(true);
      }
    }
    for (const s of folhas) for (const v of s.viewports) {
      if (v.view.kind !== 'plan') continue;
      expect(v.showSectionMarks).toBe(false);
      expect(v.frame).toBe(false);
    }
    // Nenhuma folha hidráulica no modelo elétrico sem rede hidráulica.
    expect(folhas.some((s) => s.viewports.some((v) => v.view.kind === '3d' && s.name.toLowerCase().includes('hidro')))).toBe(false);
  });

  it.skipIf(!temModelos)('modelo hidráulico: legenda/quantitativo ao lado da planta, legenda sem elétrica, 3D com tubos', () => {
    const base = migrateProject(JSON.parse(readFileSync(hidModelo, 'utf8'))) as Project;
    const p = regerarFolhasDeInstalacoes({ ...base, sheets: [] }, { lang: 'pt' });
    const folhas = projectSheets(p);
    expect(folhas).toHaveLength(2);
    const plan = folhas[0]!;
    expect(plan.viewports.map((v) => v.view.kind)).toEqual(['plan', 'mepLegend', 'mepTable']);
    const plano = plan.viewports[0]!;
    for (const v of plan.viewports.slice(1)) {
      const sobrepoe = v.at.x < plano.at.x + plano.size.w && plano.at.x < v.at.x + v.size.w && v.at.y < plano.at.y + plano.size.h && plano.at.y < v.at.y + v.size.h;
      expect(sobrepoe).toBe(false);
      expect(v.at.x >= plano.at.x + plano.size.w || v.at.y >= plano.at.y + plano.size.h || v.at.y + v.size.h <= plano.at.y).toBe(true);
    }
    expect(plan.viewports[1]!.view.kind === 'mepLegend' && plan.viewports[1]!.view.part).toBe('hydraulic');
    const a102 = folhas[1]!;
    expect(a102.viewports.map((v) => v.view.kind)).toEqual(['tabelaDimensionamentoHidraulico', '3d']);
    const leg = mepSheetPartsOf(p, { ...plan.viewports[1]!, at: plan.viewports[1]!.at, size: plan.viewports[1]!.size }, plan.viewports[1]!.view, 'pt');
    const textos = leg.texts.map((t) => t.text);
    expect(textos).toContain(tr('pt', 'rn_sheet_legend_hydraulic'));
    expect(textos).not.toContain('Fase');
    expect(textos).not.toContain('Neutro');
  });

  it('planta automática ignora o lote inteiro e folha hidráulica sem rede não ganha 3D nem tabela vazia', () => {
    const p = createEmptyProject('lote');
    p.elements.w1 = { id: 'w1', kind: 'wall', typeId: 'wt_alv14', levelId: L0, a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, order: 1 } as never;
    p.elements.w2 = { id: 'w2', kind: 'wall', typeId: 'wt_alv14', levelId: L0, a: { x: 4, y: 0 }, b: { x: 4, y: 3 }, order: 2 } as never;
    p.elements.w3 = { id: 'w3', kind: 'wall', typeId: 'wt_alv14', levelId: L0, a: { x: 4, y: 3 }, b: { x: 0, y: 3 }, order: 3 } as never;
    p.elements.w4 = { id: 'w4', kind: 'wall', typeId: 'wt_alv14', levelId: L0, a: { x: 0, y: 3 }, b: { x: 0, y: 0 }, order: 4 } as never;
    p.elements.lote = { id: 'lote', kind: 'lot', levelId: L0, contorno: [{ x: -500, y: -500 }, { x: 500, y: -500 }, { x: 500, y: 500 }, { x: -500, y: 500 }], lados: [] } as never;
    p.componentFamilies = { [fam('fam_tomada_2p_t').id]: fam('fam_tomada_2p_t'), [fam('fam_quadro_distribuicao_eletrico').id]: fam('fam_quadro_distribuicao_eletrico') };
    p.elements.t1 = comp('t1', 'fam_tomada_2p_t', { x: 2, y: 1.5 });
    p.elements.qd = comp('qd', 'fam_quadro_distribuicao_eletrico', { x: 1, y: 1 });
    p.circuitosEletricos = { c1: { id: 'c1', nome: 'C1', tipo: 'tomadas_uso_geral', quadroId: 'qd', tensao: 127, cor: '#d9480f', pontos: [{ componenteId: 't1', potenciaVA: 600 }] } };
    p.quadrosEletricos = { qd: { id: 'qd', nome: 'QD 1' } };
    p.planViews = [
      { id: 'pv_e', levelId: L0, discipline: 'eletrico', name: 'Elétrica' },
      { id: 'pv_h', levelId: L0, discipline: 'hidrossanitario', name: 'Hidro' },
    ];
    const novo = regerarFolhasDeInstalacoes({ ...p, sheets: [] }, { lang: 'pt' });
    const planos = projectSheets(novo).flatMap((s) => s.viewports).filter((v) => v.view.kind === 'plan');
    expect(planos.length).toBeGreaterThanOrEqual(1);
    const el = planos.find((v) => v.view.kind === 'plan' && v.view.planId === 'pv_e')!;
    // Planta elétrica em 1:50 (20 mm por metro), recortada na casa com 0,4 m de folga de cada lado.
    expect(el.size.w).toBeCloseTo(4.8 * 20 + 20, 5);
    expect(el.size.h).toBeCloseTo(3.8 * 20 + 20, 5);
    expect(el.showSectionMarks).toBe(false);
    expect(el.frame).toBe(false);
    expect(projectSheets(novo).flatMap((s) => s.viewports).some((v) => v.view.kind === '3d')).toBe(false);
    expect(projectSheets(novo).flatMap((s) => s.viewports).some((v) => v.view.kind === 'mepTable' && v.view.table === 'hidraulico')).toBe(false);
  });
});
