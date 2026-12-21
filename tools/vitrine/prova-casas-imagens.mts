/**
 * Gera os projetos das 12 casas de prova (C1..C5, S1..S7) pela mesma ação que o teste de prova usa
 * (`casa.criar` / `sobrado.criar`), gravando cada um em `<base>/<id>/<id>.hestia.json`.
 *   npx vite-node tools/vitrine/prova-casas-imagens.mts
 * A base padrão é /home/dennylson/hestia-tools/arquiteto-031/prova-casas (fora do repositório).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createActionRegistry, type ActionContext, type ProjectSnapshot } from '@hestia/action-api';
import { applyCommand, createEmptyProject, serializeProject, type Command, type Project } from '@hestia/model';
import { modelActions } from '../../apps/web/src/actions/model/index.ts';
import { CASOS, type Caso } from '../../apps/web/src/actions/model/casasProvaLista.ts';

const registry = createActionRegistry(modelActions);
const BASE = process.env.PROVA_CASAS_DIR ?? '/home/dennylson/hestia-tools/arquiteto-031/prova-casas';

async function gerar(caso: Caso): Promise<Project> {
  const ensaio = structuredClone(createEmptyProject('prova-casas', 'pt'));
  let seq = 0;
  const ctx = (): ActionContext => ({
    sessionId: 'prova-casas',
    pluginId: null,
    rev: 1,
    read: () => structuredClone(ensaio) as unknown as ProjectSnapshot,
    newId: (prefix) => `${prefix}_${++seq}`,
  });
  const saida = await registry.run(caso.acao, caso.params, ctx());
  for (const c of (saida.commands ?? []) as readonly Command[]) applyCommand(ensaio, c);
  return ensaio;
}

for (const caso of CASOS) {
  const projeto = await gerar(caso);
  const pasta = path.join(BASE, caso.id);
  mkdirSync(pasta, { recursive: true });
  const arquivo = path.join(pasta, `${caso.id}.hestia.json`);
  writeFileSync(arquivo, serializeProject(projeto, 1));
  console.log(`gravado ${arquivo}`);
}
