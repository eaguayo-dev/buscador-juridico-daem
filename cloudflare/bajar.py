import re,time,pathlib,urllib.request
base='https://www.dt.gob.cl/legislacion/1624/'
def bajar(n):
    with urllib.request.urlopen(urllib.request.Request(base+n,headers={'User-Agent':'buscador-dictamenes (uso interno)'}),timeout=30) as r: return r.read()
ids=[]
for m in range(191854,191866):
    s=bajar(f'w3-propertyvalue-{m}.html').decode('utf-8','replace'); time.sleep(1)
    # solo los artículos de la lista del mes: enlaces cuyo texto es el número del documento
    hallados=re.findall(r'<a[^>]+href="(w3-article-\d+\.html)"[^>]*>\s*(?:<[^>]+>\s*)*(ORD|DICT)',s)
    ids+= [h for h,_ in hallados]; print('mes',m,len(set(h for h,_ in hallados)),flush=True)
ids=sorted(set(ids)); print('total',len(ids),flush=True)
fallos=0
for i,n in enumerate(ids):
    f=pathlib.Path('paginas')/n
    if f.exists(): continue
    try: f.write_bytes(bajar(n)); fallos=0
    except Exception as e:
        print('fallo',n,str(e)[:80],flush=True); fallos+=1
        if fallos>=5: print('detenido'); break
    time.sleep(1)
    if i%100==99: print(i+1,flush=True)
print('listo',len(list(pathlib.Path('paginas').glob('*.html'))))
