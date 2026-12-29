import {
  armadurasEfetivasApoioLaje,
  comArmaduraNoApoioLaje,
  isSlab,
  itemArmaduraApoioLaje,
  validarArmaduraBalancoLaje,
  validarArmadurasApoioLaje,
  valoresIniciaisArmaduraBalancoLaje,
  valoresIniciaisArmaduraApoioLaje,
  vizinhosDoApoioLaje,
  type ApoioBordaLaje,
  type ArmaduraApoioLaje,
  type ArmaduraBalancoLaje,
  type Id,
  type Project,
  type ProjectStore,
  type Slab,
} from '@hestia/model';

export interface ArmaduraApoioPainel {
  apoio: ApoioBordaLaje;
  item: ArmaduraApoioLaje;
  vizinhoId?: Id;
}

const mesmoApoioBase = (item: { borda?: number; vigaId?: Id }, apoio: ApoioBordaLaje): boolean =>
  item.vigaId !== undefined && apoio.vigaId !== undefined ? item.vigaId === apoio.vigaId : item.borda === apoio.borda;

/**
 * Linhas da seção "armadura sobre vigas" para o painel/Editar tipo: uma por trecho (par de lajes) quando o projeto é
 * informado; sem projeto, mantém a lista efetiva por borda (ou os itens explícitos da laje).
 */
export function armadurasApoioDoPainel(slab: Slab, project?: Project): ArmaduraApoioPainel[] {
  if (project) {
    const out: ArmaduraApoioPainel[] = [];
    for (const apoio of slab.apoiosBorda ?? []) {
      if (apoio.tipo === 'livre') continue;
      if (slab.armadurasApoio !== undefined && !slab.armadurasApoio.some((x) => mesmoApoioBase(x, apoio))) continue;
      const vizinhos = apoio.tipo === 'eixo' ? vizinhosDoApoioLaje(project, slab, apoio) : [];
      if (vizinhos.length === 0) {
        out.push({ apoio, item: itemArmaduraApoioLaje(slab, apoio).item });
      } else {
        for (const v of vizinhos) {
          const temPar = slab.armadurasApoio?.some((x) => mesmoApoioBase(x, apoio) && x.vizinhoId === v.slab.id) ?? false;
          const vizinhoId = vizinhos.length > 1 || temPar ? v.slab.id : undefined;
          out.push({
            apoio,
            item: itemArmaduraApoioLaje(slab, apoio, v.slab.id).item,
            ...(vizinhoId !== undefined ? { vizinhoId } : {}),
          });
        }
      }
    }
    return out;
  }
  if (slab.armadurasApoio !== undefined) {
    const out: ArmaduraApoioPainel[] = [];
    for (const apoio of slab.apoiosBorda ?? []) {
      if (apoio.tipo === 'livre') continue;
      for (const item of slab.armadurasApoio.filter((x) => mesmoApoioBase(x, apoio))) {
        out.push({ apoio, item, ...(item.vizinhoId !== undefined ? { vizinhoId: item.vizinhoId } : {}) });
      }
    }
    return out;
  }
  return armadurasEfetivasApoioLaje(slab).map(({ apoio, item }) => ({ apoio, item }));
}

/** Valores do balanço para o painel: o campo da laje ou o ponto de partida editável. */
export function armaduraBalancoDoPainel(slab: Slab): ArmaduraBalancoLaje {
  return slab.armaduraBalanco ? { ...slab.armaduraBalanco } : { ...valoresIniciaisArmaduraBalancoLaje() };
}

/** Cria a base com todas as bordas apoiadas (para a primeira edição não apagar as demais). */
export function listaBaseDa(project: Project, slab: Slab): ArmaduraApoioLaje[] {
  if (slab.armadurasApoio !== undefined) return slab.armadurasApoio.map((a) => ({ ...a }));
  void project;
  return (slab.apoiosBorda ?? [])
    .filter((a) => a.tipo !== 'livre')
    .map((a) => ({
      ...valoresIniciaisArmaduraApoioLaje(a.tipo === 'face' ? 'face' : 'eixo'),
      borda: a.borda,
      ...(a.vigaId !== undefined ? { vigaId: a.vigaId } : {}),
    }));
}

/** Edita (ou remove com `null`) a armadura de uma borda apoiada; um passo de desfazer. */
export function editarArmaduraApoioLaje(
  store: ProjectStore,
  slabId: Id,
  apoio: Pick<ApoioBordaLaje, 'borda' | 'tipo' | 'vigaId'> & { vizinhoId?: Id },
  patch: Partial<ArmaduraApoioLaje> | null,
  rotulo = 'armadura sobre viga',
): boolean {
  const project = store.project;
  const slab = project.elements[slabId];
  if (!slab || !isSlab(slab)) return false;
  const base = listaBaseDa(project, slab);
  const vizinhoId = patch && 'vizinhoId' in patch ? patch.vizinhoId : apoio.vizinhoId;
  const atual = itemArmaduraApoioLaje(slab, apoio, vizinhoId).item;
  let nova: ArmaduraApoioLaje | null;
  if (patch === null) nova = null;
  else {
    nova = {
      ...atual,
      ...patch,
      bitolaMm: patch.bitolaMm ?? atual.bitolaMm,
      espacamentoCm: patch.espacamentoCm ?? atual.espacamentoCm,
      esquerdaM: Math.max(0, patch.esquerdaM ?? atual.esquerdaM),
      direitaM: Math.max(0, patch.direitaM ?? atual.direitaM),
    };
    if (vizinhoId !== undefined) nova.vizinhoId = vizinhoId;
    else delete nova.vizinhoId;
    const erro = validarArmadurasApoioLaje([nova]);
    if (erro) return false;
  }
  const apoioAlvo = { ...apoio, ...(vizinhoId !== undefined ? { vizinhoId } : {}) };
  const lista = comArmaduraNoApoioLaje(base, apoioAlvo, nova);
  store.exec({ type: 'updateElements', ids: [slabId], patch: { armadurasApoio: lista } as never }, rotulo);
  return true;
}

/** Edita a armadura do balanço (principal + distribuição); um passo de desfazer. */
export function editarArmaduraBalancoLaje(
  store: ProjectStore,
  slabId: Id,
  patch: Partial<ArmaduraBalancoLaje>,
  rotulo = 'armadura do balanço',
): boolean {
  const project = store.project;
  const slab = project.elements[slabId];
  if (!slab || !isSlab(slab)) return false;
  const base = armaduraBalancoDoPainel(slab);
  const nova: ArmaduraBalancoLaje = {
    ...base,
    ...patch,
    dentroPainelM: Math.max(0, patch.dentroPainelM ?? base.dentroPainelM),
    dobraPontaM: Math.max(0, patch.dobraPontaM ?? base.dobraPontaM),
  };
  const erro = validarArmaduraBalancoLaje(nova);
  if (erro) return false;
  store.exec({ type: 'updateElements', ids: [slabId], patch: { armaduraBalanco: nova } as never }, rotulo);
  return true;
}
