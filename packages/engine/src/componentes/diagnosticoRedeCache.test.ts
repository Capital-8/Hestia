import { createEmptyProject, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { diagnosticarRede } from './diagnosticoRede.ts';
import { geracaoDosTiposDeTubulacao, definirComprimentoBarra } from './tiposTubulacao.ts';

/** O diagnóstico é guardado por objeto de projeto: o painel Verificar rede, a árvore de sistemas e `conferirCorrecao` pedem o mesmo projeto muitas vezes. */
describe('diagnosticarRede em cache por projeto', () => {
  it('o mesmo objeto de projeto devolve a mesma lista; outro objeto recalcula', () => {
    const p: Project = createEmptyProject('t');
    const a = diagnosticarRede(p);
    expect(diagnosticarRede(p)).toBe(a);
    const outro: Project = { ...p };
    expect(diagnosticarRede(outro)).not.toBe(a);
    expect(diagnosticarRede(outro)).toEqual(a);
  });

  it('editar um tipo de tubulação (tabela em memória) invalida o guardado', () => {
    const p: Project = createEmptyProject('t');
    const a = diagnosticarRede(p);
    const tubo = 'fam_pvc_esgoto_tubo_corte';
    const antes = geracaoDosTiposDeTubulacao();
    expect(definirComprimentoBarra('fam_que_nao_existe', 3000)).toBe(false);
    expect(geracaoDosTiposDeTubulacao()).toBe(antes);
    expect(diagnosticarRede(p)).toBe(a);
    expect(definirComprimentoBarra(tubo, 3000)).toBe(true);
    expect(geracaoDosTiposDeTubulacao()).toBe(antes + 1);
    expect(diagnosticarRede(p)).not.toBe(a);
  });
});
