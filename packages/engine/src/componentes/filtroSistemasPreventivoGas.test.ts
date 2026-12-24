import { createEmptyProject, familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { efeitoDoFiltro, efeitosDoFiltro } from './filtroSistemas.ts';

/* Regra única do abrigo de gás na planta do preventivo: o equipamento preventivo com chamada não é escondido pelo
 * filtro do DOMÍNIO; a tubulação e as conexões continuam escondidas, e sistema específico / demais disciplinas não mudam. */

const comp = (id: string, familyId: string, extra: Partial<Component> = {}): Component => ({
  id, kind: 'component', familyId, typeId: null, levelId: 'lv_0', order: 1, x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
});

function cena(): Project {
  const p = createEmptyProject('gas-preventivo');
  const abrigo = structuredClone(familiaDaBiblioteca('fam_inc_abrigo_gas')!);
  const tubo = structuredClone(familiaDaBiblioteca('fam_tubo_gas')!);
  p.componentFamilies = { [abrigo.id]: abrigo, [tubo.id]: tubo };
  p.elements.abrigo = comp('abrigo', 'fam_inc_abrigo_gas', { typeId: 'gas2' });
  p.elements.tubo = comp('tubo', 'fam_tubo_gas', { typeId: 'dn20' });
  return p;
}

describe('filtro de sistemas na planta do preventivo: abrigo de gás', () => {
  it('na planta preventivo o abrigo com chamada não é escondido pelo domínio; o tubo de gás continua escondido', () => {
    const p = cena();
    const filtro = { 'dominio:gas': { oculto: true } };
    const preventivo = efeitosDoFiltro(p, filtro, { plantaPreventivo: true });
    expect(preventivo.ocultos.has('abrigo')).toBe(false);
    expect(preventivo.ocultos.has('tubo')).toBe(true);
    // Sem o contexto da planta preventivo (arquitetura, elétrica, hidráulica, corte, 3D) nada muda.
    const normal = efeitosDoFiltro(p, filtro);
    expect(normal.ocultos.has('abrigo')).toBe(true);
    expect(normal.ocultos.has('tubo')).toBe(true);
    // O cache separa os dois contextos para o mesmo objeto de filtro.
    expect(efeitosDoFiltro(p, filtro)).toBe(normal);
    expect(efeitosDoFiltro(p, filtro, { plantaPreventivo: true })).toBe(preventivo);
  });

  it('ocultação no sistema específico do equipamento continua valendo', () => {
    const p = cena();
    const abrigo = p.elements.abrigo as Component;
    abrigo.ligacoes = { entrada: { componenteId: 'tubo', ligacaoId: 'a', sistemaId: 'sis_gas_abrigo' } };
    const filtro = { 'dominio:gas': { oculto: true }, sis_gas_abrigo: { oculto: true } };
    expect(efeitoDoFiltro(p, abrigo, filtro, { plantaPreventivo: true }).oculto).toBe(true);
    expect(efeitosDoFiltro(p, filtro, { plantaPreventivo: true }).ocultos.has('abrigo')).toBe(true);
  });
});
