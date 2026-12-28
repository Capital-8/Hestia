import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Project } from '@hestia/model';
import { allCommands } from './commandSearch.ts';
import { contextTab } from './context.ts';
import { prioridadeDoPainel } from './panelPriority.ts';
import { txt, type RibbonItem, type RibbonPanel, type RibbonTab } from './model.ts';
import { TABS, TAB_ORDER } from './tabs.ts';

/*
 * Decisão do dono (12/12): aba Sistemas por disciplina, no padrão da aba Arquitetura (ferramenta grande + pilha de três
 * pequenas ao lado + "Mais ▾" do grupo), aba Analisar logo depois e aba contextual de Tubo/Eletroduto. Nenhum id de
 * ação/ferramenta some: o que sai do grupo continua no "Mais", na aba Analisar ou na busca de comandos.
 */

const aba = (id: RibbonTab['id']): RibbonTab => {
  const t = TABS.find((x) => x.id === id);
  if (!t) throw new Error(`aba ausente: ${id}`);
  return t;
};

const painel = (id: string): RibbonPanel => {
  const p = aba('sistemas').panels.find((x) => x.id === id);
  if (!p) throw new Error(`painel ausente: ${id}`);
  return p;
};

/** Folhas com a travessia completa (pilhas, menus divididos e o "Mais ▾" do grupo). */
const folhas = (items: readonly RibbonItem[]): RibbonItem[] =>
  items.flatMap((it) => (it.kind === 'stack' ? folhas(it.items) : it.kind === 'split' ? [it.main, ...folhas(it.menu)] : [it]));

const idDe = (it: RibbonItem): string | null =>
  it.kind === 'tool' ? `tool:${it.tool}` : it.kind === 'action' ? `act:${it.action}` : null;

const rotuloDe = (it: RibbonItem): string | null =>
  it.kind === 'tool' || it.kind === 'action' || it.kind === 'soon' || it.kind === 'option'
    ? txt(it.label ?? { pt: '', en: '' }, 'pt')
    : null;

/** Todos os ids alcançáveis em qualquer aba fixa (a contextual não entra na busca de comandos). */
const idsDeTodasAsAbas = (): Set<string> => new Set(TABS.flatMap((tb) => tb.panels.flatMap((p) => folhas(p.items))).map(idDe).filter((x): x is string => x !== null));

