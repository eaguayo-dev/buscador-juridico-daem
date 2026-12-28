# Descarga las páginas de dictámenes de la Dirección del Trabajo en ./paginas (no repite las ya bajadas).
# Uso: python3 bajar.py            todos los años
#      python3 bajar.py 2026 2027  solo esos años
import re, sys, time, html, pathlib, urllib.request

BASE = 'https://www.dt.gob.cl/legislacion/1624/'
MESES = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split()


def bajar(nombre):
    for intento in range(3):
        try:
            pedido = urllib.request.Request(BASE + nombre, headers={'User-Agent': 'buscador-dictamenes (uso interno)'})
            with urllib.request.urlopen(pedido, timeout=30) as r:
                return r.read()
        except Exception:
            if intento == 2:
                raise
            time.sleep(10)


def enlaces(s):
    return [(h, ' '.join(html.unescape(re.sub(r'<[^>]+>', ' ', t)).split()))
            for h, t in re.findall(r'<a[^>]+href="([^"]+\.html)"[^>]*>(.*?)</a>', s, re.S)]


# El sitio de la DT lista la página de cada año: así entran los antiguos y los que se vayan sumando.
indice = bajar('w3-channel.html').decode('utf-8', 'replace')
ANIOS = {int(t): int(h.split('-')[-1].split('.')[0]) for h, t in enlaces(indice)
         if re.fullmatch(r'(19|20)\d\d', t) and re.fullmatch(r'w3-propertyvalue-\d+\.html', h)}
if len(ANIOS) < 20:
    sys.exit('detenido: no se pudo leer la lista de años')

carpeta = pathlib.Path('paginas')
carpeta.mkdir(exist_ok=True)
fallos = seguidos = 0
for anio in [int(a) for a in sys.argv[1:]] or sorted(ANIOS, reverse=True):
    s = bajar(f'w3-propertyvalue-{ANIOS[anio]}.html').decode('utf-8', 'replace')
    time.sleep(1)
    meses = sorted({h for h, t in enlaces(s)
                    if t.lower() in MESES and re.fullmatch(r'w3-propertyvalue-\d+\.html', h)})
    nombres = set()
    # Los años muy antiguos no tienen meses: los documentos están en la página del año.
    for mes in [None, *meses]:
        p = s if mes is None else bajar(mes).decode('utf-8', 'replace')
        time.sleep(0 if mes is None else 1)
        # El nombre viene del sitio y se usa como nombre de archivo: solo se acepta esta forma exacta.
        nombres |= {h for h, t in enlaces(p)
                    if re.fullmatch(r'w3-article-\d+\.html', h) and re.match(r'(ORD|DICT)', t, re.I)}
    nuevos = 0
    for nombre in sorted(nombres):
        archivo = carpeta / nombre
        if archivo.exists():
            continue
        try:
            archivo.write_bytes(bajar(nombre))
            nuevos += 1
            seguidos = 0
        except Exception as e:
            print('fallo', nombre, str(e)[:80], flush=True)
            fallos += 1
            seguidos += 1
            if seguidos >= 8:
                sys.exit('detenido: demasiados fallos seguidos')
        time.sleep(1)
    print(f'año {anio}: {len(nombres)} en el sitio, {nuevos} nuevos', flush=True)
print(f'TERMINADO, fallos: {fallos}, páginas en disco: {len(list(carpeta.glob("*.html")))}')
