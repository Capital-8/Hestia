/*
 * Leitura de uma imagem escolhida pelo usuário (importação de panorama). Fica fora das pastas de render de
 * propósito: aqui o canvas decodifica um arquivo de entrada, nunca produz uma foto a partir da tela.
 */

/** Decodifica PNG/JPEG/WebP para pixels RGBA8 usando o ambiente DOM do navegador. */
export async function decodificarImagemNavegador(file: File): Promise<{ width: number; height: number; rgba8: Uint8ClampedArray }> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') {
    throw new Error('conversão de PNG/JPEG para HDRI requer o ambiente gráfico do aplicativo');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('contexto 2D indisponível para converter imagem HDRI');
    ctx.drawImage(bitmap, 0, 0);
    const imgData = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    return { width: bitmap.width, height: bitmap.height, rgba8: imgData.data };
  } finally {
    bitmap.close();
  }
}
