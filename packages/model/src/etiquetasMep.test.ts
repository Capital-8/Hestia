import { describe, expect, it } from 'vitest';
import { CHAVES_ETIQUETAS_MEP, ETIQUETAS_MEP_PADRAO, algumaEtiquetaLigada, createEmptyProject, etiquetasMepDe, migrateProject, serializeProject } from './index.ts';

describe('etiquetas MEP: configuração do projeto (ficha F8)', () => {
  it('padrão: todas as categorias desligadas', () => {
    expect(Object.values(ETIQUETAS_MEP_PADRAO).every((v) => v === false)).toBe(true);
    expect(CHAVES_ETIQUETAS_MEP).toHaveLength(7);
  });
  it('sem configuração (ausente ou nula) lê o padrão', () => {
    expect(etiquetasMepDe(undefined)).toEqual(ETIQUETAS_MEP_PADRAO);
    expect(etiquetasMepDe(null)).toEqual(ETIQUETAS_MEP_PADRAO);
    expect(etiquetasMepDe({})).toEqual(ETIQUETAS_MEP_PADRAO);
  });
  it('valor que não é true vira desligado (defensivo)', () => {
    const lido = etiquetasMepDe({ etiquetasMep: { tuboDn: 'sim' as unknown as boolean, circuito: 1 as unknown as boolean, quadro: true } });
    expect(lido.tuboDn).toBe(false);
    expect(lido.circuito).toBe(false);
    expect(lido.quadro).toBe(true);
  });
  it('mescla parcial: campos ausentes ficam desligados e os ligados valem', () => {
    const lido = etiquetasMepDe({ etiquetasMep: { conexao: true } });
    expect(lido.conexao).toBe(true);
    expect(lido.tuboCota).toBe(false);
  });
  it('algumaEtiquetaLigada: falso com tudo desligado, verdadeiro com uma ligada', () => {
    expect(algumaEtiquetaLigada(etiquetasMepDe(undefined))).toBe(false);
    expect(algumaEtiquetaLigada(etiquetasMepDe({ etiquetasMep: { tuboSistema: true } }))).toBe(true);
  });
  it('JSON ida e volta mantém a configuração', () => {
    const p = createEmptyProject('t');
    p.settings.etiquetasMep = { tuboDn: true, tuboCota: false, circuito: true, quadro: true };
    const volta = migrateProject(JSON.parse(serializeProject(p)));
    expect(etiquetasMepDe(volta.settings)).toEqual(etiquetasMepDe(p.settings));
    expect(volta.settings.etiquetasMep).toEqual({ tuboDn: true, tuboCota: false, circuito: true, quadro: true });
  });
  it('projeto sem o campo migra sem erro e lê o padrão', () => {
    const p = createEmptyProject('t');
    delete p.settings.etiquetasMep;
    const raw = JSON.parse(serializeProject(p));
    delete raw.settings.etiquetasMep;
    const migrado = migrateProject(raw);
    expect(migrado.settings.etiquetasMep).toBeUndefined();
    expect(etiquetasMepDe(migrado.settings)).toEqual(ETIQUETAS_MEP_PADRAO);
  });
});
