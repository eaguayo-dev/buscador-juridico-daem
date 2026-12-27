# Lee ./paginas y arma dt.db (para revisar) y dt.sql (para subir a la base D1).
import re, html, pathlib, sqlite3

BASE = 'https://www.dt.gob.cl/legislacion/1624/'
MESES = {m: i for i, m in enumerate('ene feb mar abr may jun jul ago sep oct nov dic'.split(), 1)}
FECHA = r'\d{1,2}-[a-z]{3}-\d{4}'
TABLA = 'create table documentos(id integer primary key, numero text, fecha text, materia text, resumen text, url text, pdf text);'
INDICE = ("create virtual table busqueda using fts5(materia, resumen, content='documentos', content_rowid='id', "
          'tokenize="unicode61 remove_diacritics 2");')
RECONSTRUIR = "insert into busqueda(busqueda) values('rebuild');"


def lineas(s):
    s = re.sub(r'<(script|style).*?</\1>', '', s, flags=re.S)
    return [l.strip() for l in html.unescape(re.sub(r'<[^>]+>', '\n', s)).split('\n') if l.strip()]


def leer(p):
    s = p.read_text('utf-8', 'replace')
    l = lineas(s)
    n = int(p.stem.split('-')[-1])
    if 'Autor:' in l:
        a = l.index('Autor:')
        f = next(i for i in range(a, a + 6) if re.fullmatch(FECHA, l[i]))
    else:  # formato antiguo, sin autor
        f = next(i for i in range(l.index('Inicio'), len(l)) if re.fullmatch(FECHA, l[i]))
        a = f
    numero = l[0].split(' - ')[0]
    fin = next((i for i in range(f + 1, len(l)) if l[i] in ('pdf', 'doc', 'Concordancias')), len(l))
    cuerpo = l[f + 1:fin]
    while cuerpo and (cuerpo[-1].replace(' ', '') == numero.replace(' ', '') or cuerpo[-1].startswith('Número del')):
        cuerpo.pop()
    d, m, y = l[f].split('-')
    pdf = re.search(rf'href="(articles-{n}_recurso_(?:\d+|pdf)\.pdf)"', s)
    return (n, numero, f'{y}-{MESES[m]:02d}-{int(d):02d}', l[a - 1], ' '.join(cuerpo),
            BASE + p.name, BASE + pdf[1] if pdf else None)


def literal(v):
    if v is None:
        return 'null'
    return str(v) if isinstance(v, int) else "'" + v.replace('\0', '').replace("'", "''") + "'"


filas, sin_leer = [], []
for p in pathlib.Path('paginas').glob('*.html'):
    try:
        filas.append(leer(p))
    except (ValueError, StopIteration, KeyError, IndexError):
        sin_leer.append(p.name)
filas.sort()
if not filas:
    raise SystemExit('No hay páginas en ./paginas: no se toca dt.sql')

sql = ['drop table if exists busqueda;', 'drop table if exists documentos;', TABLA]
sql += [f"insert into documentos values({','.join(map(literal, f))});" for f in filas]
sql += [INDICE, RECONSTRUIR]
pathlib.Path('dt.sql').write_text('\n'.join(sql) + '\n')
pathlib.Path('dt.db').unlink(missing_ok=True)
db = sqlite3.connect('dt.db')
db.executescript('\n'.join(sql))
db.commit()
print('cargados', len(filas), '| sin leer', len(sin_leer), sin_leer[:5])
