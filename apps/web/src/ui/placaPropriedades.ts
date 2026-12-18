import { planejarPlacaNoPonto, resolverComponente } from '@hestia/engine';
import { familiaDaBiblioteca, isComponent, type Component, type Familia, type Id, type MontagemPlaca, type Project, type ProjectStore } from '@hestia/model';
import { TAMANHOS_PADRAO_PLACA } from '@hestia/model';

/*
 * Ações puras do painel da placa de sinalização (sem React): reconhecer a família, achar o tamanho padrão e aplicar o
 * texto da placa selecionada às outras placas iguais (mesma família e mesmo conteúdo), numa transação só.
 */

export function ehFamiliaPlaca(familia: Familia): boolean {
  return familia.id.startsWith('fam_inc_placa_') && familia.parametros.some((p) => p.id === 'conteudo');
}

export function tamanhoPresetDe(largura: number, altura: number): string {
  const achado = TAMANHOS_PADRAO_PLACA.find((x) => Math.abs(x.largura - largura) < 1e-6 && Math.abs(x.altura - altura) < 1e-6);
  return achado?.id ?? 'livre';
}

function textoDe(env: Record<string, unknown>, id: string): string {
  const v = env[id];
  return typeof v === 'string' ? v : '';
}

/**
 * Projeto salvo guarda a cópia da família da época: um conteúdo mais novo não está nas opções dela. Antes de gravá-lo nas
 * placas `ids`, acrescenta as opções da biblioteca à cópia (só opções: o desenho das placas existentes não muda).
 */
export function completarConteudosDaPlaca(store: ProjectStore, ids: readonly Id[], conteudo: string): void {
  const familias = new Set<Id>();
  for (const id of ids) {
    const c = store.project.elements[id];
    if (c && isComponent(c)) familias.add(c.familyId);
  }
  for (const familyId of familias) {
    const familia = store.project.componentFamilies?.[familyId];
    const atual = familia?.parametros.find((p) => p.id === 'conteudo');
    if (!familia || !atual?.opcoes || atual.opcoes.some((o) => o.valor === conteudo)) continue;
    const novas = familiaDaBiblioteca(familyId)?.parametros.find((p) => p.id === 'conteudo')?.opcoes ?? [];
    const opcoes = [...atual.opcoes, ...novas.filter((n) => !atual.opcoes!.some((o) => o.valor === n.valor))];
    store.exec({
      type: 'upsertFamily',
      family: { ...familia, parametros: familia.parametros.map((p) => (p.id === 'conteudo' ? { ...p, opcoes } : p)) },
    });
  }
}

export function placasIguais(p: Project, fonte: Component): Component[] {
  const familia = p.componentFamilies?.[fonte.familyId];
  if (!familia || !ehFamiliaPlaca(familia)) return [];
  const conteudo = resolverComponente(p, fonte).env.conteudo;
  return Object.values(p.elements)
    .filter((e): e is Component => isComponent(e) && e.id !== fonte.id && e.familyId === fonte.familyId && resolverComponente(p, e).env.conteudo === conteudo)
    .sort((a, b) => (a.order !== b.order ? a.order - b.order : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Copia o texto principal e a segunda linha da primeira placa selecionada para as demais placas iguais. */
export function aplicarTextoPlacaTodasIguais(store: ProjectStore, ids: readonly Id[]): number {
  const fonte = ids.map((id) => store.project.elements[id]).find((e): e is Component => isComponent(e) && ehFamiliaPlaca(store.project.componentFamilies?.[e.familyId] ?? ({} as Familia)));
  if (!fonte) return 0;
  const familia = store.project.componentFamilies?.[fonte.familyId];
  if (!familia || !ehFamiliaPlaca(familia)) return 0;
  const envFonte = resolverComponente(store.project, fonte).env;
  const texto = textoDe(envFonte, 'texto');
  const texto2 = textoDe(envFonte, 'texto2');
  const alvos = placasIguais(store.project, fonte).filter((c) => {
    const env = resolverComponente(store.project, c).env;
    return textoDe(env, 'texto') !== texto || textoDe(env, 'texto2') !== texto2;
  });
  if (alvos.length === 0) return 0;
  store.transaction('Placa: aplicar texto às iguais', () => {
    for (const alvo of alvos) {
      const values = { ...(alvo.values ?? {}), texto, texto2 };
      store.exec({ type: 'updateComponent', id: alvo.id, patch: { values } });
    }
  });
  return alvos.length;
}

/** Arrasta a chamada numerada da placa para o ponto dado (m, no plano do nível), numa transação de desfazer. */
export function moverChamadaPlaca(store: ProjectStore, id: Id, at: { x: number; y: number }): boolean {
  const alvo = store.project.elements[id];
  if (!isComponent(alvo)) return false;
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y)) return false;
  store.transaction('Placa: mover chamada', () => {
    store.exec({ type: 'updateComponent', id, patch: { chamadaPlaca: { x: at.x, y: at.y } } });
  });
  return true;
}

/** Grava L e A (mm) nas placas selecionadas, limitados à faixa da família, numa transação. */
export function aplicarTamanhoPlaca(store: ProjectStore, ids: readonly Id[], larguraMm: number, alturaMm: number): boolean {
  const L = Math.min(6000, Math.max(1, Math.round(larguraMm * 1000) / 1000));
  const A = Math.min(6000, Math.max(1, Math.round(alturaMm * 1000) / 1000));
  const alvos = ids.map((id) => store.project.elements[id]).filter(isComponent);
  if (alvos.length === 0) return false;
  store.transaction('mov_undo_parametro', () => {
    for (const c of alvos) {
      store.exec({ type: 'updateComponent', id: c.id, patch: { values: { ...(c.values ?? {}), L, A } } });
    }
  });
  return true;
}


/** Troca a montagem da placa selecionada e reposiciona pela regra nova (parede, sobre porta, bandeira ou suspensa). */
export function reposicionarPlacaMontagem(store: ProjectStore, id: Id, montagem: MontagemPlaca): boolean {
  const p = store.project;
  const c = p.elements[id];
  if (!isComponent(c)) return false;
  const familia = p.componentFamilies?.[c.familyId];
  if (!familia || !ehFamiliaPlaca(familia)) return false;
  const candidato: Component = { ...c, values: { ...(c.values ?? {}), montagem } };
  const env = resolverComponente(p, candidato).env;
  const L = typeof env.L === 'number' && Number.isFinite(env.L) && env.L > 0 ? env.L : 300;
  const E = env.tecnologia === 'iluminada' ? 0.06 : 0.003;
  const lx = L / 2000;
  const ly = E / 2;
  const mx = c.mirrored ? -lx : lx;
  const cos = Math.cos(c.rotation);
  const sin = Math.sin(c.rotation);
  const centro = { x: c.x + mx * cos - ly * sin, y: c.y + mx * sin + ly * cos };
  const pos = planejarPlacaNoPonto(p, c.levelId, familia, candidato, centro, { montagem });
  if (!pos) return false;
  const values = { ...(c.values ?? {}), montagem: pos.montagem, hInst: pos.hInstMm, L: pos.L, A: pos.A, conteudo: pos.conteudo };
  store.transaction('Reposicionar placa', () => {
    store.exec({
      type: 'updateComponent',
      id,
      patch: { x: pos.x, y: pos.y, z: pos.z, rotation: pos.rotation, values, ...(pos.hospedeiro ? { hospedeiro: pos.hospedeiro } : {}) },
    });
  });
  return true;
}
