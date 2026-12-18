// Suplemento de exemplo "Resumo da cena" (runtime script; permissões scene.read, ui.commands, ui.ribbon).
// Demonstra ctx.scene.read(): lê a cópia congelada da cena tesselada (entidades com malha, materiais, texturas)
// e devolve um relatório de contagens. Não lê o modelo paramétrico nem altera o projeto.
// A cena é montada sob demanda pelo host; entidades sem geometria própria (agrupadores) podem ter `mesh: null`.

/**
 * Handler do comando "Resumir cena".
 * @param {import('./hestia-plugin').HestiaContext} ctx
 */
export async function resumirCena(ctx) {
  if (!ctx.scene) {
    return {
      title: { pt: 'Resumo da cena', en: 'Scene summary' },
      message: {
        pt: 'Falta a permissão "Ler a cena" (scene.read).',
        en: 'The "Read the scene" (scene.read) permission is missing.',
      },
    };
  }

  const cena = await ctx.scene.read();
  const entidades = Array.isArray(cena.entities) ? cena.entities : [];

  const porTipo = new Map();
  let comMalha = 0;
  let semMalha = 0;
  let vertices = 0;
  let triangulos = 0;

  for (const e of entidades) {
    const tipo = typeof e.kind === 'string' && e.kind ? e.kind : 'desconhecido';
    porTipo.set(tipo, (porTipo.get(tipo) ?? 0) + 1);
    const mesh = e.mesh;
    if (mesh && Array.isArray(mesh.positions) && Array.isArray(mesh.indices)) {
      comMalha += 1;
      vertices += Math.floor(mesh.positions.length / 3);
      triangulos += Math.floor(mesh.indices.length / 3);
    } else {
      semMalha += 1;
    }
  }

  const linhasTipo = [...porTipo.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, 30)
    .map(([kind, n]) => `${kind}: ${n}`);

  const materiais = Array.isArray(cena.materials) ? cena.materials.length : 0;
  const texturas = Array.isArray(cena.textures) ? cena.textures.length : 0;
  ctx.log.info(`cena: ${entidades.length} entidade(s), ${comMalha} com malha, ${triangulos} triângulo(s)`);

  return {
    title: { pt: 'Resumo da cena', en: 'Scene summary' },
    message: {
      pt: [
        `Projeto: ${cena.projectName ?? '(sem nome)'} (${cena.projectId ?? '?'})`,
        `Entidades: ${entidades.length} (com malha: ${comMalha}; sem malha: ${semMalha})`,
        `Vértices: ${vertices}; triângulos: ${triangulos}`,
        `Materiais: ${materiais}; texturas: ${texturas}`,
        linhasTipo.length ? `Por tipo — ${linhasTipo.join(', ')}` : 'Nenhuma entidade na cena.',
      ].join('\n'),
      en: [
        `Project: ${cena.projectName ?? '(unnamed)'} (${cena.projectId ?? '?'})`,
        `Entities: ${entidades.length} (with mesh: ${comMalha}; without mesh: ${semMalha})`,
        `Vertices: ${vertices}; triangles: ${triangulos}`,
        `Materials: ${materiais}; textures: ${texturas}`,
        linhasTipo.length ? `By kind — ${linhasTipo.join(', ')}` : 'No entities in the scene.',
      ].join('\n'),
    },
  };
}
