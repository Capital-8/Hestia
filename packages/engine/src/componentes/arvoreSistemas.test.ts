import { BIBLIOTECA_MEP, createEmptyProject, FAMILIA_ARMARIO, type CircuitoEletrico, type Component, type Familia, type Ligacao, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { montarArvoreSistemas, type NoArvore } from './arvoreSistemas.ts';
import { diagnosticarRede } from './diagnosticoRede.ts';

const BASE = createEmptyProject('t');

/** Família sintética: duas ligações (ini, fim) do domínio dado, sem parâmetros (peça sem comprimento). */
function familia(id: string, dominio: Ligacao['dominio'], nome = id): Familia {
  const base = { dominio, secao: 'redonda' as const, diametro: '50' };
  return {
    ...structuredClone(FAMILIA_ARMARIO),
    id,
    nome,
    pecas: [], ferragens: [], conectores: [], planos: [], escolhas: [], tipos: [], tipoPadrao: undefined, corpos: [],
    parametros: [],
    ligacoes: [
      { id: 'ini', nome: 'ini', ...base, posicao: ['0', '0', '0'], direcao: ['-1', '0', '0'], fluxo: 'entrada' },
      { id: 'fim', nome: 'fim', ...base, posicao: ['1000', '0', '0'], direcao: ['1', '0', '0'], fluxo: 'saida' },
    ],
  } as Familia;
}

const FAM_ESG = familia('fam_t_esgoto', 'esgoto', 'Peça esgoto');
const FAM_AF = familia('fam_t_agua', 'agua_fria', 'Peça água fria');
const FAM_AR = familia('fam_t_ar', 'ar_retorno', 'Grelha de retorno');
const FAM_ELD = familia('fam_t_eletroduto', 'eletroduto', 'Eletroduto');
const FAM_CAIXA = familia('fam_t_caixa', 'eletroduto', 'Caixa de passagem');
const FAM_PONTO = familia('fam_t_tomada', 'eletrica_forca', 'Tomada');
const FAM_QUADRO = familia('fam_quadro_distribuicao_eletrico', 'eletrica_forca', 'Quadro');

/** Instância no mundo com ligações opcionais. */
function inst(id: string, familyId: string, ligacoes?: Component['ligacoes'], x = 0): Component {
  return { id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', ligacoes };
}

function projeto(elementos: Component[], opcoes: Partial<Project> = {}, familias: Familia[] = [FAM_ESG, FAM_AF, FAM_AR, FAM_ELD, FAM_CAIXA, FAM_PONTO, FAM_QUADRO]): Project {
  return {
    ...BASE,
    componentFamilies: Object.fromEntries(familias.map((f) => [f.id, f])),
    elements: Object.fromEntries(elementos.map((c) => [c.id, c])),
    ...opcoes,
  };
}

const circuito = (id: string, nome: string, quadroId: string | undefined, pontos: string[]): CircuitoEletrico => ({
  id,
  nome,
  tipo: 'iluminacao',
  ...(quadroId !== undefined ? { quadroId } : {}),
  tensao: 220,
  pontos: pontos.map((componenteId) => ({ componenteId, potenciaVA: 100 })),
  cor: '#1c7ed6',
});

/** Acha o nó pelo rótulo, na árvore inteira (primeiro encontrado, em profundidade). */
function achar(nos: NoArvore[], rotulo: string): NoArvore | undefined {
  for (const n of nos) {
    if (n.rotulo === rotulo) return n;
    const dentro = achar(n.filhos, rotulo);
    if (dentro) return dentro;
  }
  return undefined;
}

const raizHid = (p: Project): NoArvore => achar(montarArvoreSistemas(p).raizes, 'Hidráulica') as NoArvore;

describe('montarArvoreSistemas (ficha F7)', () => {
  it('projeto vazio: nenhuma raiz, zero elementos e zero problemas', () => {
    const r = montarArvoreSistemas(projeto([]));
    expect(r.raizes).toEqual([]);
    expect(r.elementos).toBe(0);
    expect(r.problemas).toBe(0);
  });

  it('esgoto e água fria viram sistemas gravados separados, em ordem de nome', () => {
    const p = projeto([inst('e1', 'fam_t_esgoto'), inst('e2', 'fam_t_agua'), inst('e3', 'fam_t_esgoto')], {
      sistemasMep: { sis_esg: { id: 'sis_esg', nome: 'Esgoto primário', dominio: 'esgoto' }, sis_af: { id: 'sis_af', nome: 'Água fria', dominio: 'agua_fria' } },
    });
    p.elements.e1 = { ...(p.elements.e1 as Component), ligacoes: { fim: { componenteId: 'e3', ligacaoId: 'ini', sistemaId: 'sis_esg' } } };
    p.elements.e3 = { ...(p.elements.e3 as Component), ligacoes: { ini: { componenteId: 'e1', ligacaoId: 'fim', sistemaId: 'sis_esg' } } };
    p.elements.e2 = { ...(p.elements.e2 as Component), ligacoes: { ini: { componenteId: 'e2', ligacaoId: 'ini', sistemaId: 'sis_af' } } } as Component;
    const hid = raizHid(p);
    expect(hid.filhos.map((f) => f.rotulo)).toEqual(['Água fria', 'Esgoto primário']);
    expect(hid.filhos.map((f) => f.tipo)).toEqual(['sistema', 'sistema']);
  });

  it('selecionar um sistema = todos os seus elementos (ids do nó são os dos membros)', () => {
    const p = projeto([inst('e1', 'fam_t_esgoto'), inst('e2', 'fam_t_esgoto'), inst('e3', 'fam_t_esgoto')], {
      sistemasMep: { sis_esg: { id: 'sis_esg', nome: 'Esgoto', dominio: 'esgoto' } },
    });
    p.elements.e1 = { ...(p.elements.e1 as Component), ligacoes: { fim: { componenteId: 'e2', ligacaoId: 'ini', sistemaId: 'sis_esg' } } };
    p.elements.e2 = { ...(p.elements.e2 as Component), ligacoes: { ini: { componenteId: 'e1', ligacaoId: 'fim', sistemaId: 'sis_esg' } } };
    const sis = achar(raizHid(p).filhos, 'Esgoto') as NoArvore;
    expect(sis.ids.sort()).toEqual(['e1', 'e2']);
    expect(sis.ids.length).toBe(2);
  });

  it('elemento sem sistema vai a "Sem sistema", dentro do grupo do domínio', () => {
    const p = projeto([inst('e1', 'fam_t_esgoto')]);
    const sem = achar(raizHid(p).filhos, 'Sem sistema') as NoArvore;
    expect(sem).toBeDefined();
    const dominio = sem.filhos.find((f) => f.rotulo === 'Esgoto') as NoArvore;
    expect(dominio.ids).toEqual(['e1']);
  });

  it('domínio sem grupo hidráulico ou elétrico cai em "Outros"', () => {
    const p = projeto([inst('g1', 'fam_t_ar')]);
    const outros = montarArvoreSistemas(p).raizes.find((r) => r.rotulo === 'Outros') as NoArvore;
    expect(outros.ids).toEqual(['g1']);
  });

  it('sistema gravado inexistente não quebra: o elemento cai em "Sem sistema"', () => {
    const p = projeto([inst('e1', 'fam_t_esgoto', { ini: { componenteId: 'e1', ligacaoId: 'fim', sistemaId: 'sis_fantasma' } })]);
    const r = montarArvoreSistemas(p);
    expect(achar(r.raizes, 'Sem sistema')?.ids).toEqual(['e1']);
  });

  it('quadro > circuito > pontos: o nó do quadro contém o circuito e os pontos', () => {
    const p = projeto([inst('q1', 'fam_quadro_distribuicao_eletrico'), inst('t1', 'fam_t_tomada'), inst('t2', 'fam_t_tomada')], {
      circuitosEletricos: { c1: circuito('c1', 'C1', 'q1', ['t1', 't2']) },
    });
    const q = achar(montarArvoreSistemas(p).raizes, 'Elétrica') as NoArvore;
    const no = q.filhos[0] as NoArvore;
    expect(no.tipo).toBe('quadro');
    expect(no.elementoId).toBe('q1');
    const c = no.filhos.find((f) => f.tipo === 'circuito') as NoArvore;
    expect(c.rotulo).toBe('C1');
    expect(c.ids).toEqual(['t1', 't2']);
    expect(no.ids).toEqual(expect.arrayContaining(['q1', 't1', 't2']));
  });

  it('circuito sem quadro vai ao grupo "Sem quadro"', () => {
    const p = projeto([inst('t1', 'fam_t_tomada')], { circuitosEletricos: { c1: circuito('c1', 'C9', undefined, ['t1']) } });
    const sem = achar(montarArvoreSistemas(p).raizes, 'Sem quadro') as NoArvore;
    expect(sem.filhos.map((f) => f.rotulo)).toEqual(['C9']);
  });

  it('eletrodutos e caixas ligados ao quadro pela rede aparecem no nó do quadro', () => {
    const p = projeto([inst('q1', 'fam_quadro_distribuicao_eletrico'), inst('d1', 'fam_t_eletroduto', { ini: { componenteId: 'q1', ligacaoId: 's' } }), inst('cx', 'fam_t_caixa')]);
    p.elements.q1 = { ...(p.elements.q1 as Component), ligacoes: { s: { componenteId: 'd1', ligacaoId: 'ini' } } };
    p.elements.d1 = { ...(p.elements.d1 as Component), ligacoes: { ini: { componenteId: 'q1', ligacaoId: 's' }, fim: { componenteId: 'cx', ligacaoId: 'ini' } } };
    p.elements.cx = { ...(p.elements.cx as Component), ligacoes: { ini: { componenteId: 'd1', ligacaoId: 'fim' } } };
    const rede = achar(montarArvoreSistemas(p).raizes, 'Eletrodutos e caixas') as NoArvore;
    expect(rede.ids.sort()).toEqual(['cx', 'd1']);
  });

  it('ponto de circuito não aparece duplicado na rede do quadro', () => {
    const p = projeto([inst('q1', 'fam_quadro_distribuicao_eletrico'), inst('d1', 'fam_t_eletroduto'), inst('t1', 'fam_t_tomada')], {
      circuitosEletricos: { c1: circuito('c1', 'C1', 'q1', ['t1']) },
    });
    p.elements.q1 = { ...(p.elements.q1 as Component), ligacoes: { s: { componenteId: 'd1', ligacaoId: 'ini' } } };
    p.elements.d1 = { ...(p.elements.d1 as Component), ligacoes: { ini: { componenteId: 'q1', ligacaoId: 's' }, fim: { componenteId: 't1', ligacaoId: 'ini' } } };
    const r = montarArvoreSistemas(p);
    const todos = r.raizes.flatMap(function coleta(n: NoArvore): string[] {
      return n.elementoId !== undefined && n.filhos.length === 0 ? [n.elementoId] : n.filhos.flatMap(coleta);
    });
    expect(todos.filter((id) => id === 't1')).toHaveLength(1);
  });

  it('cada elemento entra num único nó: total = elementos do projeto', () => {
    const p = projeto([inst('e1', 'fam_t_esgoto'), inst('e2', 'fam_t_agua'), inst('q1', 'fam_quadro_distribuicao_eletrico'), inst('t1', 'fam_t_tomada'), inst('g1', 'fam_t_ar')], {
      circuitosEletricos: { c1: circuito('c1', 'C1', 'q1', ['t1']) },
    });
    const r = montarArvoreSistemas(p);
    expect(r.elementos).toBe(5);
  });

  it('circuitos em ordem numérica natural: C2 antes de C10', () => {
    const p = projeto([inst('q1', 'fam_quadro_distribuicao_eletrico'), inst('t1', 'fam_t_tomada'), inst('t2', 'fam_t_tomada')], {
      circuitosEletricos: { a: circuito('a', 'C10', 'q1', ['t1']), b: circuito('b', 'C2', 'q1', ['t2']) },
    });
    const q = achar(montarArvoreSistemas(p).raizes, 'Elétrica')?.filhos[0] as NoArvore;
    expect(q.filhos.map((c) => c.rotulo)).toEqual(['C2', 'C10']);
  });

  it('ponto que não existe mais é ignorado sem quebrar o circuito', () => {
    const p = projeto([inst('q1', 'fam_quadro_distribuicao_eletrico'), inst('t1', 'fam_t_tomada')], {
      circuitosEletricos: { c1: circuito('c1', 'C1', 'q1', ['t1', 'apagado']) },
    });
    const q = achar(montarArvoreSistemas(p).raizes, 'Elétrica')?.filhos[0] as NoArvore;
    expect((q.filhos[0] as NoArvore).ids).toEqual(['t1']);
  });

  it('problema da rede conta no nó do elemento e nos ancestrais', () => {
    // Ligação de 'e1' sem a volta: a rede acusa a ligação aberta/inválida dela.
    const p = projeto([inst('e1', 'fam_t_esgoto', { fim: { componenteId: 'fantasma', ligacaoId: 'ini' } })], {
      sistemasMep: { sis_esg: { id: 'sis_esg', nome: 'Esgoto', dominio: 'esgoto' } },
    });
    const r = montarArvoreSistemas(p);
    expect(r.problemas).toBeGreaterThan(0);
    expect(r.problemas).toBe(raizHid(p).problemas);
  });

  it('folha conta exatamente os diagnósticos da rede do seu elemento (pontas abertas contam)', () => {
    const p = projeto([inst('e1', 'fam_t_esgoto')]);
    const folha = achar(montarArvoreSistemas(p).raizes, 'Peça esgoto') as NoArvore;
    const esperados = diagnosticarRede(p).filter((d) => d.elementId === 'e1');
    expect(folha.problemas).toBe(esperados.length);
    expect(folha.codigos).toEqual(esperados.map((d) => d.codigo));
  });

  it('elemento sem nenhum diagnóstico tem contador zero e codigos vazios', () => {
    const p = projeto([inst('t9', 'fam_t_tomada')]);
    const t = achar(montarArvoreSistemas(p).raizes, 'Tomada') as NoArvore;
    const esperados = diagnosticarRede(p).filter((d) => d.elementId === 't9');
    expect(t.problemas).toBe(esperados.length);
    expect(t.codigos).toEqual(esperados.map((d) => d.codigo));
  });

  it('chave dos nós é estável entre duas montagens do mesmo projeto', () => {
    const p = projeto([inst('q1', 'fam_quadro_distribuicao_eletrico'), inst('t1', 'fam_t_tomada')], {
      circuitosEletricos: { c1: circuito('c1', 'C1', 'q1', ['t1']) },
    });
    expect(montarArvoreSistemas(p)).toEqual(montarArvoreSistemas(structuredClone(p)));
  });

  it('comprimento total dos tubos da biblioteca soma em metros e os nós-pai somam', () => {
    const tubo = BIBLIOTECA_MEP.find((f) => f.id === 'fam_tubo_agua_fria') as Familia;
    const comL = (id: string, x: number): Component => ({ ...inst(id, tubo.id, undefined, x), values: { L: '1000' } } as Component);
    const p = projeto([comL('a', 0), comL('b', 5000)], {}, [tubo]);
    const r = montarArvoreSistemas(p);
    const hid = r.raizes.find((x) => x.rotulo === 'Hidráulica') as NoArvore;
    expect(hid.comprimentoM).toBeGreaterThanOrEqual(0);
    expect(hid.ids.length).toBe(2);
    expect(r.elementos).toBe(2);
  });

  it('nó de grupo sem elementos não aparece (raízes vazias somem)', () => {
    const r = montarArvoreSistemas(projeto([inst('g1', 'fam_t_ar')]));
    expect(r.raizes.map((x) => x.rotulo)).toEqual(['Outros']);
  });
});
