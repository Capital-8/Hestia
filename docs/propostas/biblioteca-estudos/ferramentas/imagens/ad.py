# ad.py saida.png larg alt spp colunas(Antes,Depois,Por dentro) item...  ; item = rotulo|cenaA|cenaB|cenaC|az|el|zoom
import sys,subprocess
from PIL import Image,ImageDraw,ImageFont
s,w,h,spp,cols=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),sys.argv[4],sys.argv[5].split(',')
import os; T=f'/tmp/ad{os.getpid()}.ppm'
it=[a.split('|') for a in sys.argv[6:]]; n=len(cols)
B=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',24); F=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',21)
im=Image.new('RGB',(n*w+(n-1)*10,44+len(it)*(h+42)),'white'); d=ImageDraw.Draw(im)
for i,c in enumerate(cols): d.text((i*(w+10)+8,8),c,fill='#222',font=B)
for r,a in enumerate(it):
    y=44+r*(h+42)
    for i in range(n):
        c=a[1+i]
        if not c: continue
        x=subprocess.run(['/tmp/oficina/ferr/pt',c,T,str(w),str(h),spp,a[1+n],a[2+n],a[3+n]],capture_output=True,text=True)
        if x.stderr: print(c,x.stderr[:200]); continue
        im.paste(Image.open(T),(i*(w+10),y))
    d.text((8,y+h+7),a[0],fill='#333',font=F)
im.save(s)
