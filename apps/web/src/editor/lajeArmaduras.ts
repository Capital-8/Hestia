import {
  armadurasEfetivasApoioLaje,
  comArmaduraNoApoioLaje,
  isSlab,
  validarArmaduraBalancoLaje,
  validarArmadurasApoioLaje,
  valoresIniciaisArmaduraBalancoLaje,
  valoresIniciaisArmaduraApoioLaje,
  type ApoioBordaLaje,
  type ArmaduraApoioLaje,
  type ArmaduraBalancoLaje,
  type Id,
  type Project,
  type ProjectStore,
  type Slab,
} from '@hestia/model';

/** Lista efetiva de armadura de apoio da laje para o painel: explícita ou o ponto de partida de cada borda apoiada. */
export function armadurasApoioDoPainel(slab: Slab): Array<{ apoio: ApoioBordaLaje; item: ArmaduraApoioLaje }> {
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
  apoio: Pick<ApoioBordaLaje, 'borda' | 'tipo' | 'vigaId'>,
  patch: Partial<ArmaduraApoioLaje> | null,
  rotulo = 'armadura sobre viga',
): boolean {
  const project = store.project;
  const slab = project.elements[slabId];
  if (!slab || !isSlab(slab)) return false;
  const base = listaBaseDa(project, slab);
  const atual = base.find((a) => (apoio.vigaId !== undefined ? a.vigaId === apoio.vigaId : a.borda === apoio.borda)) ?? {
    ...valoresIniciaisArmaduraApoioLaje(apoio.tipo === 'face' ? 'face' : 'eixo'),
    borda: apoio.borda,
    ...(apoio.vigaId !== undefined ? { vigaId: apoio.vigaId } : {}),
  };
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
    const erro = validarArmadurasApoioLaje([nova]);
    if (erro) return false;
  }
  const lista = comArmaduraNoApoioLaje(base, apoio, nova);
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
