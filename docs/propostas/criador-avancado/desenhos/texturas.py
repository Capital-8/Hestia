# Passa as texturas de tecido, pedra e madeira do Hestia para o formato que o pts lê. Rodar da raiz do repositório.
import glob,os,struct
from PIL import Image
S=os.environ.get('CRIADOR_SAIDA','test-results/criador')+'/tex/'; os.makedirs(S,exist_ok=True)
for a in glob.glob('apps/web/public/texturas-basicas/*.webp'):
    im=Image.open(a).convert('RGB'); im.thumbnail((1024,1024)); n=os.path.splitext(os.path.basename(a))[0]
    open(f'{S}w_{n}.raw','wb').write(struct.pack('<II',*im.size)+im.tobytes())
