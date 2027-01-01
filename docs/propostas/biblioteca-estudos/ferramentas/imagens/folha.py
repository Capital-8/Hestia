# uso: folha.py saida.png colunas larg alt spp item... ; item = cena|rotulo|az|el|zoom|x,y,z|modo
import sys,subprocess,os
from PIL import Image,ImageDraw,ImageFont
s,col,w,h,spp=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]),sys.argv[5]
T=f'/tmp/r{os.getpid()}.ppm'
it=[a.split('|')+['']*7 for a in sys.argv[6:]]
F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',17) if os.path.exists('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf') else ImageFont.load_default()
rows=(len(it)+col-1)//col; im=Image.new('RGB',(col*w,rows*(h+28)),'white'); d=ImageDraw.Draw(im)
for i,a in enumerate(it):
    t=(a[5] or '0,0,0').split(','); cmd=['/tmp/oficina/ferr/pt',a[0],T,str(w),str(h),spp,a[2] or '-32',a[3] or '18',a[4] or '1']
    if a[5]: cmd+=t
    elif a[6]: cmd+=[]
    if a[6]:
        if not a[5]: import struct; cmd=cmd  # centro automático exige alvo; modo via variável
        cmd=cmd if a[5] else cmd+centro(a[0]) if False else cmd
        if a[5]: cmd+=[a[6]]
        else: cmd+=['nan','nan','nan',a[6]]
    r=subprocess.run(cmd,capture_output=True,text=True)
    if r.stderr: print(a[0],r.stderr[:200]); continue
    x,y=(i%col)*w,(i//col)*(h+28); im.paste(Image.open(T),(x,y)); d.text((x+6,y+h+4),a[1] or a[0],fill='#222',font=F)
im.save(s)
