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
import { docsActions } from '../../apps/web/src/actions/docs/index.ts';
import { modelActions } from '../../apps/web/src/actions/model/index.ts';
import type { Caso } from '../../apps/web/src/actions/model/casasProvaLista.ts';
import { PROGRAMAS_DE_ESTUDO } from '../arquiteto/programas-estudo.ts';
import { mobiliar } from './mobiliar.mts';

const registry = createActionRegistry([...modelActions, ...docsActions]);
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
  const rodar = async (acao: string, params: Record<string, unknown>): Promise<void> => {
    const saida = await registry.run(acao, params as never, ctx());
    for (const c of (saida.commands ?? []) as readonly Command[]) applyCommand(ensaio, c);
  };
  // As imagens sempre levam a cobertura, para mostrar o volume (o teste cobre os casos sem telhado).
  await rodar(caso.acao, { ...(caso.params as Record<string, unknown>), telhado: true });
  const moveis = mobiliar(ensaio, (prefixo) => `${prefixo}_${++seq}`);
  for (const c of moveis.commands) applyCommand(ensaio, c);
  if (moveis.semLugar.length) console.log(`${caso.id} sem lugar: ${moveis.semLugar.join('; ')}`);
  for (const e of Object.values(ensaio.elements)) {
    if (e.kind === 'room') applyCommand(ensaio, { type: 'updateRoom', id: e.id, patch: { labelFields: ['name', 'area'] } });
  }
  for (const nivel of ensaio.levels) {
    if (Object.values(ensaio.elements).some((e) => e.kind === 'wall' && e.levelId === nivel.id)) {
      // Duas linhas por lado: eixos das paredes e total.
      await rodar('cotas.automaticas', { levelId: nivel.id, lados: 'todos', aberturas: false, internas: false, geometria: false, contornos: false, espessura: 'eixo' });
    }
  }
  return ensaio;
}

for (const caso of PROGRAMAS_DE_ESTUDO) {
  const projeto = await gerar(caso);
  const pasta = path.join(BASE, caso.id);
  mkdirSync(pasta, { recursive: true });
  const arquivo = path.join(pasta, `${caso.id}.hestia.json`);
  writeFileSync(arquivo, serializeProject(projeto, 1));
  console.log(`gravado ${arquivo}`);
}
