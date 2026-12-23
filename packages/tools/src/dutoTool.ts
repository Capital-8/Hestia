import { familiaDaBiblioteca } from '@hestia/model';
import { TuboTool } from './tuboTool.ts';
import type { ConfigTraco, OpcoesTraco } from './tuboToolConfig.ts';
import type { ToolEnv } from './types.ts';

/*
 * Ferramenta Duto (ficha 031): o botão da faixa HVAC ativa o MESMO motor do Tubo (`TuboTool`), configurado com as famílias de duto
 * (`TIPOS_DUTO`: redondo e retangular). O DN do painel vale o diâmetro do duto redondo; para o retangular valem largura × altura.
 * Pegadores, seleção, desfazer, roteiro 3D e peças automáticas são os do Tubo, sem motor paralelo.
 */

export const FAMILIA_DUTO_REDONDO = 'fam_duto_redondo';
export const FAMILIA_DUTO_RETANGULAR = 'fam_duto_retangular';

/** Opções da ferramenta Duto: DN (redondo), largura × altura (retangular) e cota z, no mesmo objeto de opções do Tubo. */
export const opcoesDuto: OpcoesTraco = {
  dn: 200,
  z: 0,
  declividade: 0,
  modoCota: 'subir_primeiro',
  familiaId: FAMILIA_DUTO_REDONDO,
  dutoLargura: 300,
  dutoAltura: 200,
};

const ehFamiliaDuto = (id: string | undefined): boolean => {
  if (!id) return false;
  const f = familiaDaBiblioteca(id);
  return f?.categoria === 'duto' && (f.ligacoes?.length ?? 0) >= 2;
};

export const CONFIG_DUTO: ConfigTraco = {
  id: 'duto',
  nome: 'Duto',
  hint: 'Duto: clique o ponto inicial e o final (Shift trava no eixo; digite o comprimento e Enter). Esc encerra a cadeia.',
  opcoes: opcoesDuto,
  familiaInicial: (fams, escolhida) => {
    if (ehFamiliaDuto(opcoesDuto.familiaId)) return opcoesDuto.familiaId as string;
    if (ehFamiliaDuto(escolhida)) return escolhida as string;
    if (fams?.[FAMILIA_DUTO_RETANGULAR] && !fams?.[FAMILIA_DUTO_REDONDO]) return FAMILIA_DUTO_RETANGULAR;
    return FAMILIA_DUTO_REDONDO;
  },
  luvaEmLinha: true,
  dica3d: 'tl_3d_duto_hint',
};

/** Ferramenta de traçado de ar: o motor do Tubo com a configuração do Duto. */
export class DutoTool extends TuboTool {
  constructor(env: ToolEnv, cfg: ConfigTraco = CONFIG_DUTO) {
    super(env, cfg);
  }
}
