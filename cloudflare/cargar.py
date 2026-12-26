import re,html,pathlib,sqlite3
def lineas(s):
    s=re.sub(r'<(script|style).*?</\1>','',s,flags=re.S)
    return [l.strip() for l in html.unescape(re.sub(r'<[^>]+>','\n',s)).split('\n') if l.strip()]
pathlib.Path('dt.db').unlink(missing_ok=True)
db=sqlite3.connect('dt.db')
db.execute('create table documentos(id integer primary key, numero text, fecha text, materia text, resumen text, url text, pdf text)')
M={m:i for i,m in enumerate('ene feb mar abr may jun jul ago sep oct nov dic'.split(),1)}
mal=0
for p in pathlib.Path('paginas').glob('*.html'):
    s=p.read_text('utf-8','replace'); l=lineas(s); n=int(p.stem.split('-')[-1])
    try:
        a=l.index('Autor:'); f=next(i for i in range(a,a+6) if re.fullmatch(r'\d{1,2}-[a-z]{3}-\d{4}',l[i]))
        num=l[0].split(' - ')[0]
        fin=next((i for i in range(f+1,len(l)) if l[i]=='pdf' or l[i]=='Concordancias'),len(l))
        cuerpo=l[f+1:fin]
        if cuerpo and cuerpo[-1].replace(' ','')==num.replace(' ',''): cuerpo.pop()
        d,m,y=l[f].split('-')
        pdf=re.search(rf'href="(articles-{n}_recurso_\d+\.pdf)"',s)
        base='https://www.dt.gob.cl/legislacion/1624/'
        db.execute('insert into documentos values(?,?,?,?,?,?,?)',(n,num,f'{y}-{M[m]:02d}-{int(d):02d}',l[a-1],' '.join(cuerpo),base+p.name,base+pdf[1] if pdf else None))
    except (ValueError,StopIteration,KeyError): mal+=1
db.execute("create virtual table busqueda using fts5(materia, resumen, content='documentos', content_rowid='id', tokenize=\"unicode61 remove_diacritics 2\")")
db.execute("insert into busqueda(busqueda) values('rebuild')"); db.commit()
q=lambda s,*a: db.execute(s,a).fetchall()
print('cargados',q('select count(*) from documentos')[0][0],'sin leer',mal,'| resumen vacío',q("select count(*) from documentos where length(resumen)<40")[0][0])
print('base KB',pathlib.Path('dt.db').stat().st_size//1024)
for c in ['feriado','asistentes educacion','jornada docente','vacaciones']:
    cons=' '.join(f'{w}*' for w in c.split())
    r=q('select d.numero,d.fecha,substr(d.materia,1,70) from busqueda join documentos d on d.id=busqueda.rowid where busqueda match ? order by bm25(busqueda,3,1) limit 3',cons)
    print('\n»',c,q('select count(*) from busqueda where busqueda match ?',cons)[0][0]); [print('  ',*x) for x in r]
for x in q('select numero,fecha,materia,substr(resumen,1,200) from documentos order by id desc limit 2'): print(x)
