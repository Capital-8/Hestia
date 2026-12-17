import { createEmptyProject, ProjectStore, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import {
  camposDoTipo, campoEditado, colunasDoTipo, comandoAdicionarFaixa, comandoDaCelula, comandoDoCampo, comandoRemoverFaixa, comandoRestaurarTipo, idDaCelula, motivoFaixaInvalida, opcoesDaFuncao,
  reaplicarNaRede, tipoDoProjeto, tipoEditado, valorDoCampo,
} from './pecasDoTipoModelo.ts';

/* Tela "Peças do tipo" (ficha M31), parte pura: tabela função x faixa, famílias aceitas, comandos e desfazer, sobre um ProjectStore real. */

const loja = (): ProjectStore => new ProjectStore(createEmptyProject('t') as Project);
const PADRAO = { faixa: null, dnMin: null, dnMax: null } as const;
const esgoto = (p: Project) => tipoDoProjeto(p, 'pvc_esgoto')!;

describe('colunas e células', () => {
  it('tipo sem faixa tem uma coluna só (o padrão do tipo)', () => {
    expect(colunasDoTipo(esgoto(loja().project))).toEqual([PADRAO]);
  });

  it('a célula do padrão mostra a família do tipo e "nenhuma" é texto vazio', () => {
    const t = esgoto(loja().project);
    expect(idDaCelula(t, PADRAO, 'curva90')).toBe('fam_pvc_esgoto_joelho90');
    expect(idDaCelula(t, PADRAO, 'registro')).toBe('');
  });

  it('a faixa herda do padrão a função que não cita e mostra a que cita', () => {
    const s = loja();
    s.exec(comandoAdicionarFaixa(s.project, 'pvc_esgoto', 100, 150)!);
    s.exec(comandoDaCelula(s.project, 'pvc_esgoto', { faixa: 0, dnMin: 100, dnMax: 150 }, 'te', 'fam_te_grande'));
    const t = esgoto(s.project);
    expect(colunasDoTipo(t)).toEqual([PADRAO, { faixa: 0, dnMin: 100, dnMax: 150 }]);
    expect(idDaCelula(t, { faixa: 0, dnMin: 100, dnMax: 150 }, 'te')).toBe('fam_te_grande');
    expect(idDaCelula(t, { faixa: 0, dnMin: 100, dnMax: 150 }, 'curva90')).toBe('fam_pvc_esgoto_joelho90');
    expect(idDaCelula(t, PADRAO, 'te')).toBe('fam_pvc_esgoto_te');
  });
});

describe('famílias que a célula aceita', () => {
  it('traz as do domínio (tipos e regras fixas), inclui a atual e sempre ordena por nome', () => {
    const p = loja().project;
    const ids = opcoesDaFuncao(p, esgoto(p), 'curva90').map((o) => o.id);
    expect(ids).toContain('fam_pvc_esgoto_joelho90');
    expect(ids.length).toBeGreaterThanOrEqual(1);
    const nomes = opcoesDaFuncao(p, esgoto(p), 'curva90').map((o) => o.nome);
    expect([...nomes].sort((a, b) => a.localeCompare(b))).toEqual(nomes);
  });

  it('nunca oferece família de outro domínio', () => {
    const p = loja().project;
    const ids = opcoesDaFuncao(p, esgoto(p), 'te').map((o) => o.id);
    expect(ids.some((id) => id.startsWith('fam_pvc_soldavel'))).toBe(false);
  });
});

describe('edição gera comando e desfaz', () => {
  it('trocar a curva 90° grava a regra no projeto e desfazer devolve o padrão', () => {
    const s = loja();
    s.exec(comandoDaCelula(s.project, 'pvc_esgoto', PADRAO, 'curva90', 'fam_outra_curva'));
    expect(idDaCelula(esgoto(s.project), PADRAO, 'curva90')).toBe('fam_outra_curva');
    expect(tipoEditado(s.project, 'pvc_esgoto')).toBe(true);
    s.undo();
    expect(idDaCelula(esgoto(s.project), PADRAO, 'curva90')).toBe('fam_pvc_esgoto_joelho90');
    expect(tipoEditado(s.project, 'pvc_esgoto')).toBe(false);
  });

  it('escolher de volta a família original tira a edição da função', () => {
    const s = loja();
    s.exec(comandoDaCelula(s.project, 'pvc_esgoto', PADRAO, 'curva90', 'fam_outra_curva'));
    s.exec(comandoDaCelula(s.project, 'pvc_esgoto', PADRAO, 'curva90', 'fam_pvc_esgoto_joelho90'));
    expect(s.project.tiposTubulacaoEdicoes).toBeUndefined();
  });

  it('"nenhuma" grava texto vazio e o tipo deixa de oferecer a peça', () => {
    const s = loja();
    s.exec(comandoDaCelula(s.project, 'pvc_esgoto', PADRAO, 'tampao', ''));
    expect(idDaCelula(esgoto(s.project), PADRAO, 'tampao')).toBe('');
  });

  it('restaurar apaga toda a edição do tipo', () => {
    const s = loja();
    s.exec(comandoDaCelula(s.project, 'pvc_esgoto', PADRAO, 'te', 'fam_x'));
    s.exec(comandoDoCampo(s.project, 'pvc_esgoto', 'trechoMinimoEntreConexoes', 30));
    s.exec(comandoRestaurarTipo('pvc_esgoto'));
    expect(s.project.tiposTubulacaoEdicoes).toBeUndefined();
  });
});

describe('faixas', () => {
  it('rejeita faixa invertida, sem DN ou sobreposta, e aceita a vizinha', () => {
    const s = loja();
    s.exec(comandoAdicionarFaixa(s.project, 'pvc_esgoto', 100, 150)!);
    const faixas = esgoto(s.project).faixas ?? [];
    expect(motivoFaixaInvalida(faixas, 0, 50)).toBe('dn_invalido');
    expect(motivoFaixaInvalida(faixas, 75, 50)).toBe('dn_invertido');
    expect(motivoFaixaInvalida(faixas, 150, 200)).toBe('sobreposta');
    expect(motivoFaixaInvalida(faixas, 40, 75)).toBeNull();
    expect(comandoAdicionarFaixa(s.project, 'pvc_esgoto', 120, 130)).toBeNull();
  });

  it('as faixas ficam ordenadas por DN e remover a última tira o campo da edição', () => {
    const s = loja();
    s.exec(comandoAdicionarFaixa(s.project, 'pvc_esgoto', 100, 150)!);
    s.exec(comandoAdicionarFaixa(s.project, 'pvc_esgoto', 40, 75)!);
    expect((esgoto(s.project).faixas ?? []).map((f) => f.dnMin)).toEqual([40, 100]);
    s.exec(comandoRemoverFaixa(s.project, 'pvc_esgoto', 0)!);
    s.exec(comandoRemoverFaixa(s.project, 'pvc_esgoto', 0)!);
    expect(s.project.tiposTubulacaoEdicoes).toBeUndefined();
    expect(comandoRemoverFaixa(s.project, 'pvc_esgoto', 3)).toBeNull();
  });
});

describe('campos do tipo', () => {
  it('cada tipo oferece só os campos que fazem sentido', () => {
    const p = loja().project;
    expect(camposDoTipo(esgoto(p))).toEqual(['declividadePadrao', 'comprimentoBarra', 'emendaDeBarra', 'trechoMinimoEntreConexoes', 'alinhamentoExcentrica']);
    expect(camposDoTipo(tipoDoProjeto(p, 'pvc_soldavel')!)).toEqual(['comprimentoBarra', 'emendaDeBarra', 'trechoMinimoEntreConexoes']);
    expect(camposDoTipo(tipoDoProjeto(p, 'eletroduto_corrugado')!)).toEqual(['trechoMinimoEntreConexoes']);
  });

  it('mostra o efetivo e marca o campo editado; voltar ao padrão desmarca', () => {
    const s = loja();
    expect(valorDoCampo(s.project, esgoto(s.project), 'trechoMinimoEntreConexoes')).toBe(10);
    expect(valorDoCampo(s.project, esgoto(s.project), 'declividadePadrao')).toBe(-2);
    s.exec(comandoDoCampo(s.project, 'pvc_esgoto', 'trechoMinimoEntreConexoes', 25));
    s.exec(comandoDoCampo(s.project, 'pvc_esgoto', 'declividadePadrao', -3));
    expect(valorDoCampo(s.project, esgoto(s.project), 'trechoMinimoEntreConexoes')).toBe(25);
    expect(valorDoCampo(s.project, esgoto(s.project), 'declividadePadrao')).toBe(-3);
    expect(campoEditado(s.project, 'pvc_esgoto', 'trechoMinimoEntreConexoes')).toBe(true);
    s.exec(comandoDoCampo(s.project, 'pvc_esgoto', 'trechoMinimoEntreConexoes', undefined));
    expect(campoEditado(s.project, 'pvc_esgoto', 'trechoMinimoEntreConexoes')).toBe(false);
  });

  it('barra, emenda e alinhamento gravam e voltam', () => {
    const s = loja();
    s.exec(comandoDoCampo(s.project, 'pvc_esgoto', 'comprimentoBarra', 3000));
    s.exec(comandoDoCampo(s.project, 'pvc_esgoto', 'emendaDeBarra', 'uniao'));
    s.exec(comandoDoCampo(s.project, 'pvc_esgoto', 'alinhamentoExcentrica', 'topo'));
    expect(s.project.tiposTubulacaoEdicoes?.pvc_esgoto).toEqual({ comprimentoBarra: { padrao: 3000 }, emendaDeBarra: 'uniao', alinhamentoExcentrica: 'topo' });
    s.exec(comandoDoCampo(s.project, 'pvc_esgoto', 'emendaDeBarra', ''));
    expect(s.project.tiposTubulacaoEdicoes?.pvc_esgoto?.emendaDeBarra).toBeUndefined();
  });
});

describe('reaplicar o tipo na rede', () => {
  it('tipo desconhecido não faz nada', () => {
    const s = loja();
    expect(reaplicarNaRede(s, 'tipo_que_nao_existe')).toEqual({ ok: false, trocas: 0, motivo: '' });
  });

  it('rede vazia: nenhuma troca e o projeto fica como estava', () => {
    const s = loja();
    const antes = s.project;
    const r = reaplicarNaRede(s, 'pvc_esgoto');
    expect(r.trocas).toBe(0);
    expect(s.project).toBe(antes);
  });
});