describe('aba Sistemas por disciplina (12/12)', () => {
  it('grupos na ordem Hidráulica, Elétrico, Incêndio, HVAC, Ligações (Guia e Plantas antes)', () => {
    expect(aba('sistemas').panels.map((p) => p.id)).toEqual([
      'sis-guia', 'sis-plantas', 'sis-hidraulica', 'sis-eletrico', 'sis-incendio', 'sis-hvac', 'sis-ligacoes', 'sis-mecanico',
    ]);
  });

  it('cada grupo começa com ferramenta grande e tem pilha de três pequenas ao lado (Elétrico: duas)', () => {
    for (const id of ['sis-hidraulica', 'sis-eletrico', 'sis-incendio', 'sis-hvac', 'sis-ligacoes']) {
      const p = painel(id);
      const primeiro = p.items[0]!;
      expect(primeiro.kind === 'tool' || primeiro.kind === 'action' || primeiro.kind === 'soon', id).toBe(true);
      expect('size' in primeiro ? primeiro.size : null, id).toBe('large');
      const primeiraPilha = p.items.find((it) => it.kind === 'stack');
      expect(primeiraPilha, id).toBeDefined();
      if (primeiraPilha?.kind !== 'stack') continue;
      // Elétrico: o Quadro de distribuição saiu da pilha e virou botão grande (0.3.0), por isso são duas pequenas
      expect(primeiraPilha.items, id).toHaveLength(id === 'sis-eletrico' ? 2 : 3);
      for (const pequeno of primeiraPilha.items) {
        expect(pequeno.kind === 'tool' || pequeno.kind === 'action' || pequeno.kind === 'soon' || pequeno.kind === 'option', id).toBe(true);
        expect('size' in pequeno ? pequeno.size : null, id).toBe('small');
      }
    }
  });

  it('Hidráulica e Elétrico têm a segunda ferramenta grande do grupo', () => {
    for (const id of ['sis-hidraulica', 'sis-eletrico']) {
      const grandes = painel(id).items.filter((it) => (it.kind === 'tool' || it.kind === 'action') && it.size === 'large');
      expect(grandes.length, id).toBeGreaterThanOrEqual(2);
    }
  });

  it('cada grupo tem o "Mais ▾" próprio com o restante pedido', () => {
    const mais = (id: string): RibbonItem => {
      const item = painel(id).items.find((it) => it.kind === 'split' && txt(it.label ?? { pt: '', en: '' }, 'pt') === 'Mais');
      if (!item) throw new Error(`sem Mais: ${id}`);
      return item;
    };
    const rotulos = (id: string): string[] => folhas([mais(id)]).map(rotuloDe).filter((r): r is string => r !== null);

    expect(rotulos('sis-hidraulica')).toEqual(expect.arrayContaining([
      'Caixa de gordura', 'Sifão', 'Tubo flexível', 'Acessórios', 'Barrilete', 'Catálogo de tubos', 'Famílias hidráulicas',
    ]));
    expect(rotulos('sis-eletrico')).toEqual(expect.arrayContaining([
      'Bandeja/eletrocalha', 'Dados e telefone', 'Equipamento elétrico', 'Famílias elétricas',
    ]));
    // premissa atualizada: liberado pelo dono 12/12 (a grade de chuveiros fica só como "Sprinkler" na pilha; saiu do "Mais ▾")
    expect(rotulos('sis-incendio')).toEqual(expect.arrayContaining([
      'Alarme', 'Iluminação de emergência', 'Rota de fuga', 'Placas',
    ]));
    expect(rotulos('sis-hvac')).toEqual(expect.arrayContaining(['Tubo flexível', 'Acessórios', 'Famílias de HVAC']));
    expect(rotulos('sis-ligacoes')).toEqual(expect.arrayContaining(['Aparar/estender', 'Unir', 'Reaplicar tipo']));
  });

  it('Elétrico: tomada e interruptor pequenos e "Dispositivo ▾" com os demais pontos (único agrupador fora do Mais)', () => {
    const p = painel('sis-eletrico');
    const pequenos = p.items.filter((it) => it.kind === 'stack').flatMap((it) => (it.kind === 'stack' ? it.items : []));
    expect(pequenos.map(idDe)).toEqual(expect.arrayContaining(['act:pontoTomada', 'act:pontoInterruptor']));
    const dispositivo = p.items.find((it) => it.kind === 'split' && txt(it.label ?? { pt: '', en: '' }, 'pt') === 'Dispositivo');
    expect(dispositivo?.kind).toBe('split');
    if (dispositivo?.kind !== 'split') return;
    expect(folhas(dispositivo.menu).map(idDe)).toEqual(expect.arrayContaining([
      'act:pontoTomadaEspecifica', 'act:pontoInterruptorParalelo', 'act:pontoTv', 'act:pontoSensor',
    ]));
  });

  it('o sistema do Tubo não vira botão: Água fria/quente, Esgoto, Ventilação, Pluvial, Gás e Incêndio só no painel de propriedades', () => {
    const rotulos = aba('sistemas').panels.flatMap((p) => folhas(p.items)).map(rotuloDe).filter((r): r is string => r !== null);
    for (const sistema of ['Água fria', 'Água quente', 'Esgoto', 'Ventilação', 'Pluvial', 'Gás']) {
      expect(rotulos, sistema).not.toContain(sistema);
    }
  });

  it('nenhum id de ação ou ferramenta da aba antiga foi removido', () => {
    const ids = idsDeTodasAsAbas();
    const antigos = [
      'act:proximoPasso',
      'act:ligarTodasPortas', 'act:aparelhoSanitario', 'act:familiasHidro', 'act:verificarRede', 'act:pecasDoTipo',
      'act:notasProjeto', 'act:catalogoMep', 'act:quantitativosHidraulicos', 'act:navegadorSistemas', 'act:etiquetasMep', 'act:plantaHidro',
      'act:pontoTomada', 'act:pontoTomadaDupla', 'act:pontoTomadaEspecifica', 'act:pontoInterruptorParalelo', 'act:pontoTv',
      'act:pontoDados', 'act:pontoTelefone', 'act:pontoSensor', 'act:pontoQuadro', 'act:pontoInterruptor', 'act:circuitos',
      'act:lightFixture', 'act:familiasEletrico', 'act:conferirEletrica', 'act:quantitativosEletricos', 'act:quadroDeCargas',
      'act:tabelasDimensionamento', 'act:plantaEletrico', 'act:familiasHvac', 'act:plantaHvac',
      'act:incendioPreparar', 'act:incendioAdicionarDisciplina', 'act:incExtintorPqs4', 'act:incExtintorPqs6', 'act:incExtintorPqs12',
      'act:incExtintorCo2_4', 'act:incExtintorCo2_6', 'act:incExtintorAgua10', 'act:incPlacaSaida', 'act:incPlacaExtintor',
      'act:incPlacaHidrante', 'act:incPlacaAlarme', 'act:incPlacaSeta', 'act:incMostrarCobertura', 'act:incConferirExtintores',
      'act:incHidranteAbrigo', 'act:incHidranteMangotinho', 'act:incHidranteRecalque', 'act:incMostrarAlcance',
      'act:incConferirHidrantes', 'act:incConferirChuveiros', 'act:incDetectorFumaca', 'act:incDetectorTemperatura',
      'act:incAcionador', 'act:incAvisador', 'act:incCentralAlarme', 'act:incBlocoEmergencia', 'act:incConferirAlarme',
      'act:incSugerirPlacas', 'act:incConferirRotas',
      'tool:tubo', 'tool:eletroduto', 'tool:ligar', 'tool:pecaLinha', 'tool:bandeja', 'tool:interruptor', 'tool:gradeAmbiente', 'tool:rotaFuga',
    ];
    for (const id of antigos) expect(ids.has(id), id).toBe(true);
  });

  it('Hidráulica e Elétrico são os últimos a recolher; os grupos da direita saem antes', () => {
    for (const id of ['sis-hidraulica', 'sis-eletrico']) {
      expect(prioridadeDoPainel(id)).toBeGreaterThan(prioridadeDoPainel('sis-incendio'));
      expect(prioridadeDoPainel(id)).toBeGreaterThan(prioridadeDoPainel('sis-hvac'));
      expect(prioridadeDoPainel(id)).toBeGreaterThan(prioridadeDoPainel('sis-ligacoes'));
    }
  });
});

