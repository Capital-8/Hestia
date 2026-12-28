/** Ações do criador de móveis: a IA monta a mesma família que a tela edita. */

import type { ActionDef } from '@hestia/action-api';
import { caixaActions } from './acoesCaixa.ts';
import { compararActions } from './acoesComparar.ts';
import { conferirActions } from './acoesConferir.ts';
import { corpoActions } from './acoesCorpo.ts';
import { criarActions } from './acoesCriar.ts';
import { guiaActions } from './guia.ts';
import { loteActions } from './acoesLote.ts';
import { corpoContornosActions } from './forma/acoesCorpoContornos.ts';
import { conferenciaActions } from './forma/conferencia/acao.ts';
import { ajusteActions } from './forma/conferencia/ajusteAcao.ts';
import { partesActions } from './forma/partes/acoes.ts';
import { ajustarPartesActions } from './forma/partes/ajustarPartes.ts';
import { referenciaActions } from './forma/acoesReferencia.ts';

export const criadorActions: readonly ActionDef[] = [...criarActions, ...corpoActions, ...caixaActions, ...conferirActions, ...compararActions, ...loteActions, ...referenciaActions, ...corpoContornosActions, ...conferenciaActions, ...ajusteActions, ...partesActions, ...ajustarPartesActions, ...guiaActions];
