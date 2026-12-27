/** Ações do criador de móveis: a IA monta a mesma família que a tela edita. */

import type { ActionDef } from '@hestia/action-api';
import { caixaActions } from './acoesCaixa.ts';
import { compararActions } from './acoesComparar.ts';
import { conferirActions } from './acoesConferir.ts';
import { corpoActions } from './acoesCorpo.ts';
import { criarActions } from './acoesCriar.ts';
import { guiaActions } from './guia.ts';

export const criadorActions: readonly ActionDef[] = [...criarActions, ...corpoActions, ...caixaActions, ...conferirActions, ...compararActions, ...guiaActions];