describe('aba Analisar depois de Sistemas', () => {
  it('só a Infraestrutura (em breve) fica entre as duas', () => {
    // premissa atualizada: aba Infraestrutura aprovada pelo dono para a 0.3.0, entre Sistemas e Analisar
    expect(TAB_ORDER.slice(TAB_ORDER.indexOf('sistemas'), TAB_ORDER.indexOf('analisar') + 1)).toEqual(['sistemas', 'infraestrutura', 'analisar']);
  });

  it('reúne verificação, dimensionamento, quadros, diagrama, circuitos, quantitativos, navegador, notas e peças do tipo', () => {
    const ids = new Set(aba('analisar').panels.flatMap((p) => folhas(p.items)).map(idDe));
    for (const id of [
      'act:verificarRede', 'act:conferirEletrica', 'act:tabelasDimensionamento', 'act:quadroDeCargas', 'act:diagramaUnifilar',
      'act:circuitos', 'act:quantitativosEletricos', 'act:quantitativosHidraulicos', 'act:navegadorSistemas',
      'act:etiquetasMep', 'act:notasProjeto', 'act:pecasDoTipo',
    ]) expect(ids.has(id), id).toBe(true);
  });
});

describe('aba contextual de Tubo/Eletroduto', () => {
  const projetoCom = (familiaId: string, id: string): Project => {
    const p = createEmptyProject('ctx-rede');
    const familia = structuredClone(familiaDaBiblioteca(familiaId)!);
    p.componentFamilies = { [familia.id]: familia };
    p.elements[id] = {
      id, kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1,
      x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '',
    } as never;
    return p;
  };

  it('tubo selecionado abre "Modificar | Tubo" com bitola, declividade, sistema, peça em linha e reaplicar', () => {
    const abaCtx = contextTab('select', ['t1'], projetoCom('fam_tubo_esgoto', 't1'));
    expect(abaCtx?.key).toBe('sel:tubo');
    expect(txt(abaCtx!.tab.label, 'pt')).toBe('Modificar | Tubo');
    const ctxPanel = abaCtx!.tab.panels.find((p) => p.id === 'ctx-tubo');
    expect(ctxPanel).toBeDefined();
    expect(folhas(ctxPanel!.items).map(idDe)).toEqual(expect.arrayContaining([
      'act:quantitativosHidraulicos', 'act:aplicarBitola', 'act:notasProjeto', 'act:editarSistemaMep', 'tool:pecaLinha', 'act:reaplicarTipo',
    ]));
  });

  it('eletroduto selecionado abre "Modificar | Eletroduto" com bitola, sistema, peça em linha e reaplicar (sem declividade)', () => {
    const abaCtx = contextTab('select', ['e1'], projetoCom('fam_eletroduto_rigido', 'e1'));
    expect(abaCtx?.key).toBe('sel:eletroduto');
    expect(txt(abaCtx!.tab.label, 'en')).toBe('Modify | Conduit');
    const ctxPanel = abaCtx!.tab.panels.find((p) => p.id === 'ctx-eletroduto');
    expect(ctxPanel).toBeDefined();
    const acoes = folhas(ctxPanel!.items).map(idDe);
    expect(acoes).toEqual(expect.arrayContaining(['act:quantitativosEletricos', 'act:editarSistemaMep', 'tool:pecaLinha', 'act:reaplicarTipo']));
    expect(acoes).not.toContain('act:notasProjeto');
    expect(acoes).not.toContain('act:aplicarBitola');
  });

  it('outra peça selecionada continua na aba contextual genérica', () => {
    const p = projetoCom('fam_caixa_4x2', 'c1');
    const abaCtx = contextTab('select', ['c1'], p);
    expect(abaCtx?.key).toBe('sel:component');
  });
});

describe('busca de comandos continua achando tudo', () => {
  it('inclui os rótulos novos e os nomes das bibliotecas', () => {
    const comandos = allCommands('pt');
    const rotulos = comandos.map((c) => c.label);
    for (const rotulo of ['Diagrama unifilar', 'Aplicar bitola', 'Reaplicar tipo', 'Caixa de passagem', 'Conexão', 'Ralo', 'Famílias hidráulicas', 'Dispositivos elétricos', 'Dutos e difusores', 'Grade no ambiente']) {
      expect(rotulos, rotulo).toContain(rotulo);
    }
    const ids = new Set(comandos.map((c) => c.id));
    for (const id of ['act:diagramaUnifilar', 'act:aplicarBitola', 'act:editarSistemaMep', 'act:reaplicarTipo', 'act:caixaPassagem']) {
      expect(ids.has(id), id).toBe(true);
    }
  });
});
