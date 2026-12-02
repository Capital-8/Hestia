// Carrega o conjunto de regras (dados/regras.*.json) e oferece consulta por id.
// Camadas: base, depois sobrescritas { id: valor } (ex.: vindas do brief ou do usuário).

/**
 * @param {object} json conteúdo de um arquivo hestia-regras/1
 * @param {Record<string, number|boolean>} [sobrescritas]
 */
export function carregarRegras(json, sobrescritas = {}) {
  if (!json || json.schema !== 'hestia-regras/1') throw new Error('regras: schema inválido');
  const porId = new Map();
  for (const r of json.regras) {
    if (porId.has(r.id)) throw new Error(`regras: id duplicado ${r.id}`);
    porId.set(r.id, { ...r });
  }
  for (const [id, v] of Object.entries(sobrescritas)) {
    const r = porId.get(id);
    if (!r) throw new Error(`regras: sobrescrita de id inexistente ${id}`);
    r.valor = v;
  }
  return {
    pacote: json.pacote,
    aviso: json.aviso ?? '',
    /** Valor da regra; lança se não existir (nunca devolve literal escondido). */
    valor(id) {
      const r = porId.get(id);
      if (!r) throw new Error(`regras: id inexistente ${id}`);
      return r.valor;
    },
    tem: (id) => porId.has(id),
    /** true se a regra é dura. */
    dura: (id) => {
      const r = porId.get(id);
      if (!r) throw new Error(`regras: id inexistente ${id}`);
      return r.dureza === 'dura';
    },
    peso: (id) => porId.get(id)?.peso ?? 1,
    porque: (id) => porId.get(id)?.porque ?? '',
    todas: () => [...porId.values()],
  };
}
