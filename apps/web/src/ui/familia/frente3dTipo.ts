import {
  definirTipoNoVao,
  portasNoVao,
  preencherVao,
  sincronizarCaixaria,
  tipoDeFrenteDoModo,
  type Familia,
} from '@hestia/model';
import type { CliqueVao3D } from '@hestia/render';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';
import { medidasParaGrade } from './frentesTela.ts';

/*
 * Botões Porta e Gavetas no 3D. Com frentes (registro `caixaria.frentes`), o clique define o TIPO da frente que cobre o
 * vão clicado (inclusão de peça pela faixa; o painel só ajusta). Sem frentes, vale o sistema antigo por vão
 * (`preencherVao`), sem mudança.
 */

/**
 * A família tem registro de frentes ativado pela grade (mesmo vazio): o 3D passa a ser por frente, não por vão. O registro
 * criado pelas ferramentas da fachada (`origem: 'fachada'`) não conta: Porta e Gavetas por espaço seguem valendo, com a gaveta
 * completa (caixa e corrediça).
 */
export function temFrentesNaFamilia(f: Familia): boolean {
  const registro = f.caixaria?.frentes;
  return registro !== undefined && registro.origem !== 'fachada';
}

/** Clique de Porta ou Gavetas no 3D: grava na frente (com frentes) ou preenche o vão (sem frentes). */
export function tratarCliquePortaGavetas(clique: CliqueVao3D, env: Record<string, unknown>, modo: 'porta' | 'gavetas'): void {
  const s = useFamilia.getState();
  if (temFrentesNaFamilia(s.familia())) {
    tratarCliqueComFrentes(clique, env, modo);
    return;
  }
  if (modo === 'porta' && s.estiloPorta === 'giro_n') {
    const erro = executarPeca(`Inserir ${s.nPortas} portas no espaço`, (f) =>
      portasNoVao(f, clique.vaoId, s.nPortas, s.montagemFrente),
    );
    if (erro === null) s.set({ vaoSel: clique.vaoId });
    return;
  }
  if (modo === 'porta') {
    const erro = executarPeca('Inserir porta no vão', (f) =>
      preencherVao(f, clique.vaoId, {
        tipo: 'porta',
        estilo: s.estiloPorta,
        montagem: s.montagemFrente,
        dobradicaLado: clique.ladoHorizontal,
        ...(s.estiloPorta === 'correr'
          ? { folhasCorrer: Math.max(2, Math.min(8, Math.round(s.folhasPorta))) }
          : {}),
      }),
    );
    if (erro === null) s.set({ vaoSel: clique.vaoId });
    return;
  }
  const erro = executarPeca('Inserir gavetas no vão', (f) =>
    preencherVao(f, clique.vaoId, {
      tipo: 'gavetas',
      quantidade: s.qtdGavetas,
      montagem: s.montagemFrente,
    }),
  );
  if (erro === null) s.set({ vaoSel: clique.vaoId });
}

/** Com frentes: o tipo vem dos botões da faixa (folhas e correr da porta; quantidade das gavetas) e vai à frente do vão. */
function tratarCliqueComFrentes(clique: CliqueVao3D, env: Record<string, unknown>, modo: 'porta' | 'gavetas'): void {
  const s = useFamilia.getState();
  const dados = modo === 'porta'
    ? tipoDeFrenteDoModo('porta', { folhas: s.folhasPorta, correr: s.correrPorta, lado: clique.ladoHorizontal })
    : tipoDeFrenteDoModo('gavetas', { quantidade: s.qtdGavetas });
  executarPeca(modo === 'porta' ? 'Definir porta' : 'Definir gavetas', (f) => {
    const cx = f.caixaria;
    if (!cx) return 'família sem caixaria';
    const motivo = definirTipoNoVao(cx, clique.vaoId, clique.ladoHorizontal, medidasParaGrade(env, f.parametros ?? []), dados);
    if (motivo !== null) return motivo;
    sincronizarCaixaria(f);
    return null;
  });
}
