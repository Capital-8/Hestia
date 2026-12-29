import { BIBLIOTECA_MEP, createEmptyProject, ProjectStore, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { alinhamentoDaReducao } from './alinhamentoExcentrica.ts';
import { bitolaPermitida, bitolasDoTubo, regrasDoTubo, TIPOS_TUBULACAO, tipoDaFamiliaDeTubo } from './tiposTubulacao.ts';
import { comandoEditarTipo, tipoComEdicao, usarEdicoesDoProjeto } from './tiposTubulacaoEdicao.ts';
import { declividadePadraoDoTubo, regrasDoTuboParaDn } from './tiposTubulacaoFaixas.ts';

/*
 * Tipos de tubulação novos e preferências por faixa de DN (ficha M30). Os ids de família vêm das fichas M32 a M36 e de `eletricaCalhas.ts`:
 * o teste de existência na biblioteca só passa com essas frentes reunidas.
 */

const NOVOS = ['vent_pvc', 'pluvial_pvc', 'agua_quente_cpvc', 'gas_multicamada', 'incendio_aco', 'eletrocalha_metalica'];
const tipo = (id: string) => TIPOS_TUBULACAO.find((t) => t.id === id)!;
const loja = (): ProjectStore => new ProjectStore(createEmptyProject('t') as Project);
const ESGOTO = 'fam_pvc_esgoto_tubo_corte';

describe('tipos novos: dados', () => {
  it('os seis tipos existem, com o domínio do sistema e sem id repetido', () => {
    for (const id of NOVOS) expect(tipo(id)).toBeDefined();
    expect(tipo('vent_pvc').dominio).toBe('ventilacao');
    expect(tipo('pluvial_pvc').dominio).toBe('pluvial');
    expect(tipo('agua_quente_cpvc').dominio).toBe('agua_quente');
    expect(tipo('gas_multicamada').dominio).toBe('gas');
    expect(tipo('incendio_aco').dominio).toBe('incendio');
    expect(tipo('eletrocalha_metalica').dominio).toBe('eletrocalha');
    const ids = TIPOS_TUBULACAO.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    const tubos = TIPOS_TUBULACAO.map((t) => t.regras.tubo);
    expect(new Set(tubos).size).toBe(tubos.length);
  });

  it('todo id de família citado nas regras existe na biblioteca MEP', () => {
    const existentes = new Set(BIBLIOTECA_MEP.map((f) => f.id));
    for (const id of NOVOS) {
      for (const [funcao, fam] of Object.entries(tipo(id).regras)) {
        if (fam === '' || fam === undefined) continue;
        expect(existentes.has(fam), `${id}.${funcao} = ${fam}`).toBe(true);
      }
    }
  });

  it('bitolas dos tipos novos e recusa de DN fora da lista', () => {
    expect(bitolasDoTubo('fam_tubo_vent')).toEqual([40, 50, 75, 100]);
    expect(bitolasDoTubo('fam_tubo_pluvial')).toEqual([50, 75, 100, 150]);
    expect(bitolasDoTubo('fam_tubo_aq')).toEqual([15, 22, 28, 35, 42, 54]);
    expect(bitolasDoTubo('fam_tubo_gas')).toEqual([16, 20, 25, 32]);
    expect(bitolasDoTubo('fam_tubo_inc')).toEqual([25, 32, 40, 50, 65, 75, 100]);
    expect(bitolasDoTubo('fam_eletrocalha_reta')).toBeNull();
    expect(bitolaPermitida('fam_tubo_gas', 20)).toEqual({ ok: true });
    const r = bitolaPermitida('fam_tubo_gas', 50);
    expect(r.ok).toBe(false);
    expect(bitolaPermitida('fam_eletrocalha_reta', 999)).toEqual({ ok: true });
  });

  it('o tipo novo resolve as regras do tubo e a eletrocalha não é "sem conexões"', () => {
    expect(regrasDoTubo('fam_tubo_vent', 'ventilacao')?.curva90).toBe('fam_vent_curva90');
    expect(regrasDoTubo('fam_eletrocalha_reta', 'eletrocalha')?.curva90).toBe('fam_eletrocalha_curva');
    expect(regrasDoTubo('fam_tubo_gas', 'gas')?.tampao).toBe('');
    expect(tipo('agua_quente_cpvc').regras.registro).toBe('fam_aq_registro_gaveta');
  });
});

describe('edição do projeto sobre o padrão do tipo', () => {
  it('a edição troca a regra no projeto e a tabela do motor fica intacta', () => {
    const s = loja();
    s.exec(comandoEditarTipo(s.project, 'pvc_esgoto', { regras: { te: 'fam_meu_te' } }));
    expect(regrasDoTubo(ESGOTO, 'esgoto', s.project)?.te).toBe('fam_meu_te');
    expect(regrasDoTubo(ESGOTO, 'esgoto')?.te).toBe('fam_pvc_esgoto_te');
    expect(tipo('pvc_esgoto').regras.te).toBe('fam_pvc_esgoto_te');
  });

  it('desfazer devolve o projeto sem edição', () => {
    const s = loja();
    s.exec(comandoEditarTipo(s.project, 'pvc_esgoto', { declividadePadrao: -3 }));
    expect(s.project.tiposTubulacaoEdicoes?.pvc_esgoto?.declividadePadrao).toBe(-3);
    s.undo();
    expect(s.project.tiposTubulacaoEdicoes).toBeUndefined();
  });

  it('mudança com valor indefinido tira o campo e, sem campo nenhum, restaura o padrão (edição nula)', () => {
    const s = loja();
    s.exec(comandoEditarTipo(s.project, 'pvc_esgoto', { declividadePadrao: -3, alinhamentoExcentrica: 'topo' }));
    s.exec(comandoEditarTipo(s.project, 'pvc_esgoto', { declividadePadrao: undefined }));
    expect(s.project.tiposTubulacaoEdicoes?.pvc_esgoto).toEqual({ alinhamentoExcentrica: 'topo' });
    s.exec(comandoEditarTipo(s.project, 'pvc_esgoto', { alinhamentoExcentrica: undefined }));
    expect(s.project.tiposTubulacaoEdicoes).toBeUndefined();
  });

  it('o alinhamento da redução excêntrica segue a edição do projeto quando o projeto é informado', () => {
    const s = loja();
    s.exec(comandoEditarTipo(s.project, 'pvc_esgoto', { alinhamentoExcentrica: 'topo' }));
    tipoDaFamiliaDeTubo(ESGOTO, s.project);
    expect(alinhamentoDaReducao('fam_pvc_esgoto_reducao_excentrica')).toBe('topo');
    usarEdicoesDoProjeto(undefined);
    expect(alinhamentoDaReducao('fam_pvc_esgoto_reducao_excentrica')).toBe('fundo');
  });

  it('tipoComEdicao devolve o próprio tipo quando nada o edita e uma cópia quando algo edita', () => {
    const s = loja();
    const base = tipo('pvc_esgoto');
    expect(tipoComEdicao(base, s.project)).toBe(base);
    s.exec(comandoEditarTipo(s.project, 'pvc_esgoto', { trechoMinimoEntreConexoes: 25 }));
    const ed = tipoComEdicao(base, s.project);
    expect(ed).not.toBe(base);
    expect(ed.trechoMinimoEntreConexoes).toBe(25);
    expect(base.trechoMinimoEntreConexoes).toBe(10);
  });

  it('o comprimento da barra dos tipos novos segue a nota do projeto', () => {
    const s = loja();
    expect(tipoDaFamiliaDeTubo('fam_tubo_vent', s.project)?.comprimentoBarra?.padrao).toBe(6000);
    s.exec({ type: 'setNotaProjeto', chave: 'barra.comprimentoTubo', valor: 3000 });
    expect(tipoDaFamiliaDeTubo('fam_tubo_vent', s.project)?.comprimentoBarra?.padrao).toBe(3000);
    expect(tipoDaFamiliaDeTubo('fam_tubo_vent')?.comprimentoBarra).toBeUndefined();
  });
});

describe('preferência por faixa de DN', () => {
  it('a faixa vale só para o DN que ela contém (limites fechados) e some com o DN fora dela', () => {
    const s = loja();
    s.exec(comandoEditarTipo(s.project, 'pvc_esgoto', { faixas: [{ dnMin: 100, dnMax: 150, regras: { te: 'fam_te_grande', juncao45: '' } }] }));
    expect(regrasDoTuboParaDn(ESGOTO, 'esgoto', 100, s.project)?.te).toBe('fam_te_grande');
    expect(regrasDoTuboParaDn(ESGOTO, 'esgoto', 150, s.project)?.te).toBe('fam_te_grande');
    expect(regrasDoTuboParaDn(ESGOTO, 'esgoto', 100, s.project)?.juncao45).toBe('');
    expect(regrasDoTuboParaDn(ESGOTO, 'esgoto', 100, s.project)?.curva90).toBe('fam_pvc_esgoto_joelho90');
    expect(regrasDoTuboParaDn(ESGOTO, 'esgoto', 75, s.project)?.te).toBe('fam_pvc_esgoto_te');
    expect(regrasDoTuboParaDn(ESGOTO, 'esgoto', 200, s.project)?.te).toBe('fam_pvc_esgoto_te');
  });

  it('a faixa vale sobre a regra editada do tipo', () => {
    const s = loja();
    s.exec(comandoEditarTipo(s.project, 'pvc_esgoto', { regras: { te: 'fam_te_editado' }, faixas: [{ dnMin: 100, dnMax: 100, regras: { te: 'fam_te_faixa' } }] }));
    expect(regrasDoTuboParaDn(ESGOTO, 'esgoto', 100, s.project)?.te).toBe('fam_te_faixa');
    expect(regrasDoTuboParaDn(ESGOTO, 'esgoto', 50, s.project)?.te).toBe('fam_te_editado');
  });

  it('sem projeto ou sem faixa devolve as regras do tipo; corrugado devolve null; família sem tipo cai no domínio', () => {
    expect(regrasDoTuboParaDn(ESGOTO, 'esgoto', 100)).toBe(tipo('pvc_esgoto').regras);
    expect(regrasDoTuboParaDn('fam_eletroduto_corrugado_amarelo', 'eletroduto', 20)).toBeNull();
    expect(regrasDoTuboParaDn('fam_qualquer', 'esgoto', 100)?.tubo).toBe(regrasDoTubo('fam_qualquer', 'esgoto')?.tubo);
    expect(regrasDoTuboParaDn('fam_qualquer', 'agua_fria', 100)).toBeNull();
  });
});

describe('declividade padrão do tipo', () => {
  it('esgoto: DN 100 recebe 1 % e DN 50 recebe 2 %, descendo no sentido do traçado (notas padrão)', () => {
    const p = loja().project;
    expect(declividadePadraoDoTubo(ESGOTO, 100, p)).toBe(-1);
    expect(declividadePadraoDoTubo(ESGOTO, 150, p)).toBe(-1);
    expect(declividadePadraoDoTubo(ESGOTO, 50, p)).toBe(-2);
    expect(declividadePadraoDoTubo(ESGOTO, 75, p)).toBe(-2);
  });

  it('pluvial desce e ventilação sobe, pelas notas; sem projeto não há declividade de nota', () => {
    const p = loja().project;
    expect(declividadePadraoDoTubo('fam_tubo_pluvial', 100, p)).toBe(-1);
    expect(declividadePadraoDoTubo('fam_tubo_vent', 50, p)).toBe(1);
    expect(declividadePadraoDoTubo(ESGOTO, 100)).toBeNull();
  });

  it('água fria, gás, eletroduto e família sem tipo não declaram declividade', () => {
    const p = loja().project;
    expect(declividadePadraoDoTubo('fam_pvc_soldavel_tubo_corte', 25, p)).toBeNull();
    expect(declividadePadraoDoTubo('fam_tubo_gas', 20, p)).toBeNull();
    expect(declividadePadraoDoTubo('fam_eletrica_tubo_corte', 20, p)).toBeNull();
    expect(declividadePadraoDoTubo('fam_qualquer', 20, p)).toBeNull();
  });

  it('a nota editada muda o padrão e a edição do tipo vale sobre a nota', () => {
    const s = loja();
    s.exec({ type: 'setNotaProjeto', chave: 'decl.esgoto.dn100ouMais', valor: 1.5 });
    expect(declividadePadraoDoTubo(ESGOTO, 100, s.project)).toBe(-1.5);
    s.exec(comandoEditarTipo(s.project, 'pvc_esgoto', { declividadePadrao: -4 }));
    expect(declividadePadraoDoTubo(ESGOTO, 100, s.project)).toBe(-4);
    expect(declividadePadraoDoTubo(ESGOTO, 50, s.project)).toBe(-4);
  });
});
