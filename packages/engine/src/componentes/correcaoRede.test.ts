import { createEmptyProject, familiaDaBiblioteca, FAMILIA_ARMARIO, ID_QUADRO_ELETRICO, ProjectStore, type Component, type Familia, type Ligacao, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { planejarCorrecao, type PlanoCorrecao } from './correcaoRede.ts';
import { addPeca, addTubo, aplicarPlano, comp, ESG, joelhoComReducaoColada, ligar, novaLoja, recuosDe, SOL, type V3 } from './correcaoRedeFixtures.ts';
import { diagnosticarRede, type CodigoDiagnostico, type Diagnostico } from './diagnosticoRede.ts';

/* Correção guiada dos avisos da Verificar rede (ficha F10): plano, aplicação em um passo de desfazer e diagnóstico limpo. */

const codigos = (p: Project): CodigoDiagnostico[] => diagnosticarRede(p).map((d) => d.codigo);
const achar = (p: Project, codigo: CodigoDiagnostico, f: (d: Diagnostico) => boolean = () => true): Diagnostico => {
  const d = diagnosticarRede(p).find((x) => x.codigo === codigo && f(x));
  if (!d) throw new Error('sem aviso ' + codigo);
  return d;
};
const plano = (p: Project, d: Diagnostico): PlanoCorrecao => {
  const r = planejarCorrecao(p, d);
  if (!r.ok) throw new Error('sem correção: ' + r.motivo);
  return r.plano;
};
const motivo = (p: Project, d: Diagnostico): string => {
  const r = planejarCorrecao(p, d);
  if (r.ok) throw new Error('havia correção: ' + r.plano.descricao);
  return r.motivo;
};
/** Aplica, confere que o aviso sumiu e que um Ctrl+Z devolve o projeto de antes. */
function corrige(s: ProjectStore, d: Diagnostico): PlanoCorrecao {
  const antes = s.project;
  const pl = plano(s.project, d);
  aplicarPlano(s, pl.comandos);
  expect(diagnosticarRede(s.project).some((x) => x.codigo === d.codigo && x.elementId === d.elementId && x.ligacaoId === d.ligacaoId)).toBe(false);
  s.undo();
  expect(s.project).toEqual(antes);
  aplicarPlano(s, pl.comandos);
  return pl;
}

// ---- famílias sintéticas -------------------------------------------------------------------------------------------------
const BASE = createEmptyProject('t');
function familia(id: string, o: { dominio?: Ligacao['dominio']; diametro?: string } = {}): Familia {
  const b = { dominio: o.dominio ?? 'esgoto', secao: 'redonda' as const, diametro: o.diametro ?? '50' };
  return {
    ...structuredClone(FAMILIA_ARMARIO), id, nome: id, pecas: [], ferragens: [], conectores: [], planos: [], escolhas: [], tipos: [], tipoPadrao: undefined, corpos: [], parametros: [],
    ligacoes: [
      { id: 'ini', nome: 'ini', ...b, posicao: ['0', '0', '0'], direcao: ['-1', '0', '0'], fluxo: 'entrada' },
      { id: 'fim', nome: 'fim', ...b, posicao: ['1000', '0', '0'], direcao: ['1', '0', '0'], fluxo: 'saida' },
    ],
  };
}
const inst = (id: string, x: number, familyId: string, ligacoes?: Component['ligacoes']): Component => ({ id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 0, x, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', ligacoes });
const loja = (instancias: Component[], familias: Familia[]): ProjectStore =>
  new ProjectStore({ ...BASE, componentFamilies: Object.fromEntries(familias.map((f) => [f.id, f])), elements: Object.fromEntries(instancias.map((c) => [c.id, c])) });

describe('conexão afastada', () => {
  const afastadas = (): ProjectStore => loja([inst('a', 0, 't', { fim: { componenteId: 'b', ligacaoId: 'ini' } }), inst('b', 1.05, 't', { ini: { componenteId: 'a', ligacaoId: 'fim' } })], [familia('t')]);

  it('peça afastada 50 mm do par: o plano a leva até a porta e o aviso some', () => {
    const s = afastadas();
    const pl = corrige(s, achar(s.project, 'conexao_afastada'));
    expect(pl.descricao).toMatch(/^Mover .* 50 mm até encontrar/);
    expect(pl.automatico).toBe(true);
    expect(codigos(s.project)).not.toContain('conexao_afastada');
  });

  it('a ligação continua gravada nas duas pontas depois da correção', () => {
    const s = afastadas();
    corrige(s, achar(s.project, 'conexao_afastada'));
    expect(comp(s.project, 'a').ligacoes?.fim?.componenteId).toBe('b');
    expect(comp(s.project, 'b').ligacoes?.ini?.componenteId).toBe('a');
  });

  it('tubo recuado: estica o tubo até a peça (a outra ponta fica)', () => {
    const s = novaLoja([SOL.tubo, SOL.joelho]);
    const rj = recuosDe(s, SOL.joelho, 'curva90', [[-1, 0, 0], [0, 1, 0]], [25, 25]);
    const j = addPeca(s, 'j', SOL.joelho, 'curva90', [1, 0, 0.5], [[-1, 0, 0], [0, 1, 0]], [25, 25]);
    addTubo(s, 't0', SOL.tubo, [0, 0, 0.5], [0.97 - (rj[0] ?? 0), 0, 0.5], 25);
    ligar(s, 'j', j.ligacoes[0]!, 't0', 'b');
    const d = achar(s.project, 'conexao_afastada');
    const pl = corrige(s, d);
    expect(pl.descricao).toMatch(/^Esticar o tubo/);
    expect(codigos(s.project)).not.toContain('conexao_afastada');
    expect(comp(s.project, 't0').x).toBeCloseTo(0, 6);
  });

  it('aviso de uma ligação que não existe mais: sem correção e sem lançar', () => {
    const s = afastadas();
    expect(motivo(s.project, { codigo: 'conexao_afastada', elementId: 'fantasma', ligacaoId: 'fim', outroId: 'b', valor: 9 })).toMatch(/não pôde ser lida/);
  });

  it('o projeto de entrada não é alterado pelo planejamento', () => {
    const s = afastadas();
    const antes = structuredClone(s.project);
    plano(s.project, achar(s.project, 'conexao_afastada'));
    expect(s.project).toEqual(antes);
  });

  it('o plano é determinístico', () => {
    const s = afastadas();
    const d = achar(s.project, 'conexao_afastada');
    expect(JSON.stringify(plano(s.project, d))).toBe(JSON.stringify(plano(s.project, d)));
  });
});

describe('conexões coladas (tubo curto da F1)', () => {
  it('joelho e redução colados: insere o tubo curto de 10 mm e os três avisos do par somem', () => {
    const s = joelhoComReducaoColada();
    expect(codigos(s.project)).toEqual(expect.arrayContaining(['conexoes_coladas']));
    const antes = Object.keys(s.project.elements).length;
    const pl = corrige(s, achar(s.project, 'conexoes_coladas'));
    expect(pl.descricao).toBe('Inserir tubo curto de 10 mm entre Joelho 90° soldável Krona e Luva de redução soldável Krona');
    expect(Object.keys(s.project.elements).length).toBe(antes + 1);
    expect(codigos(s.project).filter((c) => c !== 'ligacao_aberta')).toEqual([]);
  });

  it('o aviso de afastada do mesmo par vira o mesmo tubo curto (causa raiz)', () => {
    const s = joelhoComReducaoColada();
    s.exec({ type: 'updateComponent', id: 'r', patch: { y: comp(s.project, 'r').y + 0.02 } });
    const d = achar(s.project, 'conexao_afastada', (x) => x.elementId === 'j' || x.outroId === 'j');
    const pl = corrige(s, d);
    expect(pl.descricao).toMatch(/^Inserir tubo curto/);
  });

  it('o aviso de incompatível do mesmo par vira o mesmo tubo curto', () => {
    const s = joelhoComReducaoColada();
    const pl = plano(s.project, achar(s.project, 'incompativel'));
    expect(pl.descricao).toMatch(/^Inserir tubo curto/);
    aplicarPlano(s, pl.comandos);
    expect(codigos(s.project)).not.toContain('incompativel');
  });

  it('o tubo curto é da família do tipo, na bitola da peça, ligado nas duas peças', () => {
    const s = joelhoComReducaoColada();
    const pl = plano(s.project, achar(s.project, 'conexoes_coladas'));
    aplicarPlano(s, pl.comandos);
    const novo = Object.values(s.project.elements).find((e) => e.kind === 'component' && e.id.includes('tubo_curto')) as Component;
    expect(novo.familyId).toBe(SOL.tubo);
    expect(novo.values?.DN).toBe(25);
    expect(Object.values(novo.ligacoes ?? {}).map((l) => l.componenteId).sort()).toEqual(['j', 'r']);
  });

  it('aviso sem comprimento mínimo (valor 0): sem correção', () => {
    const s = joelhoComReducaoColada();
    expect(motivo(s.project, { codigo: 'conexoes_coladas', elementId: 'j', ligacaoId: 'a', outroId: 'r', valor: 0 })).toMatch(/não pôde ser lida/);
  });
});

describe('ponta aberta', () => {
  it('tampão do tipo fecha a ponta do tubo, sem entrar no Corrigir tudo', () => {
    const s = novaLoja([SOL.tubo, SOL.tampao]);
    addTubo(s, 't0', SOL.tubo, [0, 0, 0.5], [1, 0, 0.5], 25);
    const d = achar(s.project, 'ligacao_aberta', (x) => x.ligacaoId === 'b');
    const pl = corrige(s, d);
    expect(pl.descricao).toMatch(/^Fechar a ponta de .* com tampão$/);
    expect(pl.automatico).toBe(false);
    expect(comp(s.project, 't0').ligacoes?.b).toBeDefined();
  });

  it('tampão do catálogo que o projeto ainda não tem: a família entra no mesmo plano e a ponta fica fechada', () => {
    const s = novaLoja([SOL.tubo]);
    addTubo(s, 't0', SOL.tubo, [2, 6, 0.5], [3, 6, 0.5], 25);
    const pl = corrige(s, achar(s.project, 'ligacao_aberta', (x) => x.ligacaoId === 'a'));
    expect(pl.comandos.map((c) => c.type)).toContain('upsertFamily');
    expect(codigos(s.project).filter((c) => c === 'conexao_afastada')).toEqual([]);
  });

  it('tipo sem tampão no catálogo (eletroduto rígido): sem correção, com o motivo', () => {
    const s = novaLoja(['fam_krona_eletrica_tubo_corte']);
    addTubo(s, 't0', 'fam_krona_eletrica_tubo_corte', [0, 0, 0.5], [1, 0, 0.5], 25);
    expect(motivo(s.project, achar(s.project, 'ligacao_aberta'))).toMatch(/não tem tampão/);
  });

  it('ponta a 3 mm de uma porta livre compatível: liga as duas', () => {
    const s = novaLoja([SOL.tubo, SOL.joelho]);
    const dj: V3[] = [[-1, 0, 0], [0, 1, 0]];
    const rj = recuosDe(s, SOL.joelho, 'curva90', dj, [25, 25]);
    addPeca(s, 'j', SOL.joelho, 'curva90', [1, 0, 0.5], dj, [25, 25]);
    addTubo(s, 't0', SOL.tubo, [0, 0, 0.5], [0.997 - (rj[0] ?? 0), 0, 0.5], 25);
    const pl = corrige(s, achar(s.project, 'ligacao_aberta', (d) => d.elementId === 't0' && d.ligacaoId === 'b'));
    expect(pl.descricao).toMatch(/^Ligar a ponta de/);
    expect(pl.automatico).toBe(true);
  });

  it('ponta de outro lugar (porta a 100 mm): não liga, cai no tampão', () => {
    const s = novaLoja([SOL.tubo, SOL.joelho, SOL.tampao]);
    const dj: V3[] = [[-1, 0, 0], [0, 1, 0]];
    const rj = recuosDe(s, SOL.joelho, 'curva90', dj, [25, 25]);
    addPeca(s, 'j', SOL.joelho, 'curva90', [1, 0, 0.5], dj, [25, 25]);
    addTubo(s, 't0', SOL.tubo, [0, 0, 0.5], [0.9 - (rj[0] ?? 0), 0, 0.5], 25);
    expect(plano(s.project, achar(s.project, 'ligacao_aberta', (d) => d.elementId === 't0' && d.ligacaoId === 'b')).descricao).toMatch(/tampão/);
  });
});

describe('incompatível', () => {
  it('domínios diferentes: desfaz a ligação com alerta e fora do Corrigir tudo', () => {
    const s = loja([inst('a', 0, 't', { fim: { componenteId: 'b', ligacaoId: 'ini' } }), inst('b', 1, 'pex', { ini: { componenteId: 'a', ligacaoId: 'fim' } })], [familia('t'), familia('pex', { dominio: 'agua_fria' })]);
    const pl = corrige(s, achar(s.project, 'incompativel'));
    expect(pl.descricao).toMatch(/^Desfazer a ligação/);
    expect(pl.automatico).toBe(false);
    expect(pl.alertas[0]).toMatch(/domínios incompatíveis/);
    expect(codigos(s.project)).not.toContain('incompativel');
  });

  it('bitolas diferentes com tubo do tipo: troca a bitola do tubo (e a redução do tipo)', () => {
    const s = novaLoja([SOL.tubo, SOL.joelho, SOL.reducao]);
    const dj: V3[] = [[-1, 0, 0], [0, 1, 0]];
    const rj = recuosDe(s, SOL.joelho, 'curva90', dj, [32, 32]);
    const j = addPeca(s, 'j', SOL.joelho, 'curva90', [1, 0, 0.5], dj, [32, 32]);
    addTubo(s, 't0', SOL.tubo, [0, 0, 0.5], [1 - (rj[0] ?? 0), 0, 0.5], 25);
    ligar(s, 'j', j.ligacoes[0]!, 't0', 'b');
    const d = achar(s.project, 'incompativel');
    expect(d.motivo).toBe('bitolas diferentes');
    const pl = plano(s.project, d);
    expect(pl.descricao).toMatch(/^Trocar a bitola de .* para DN 32$/);
    aplicarPlano(s, pl.comandos);
    expect(codigos(s.project)).not.toContain('incompativel');
  });
});

describe('declividade fora do limite', () => {
  const tuboEsgoto = (z2: number): ProjectStore => {
    const s = novaLoja([ESG.tubo]);
    addTubo(s, 't0', ESG.tubo, [0, 0, 0.5], [1, 0, z2], 50);
    return s;
  };

  it('tubo plano (0 %): a ponta solta desce até 1 %', () => {
    const s = tuboEsgoto(0.5);
    const pl = corrige(s, achar(s.project, 'inclinacao_fora_limite'));
    expect(pl.descricao).toMatch(/de 0 % para 1 %$/);
    expect(codigos(s.project)).not.toContain('inclinacao_fora_limite');
  });

  it('tubo muito inclinado (30 %): volta ao limite de 5 %', () => {
    const s = tuboEsgoto(0.8);
    const pl = corrige(s, achar(s.project, 'inclinacao_fora_limite'));
    expect(pl.descricao).toMatch(/para 5 %$/);
    expect(codigos(s.project)).not.toContain('inclinacao_fora_limite');
  });

  it('duas pontas ligadas: sem correção (mexer nas peças vizinhas é decisão do projeto)', () => {
    const sx = novaLoja([ESG.tubo, 'fam_krona_esgoto_joelho90']);
    const dj: V3[] = [[-1, 0, 0], [0, 1, 0]];
    const ri = recuosDe(sx, 'fam_krona_esgoto_joelho90', 'curva90', dj, [50, 50]);
    const j1 = addPeca(sx, 'j1', 'fam_krona_esgoto_joelho90', 'curva90', [0, 0, 0.5], [[0, 1, 0], [1, 0, 0]], [50, 50]);
    const j2 = addPeca(sx, 'j2', 'fam_krona_esgoto_joelho90', 'curva90', [1, 0, 0.5], dj, [50, 50]);
    addTubo(sx, 't0', ESG.tubo, [(ri[0] ?? 0), 0, 0.5], [1 - (ri[0] ?? 0), 0, 0.5], 50);
    ligar(sx, 'j1', j1.ligacoes[1]!, 't0', 'a');
    ligar(sx, 'j2', j2.ligacoes[0]!, 't0', 'b');
    expect(motivo(sx.project, achar(sx.project, 'inclinacao_fora_limite', (x) => x.elementId === 't0'))).toMatch(/duas pontas/);
  });

  it('peça que não é tubo: sem correção', () => {
    const s = loja([inst('a', 0, 't')], [familia('t')]);
    expect(motivo(s.project, { codigo: 'inclinacao_fora_limite', elementId: 'a', valor: 0 })).toMatch(/Só um tubo/);
  });
});

describe('avisos elétricos', () => {
  const circ = (id: string, nome: string, ptId: string, quadroId?: string) => ({ id, nome, tipo: 'iluminacao' as const, tensao: 127, cor: '#d9480f', pontos: [{ componenteId: ptId, potenciaVA: 100 }], ...(quadroId ? { quadroId } : {}) });
  const base = (nQuadros: number): ProjectStore => {
    const s = new ProjectStore(createEmptyProject('t'));
    for (const fid of [ID_QUADRO_ELETRICO, 'fam_tomada']) s.exec({ type: 'upsertFamily', family: structuredClone(familiaDaBiblioteca(fid)!) });
    const c = (id: string, fam: string): Omit<Component, 'order'> => ({ id, kind: 'component', familyId: fam, typeId: familiaDaBiblioteca(fam)!.tipos[0]!.id, levelId: 'lv_0', x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '' });
    for (let i = 1; i <= nQuadros; i++) s.exec({ type: 'addComponent', component: c(`qd${i}`, ID_QUADRO_ELETRICO) });
    s.exec({ type: 'addComponent', component: c('t1', 'fam_tomada') });
    s.exec({ type: 'addCircuitoEletrico', circuito: circ('c1', 'C1', 't1') });
    return s;
  };

  it('um só quadro: atribui o circuito a ele e o aviso some', () => {
    const s = base(1);
    const pl = corrige(s, achar(s.project, 'circuito_sem_quadro'));
    expect(pl.descricao).toMatch(/^Atribuir o circuito C1 ao quadro/);
    expect(s.project.circuitosEletricos?.c1?.quadroId).toBe('qd1');
    expect(codigos(s.project)).not.toContain('circuito_sem_quadro');
  });

  it('dois quadros: sem correção automática, lista os quadros', () => {
    const s = base(2);
    expect(motivo(s.project, achar(s.project, 'circuito_sem_quadro'))).toMatch(/Há 2 quadros/);
  });

  it('nenhum quadro: sem correção, pede um quadro', () => {
    const s = base(0);
    expect(motivo(s.project, achar(s.project, 'circuito_sem_quadro'))).toMatch(/não tem quadro/);
  });

  it('ponto com potência zero: decisão do usuário', () => {
    const s = base(1);
    s.exec({ type: 'updateCircuitoEletrico', id: 'c1', patch: {} });
    expect(motivo(s.project, { codigo: 'ponto_potencia_zero', elementId: 't1', circuitoId: 'c1' })).toMatch(/decisão do usuário/);
  });

  it('dispositivo sem eletroduto: sem correção automática, com a origem do traçado na porta livre', () => {
    const caixa: Familia = { ...familia('caixa'), categoria: 'dispositivo_eletrico', ligacoes: [{ id: 'ini', nome: 'ini', dominio: 'eletroduto', secao: 'redonda', diametro: '25', posicao: ['0', '0', '0'], direcao: ['-1', '0', '0'], fluxo: 'ambos' }] };
    const s = loja([inst('t1', 0, 'caixa')], [caixa]);
    const d = achar(s.project, 'dispositivo_sem_eletroduto', (x) => x.elementId === 't1');
    const r = planejarCorrecao(s.project, d);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.tracar?.componentId).toBe('t1');
    expect(!r.ok && r.tracar?.ligacaoId).toBeTruthy();
  });

  it('ponto sem eletroduto: sem correção automática (pede traçado)', () => {
    const s = base(1);
    expect(motivo(s.project, { codigo: 'ponto_sem_eletroduto', elementId: 't1', circuitoId: 'c1' })).toMatch(/traçado/);
  });
});

describe('o que não tem correção automática', () => {
  const s = loja([inst('a', 0, 't')], [familia('t')]);
  it.each<[CodigoDiagnostico, RegExp]>([
    ['quadro_sem_posicao', /quadro/],
    ['curvas_entre_caixas', /traçado/],
    ['rede_sem_saida', /saída/],
    ['conexao_invalida', /inexistente/],
  ])('%s', (codigo, re) => {
    expect(motivo(s.project, { codigo, elementId: 'a' })).toMatch(re);
  });

  it('curvatura fechada: diz quantos mm faltam entre os cantos', () => {
    expect(motivo(s.project, { codigo: 'curvatura_fechada', elementId: 'a', valor: 300, limite: 250 })).toMatch(/mais 50 mm/);
  });
});

describe('Corrigir tudo que for seguro (laço do engine)', () => {
  it('converge e nunca aumenta o número de avisos', () => {
    const s = joelhoComReducaoColada();
    let n = diagnosticarRede(s.project).length;
    for (let i = 0; i < 10; i++) {
      const d = diagnosticarRede(s.project).find((x) => { const r = planejarCorrecao(s.project, x); return r.ok && r.plano.automatico; });
      if (!d) break;
      const r = planejarCorrecao(s.project, d);
      if (!r.ok) break;
      aplicarPlano(s, r.plano.comandos);
      const depois = diagnosticarRede(s.project).length;
      expect(depois).toBeLessThanOrEqual(n);
      n = depois;
    }
    expect(codigos(s.project).filter((c) => c !== 'ligacao_aberta')).toEqual([]);
  });
});
