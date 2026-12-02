// PRNG determinístico com semente (mulberry32). É a única fonte de aleatoriedade do motor.

export function criarPrng(semente) {
  let a = semente >>> 0;
  return function proximo() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Semente da tentativa `i` a partir da semente base. */
export function derivar(base, i) {
  const r = criarPrng((base >>> 0) ^ Math.imul(i + 1, 0x9e3779b1));
  r();
  return Math.floor(r() * 4294967296) >>> 0;
}

export function escolher(rng, lista) {
  return lista[Math.floor(rng() * lista.length)];
}

export function embaralhar(rng, lista) {
  const v = lista.slice();
  for (let i = v.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [v[i], v[j]] = [v[j], v[i]];
  }
  return v;
}
