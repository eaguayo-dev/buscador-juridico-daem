// Descarga de dictámenes de la Contraloría (fuente pública) hacia la base propia.
// Programa fijo, sin IA. Uso interno del DAEM Galvarino. Pocas conexiones y con pausa.
import { createClient } from 'npm:@supabase/supabase-js@2';

const BASE_LISTA = 'https://www.contraloria.cl/appinf/LegisJuri/DictamenesGeneralesMunicipales.nsf/FormConsultaWeb2k';
const BASE_JSON = 'https://www.contraloria.cl/LegisJuri/DictamenesGeneralesMunicipales.nsf/CompletoDictamenJSON';
const BASE_DETALLE = 'https://www.contraloria.cl/LegisJuri/DictamenesGeneralesMunicipales.nsf/cgrDetalleDictamenNVDA?OpenForm&UNID=';
const UA = 'Mozilla/5.0 (DAEM Galvarino, uso interno, descarga moderada)';
const PAUSA_MS = 250;
const ESPERA_FUENTE_MS = 20_000; // tope de cada llamada a la Contraloría
const PRESUPUESTO_MS = 90_000; // deja margen para un último texto lento antes del corte de la plataforma

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Una segunda oportunidad ante lentitud o un corte pasajero.
async function conReintento<T>(que: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    console.warn(`${que}: falló, se reintenta`, String(e));
    await dormir(3000);
    return await fn();
  }
}
const pedir = (que: string, url: string) =>
  conReintento(que, async () => {
    const r = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(ESPERA_FUENTE_MS) });
    if (!r.ok) throw new Error(`${que} HTTP ${r.status}`);
    // El cuerpo se lee aquí para que el tope de tiempo y el reintento lo cubran.
    return { tipo: r.headers.get('content-type'), cuerpo: await r.arrayBuffer() };
  });

function limpiar(s: string) {
  return s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, ' ').trim();
}
async function sha256(t: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const dmaISO = (f: string) => { const [d, m, a] = f.split('/'); return `${a}-${m}-${d}`; };

async function bajarLista(desde: string, hasta: string) {
  const u = `${BASE_LISTA}?OpenForm&TextoLibre=&NumeroDictamen=&Materia=%3CCualquiera%3E&FechaDesde=${desde}&FechaHasta=${hasta}&desde=1&dpp=&porPagina=500&Orden=1&hpbb=SI`;
  const t = new TextDecoder().decode((await pedir('lista', u)).cuerpo);
  const m = t.match(/Se han encontrado\s+([\d.]+)/);
  const esperados = m ? Number(m[1].replace(/\./g, '')) : (t.includes('tablaInterna') ? -1 : 0);
  const filas: any[] = [];
  const re = /<tr id="([0-9A-F]{32})"[^>]*>\s*<td[^>]*>[^<]*<\/td>\s*<td[^>]*>\s*(\d{2}\/\d{2}\/\d{4})\s*<\/td>\s*<td[^>]*>.*?>([^<]+)<\/a><\/td>\s*<td[^>]*>([^<]*)<\/td>\s*<\/tr>/gs;
  let x;
  while ((x = re.exec(t)) !== null) {
    filas.push({
      fuente: 'cgr', id_fuente: x[1], numero: limpiar(x[3]), fecha: dmaISO(x[2]), anio: Number(x[2].slice(6)),
      descriptores: limpiar(x[4]), titulo: limpiar(x[3]), materia: 'Municipales', url_original: BASE_DETALLE + x[1],
    });
  }
  return { esperados, filas };
}

async function bajarTexto(unid: string) {
  const r = await pedir('texto', `${BASE_JSON}?OpenAgent&unid=${unid}`);
  // La fuente responde en ISO-8859-1: se decodifica según lo que declara, no como UTF-8.
  const cs = r.tipo?.match(/charset=([\w-]+)/i)?.[1] ?? 'windows-1252';
  const raw = new TextDecoder(cs, { fatal: true }).decode(r.cuerpo);
  let j: any;
  try { j = JSON.parse(raw); } catch { return null; }
  const t = typeof j?.textocompleto === 'string' ? j.textocompleto : '';
  return t;
}

// Vuelve a descargar textos guardados sin tildes. Solo reemplaza si el texto nuevo
// es igual al anterior salvo los caracteres que se habían perdido.
async function reparar(limite: number, soloId?: string) {
  let q = sb.from('reparacion_texto').select('id,intentos,documentos(id_fuente,texto)').eq('estado', 'pendiente').order('intentos').order('id').limit(limite);
  if (soloId) q = q.eq('id', soloId);
  const { data: pend, error } = await q;
  if (error) throw new Error('pendientes: ' + error.message);
  const cuenta = { leidos: pend?.length ?? 0, ok: 0, distinto: 0, fallos: 0 };
  if (!pend?.length) return cuenta;
  const { error: eT } = await sb.from('reparacion_texto').update({ tomado_en: new Date().toISOString() }).in('id', pend.map((f: any) => f.id));
  if (eT) throw new Error('tomar lote: ' + eT.message);
  for (const f of pend as any[]) {
    let estado = 'ok';
    try {
      const t = await bajarTexto(f.documentos.id_fuente);
      if (!t) throw new Error('sin texto');
      const viejo: string = f.documentos.texto;
      if (viejo !== t) {
        if (viejo !== t.replace(/[^\x00-\x7f]/g, '�')) estado = 'distinto';
        else {
          const ahora = new Date().toISOString();
          const { error: eD } = await sb.from('documentos').update({ texto: t, texto_sha256: await sha256(t), largo_fuente: t.length, descargado_en: ahora, actualizado_en: ahora }).eq('id', f.id);
          if (eD) throw eD;
        }
      }
      const { error: eM } = await sb.from('reparacion_texto').update({ estado, hecho_en: new Date().toISOString() }).eq('id', f.id);
      if (eM) throw eM;
      if (estado === 'ok') cuenta.ok++; else cuenta.distinto++;
    } catch (_) {
      cuenta.fallos++;
      const intentos = f.intentos + 1;
      await sb.from('reparacion_texto').update({ intentos, estado: intentos >= 3 ? 'fallo' : 'pendiente', tomado_en: null }).eq('id', f.id);
    }
    await dormir(PAUSA_MS);
  }
  return cuenta;
}

Deno.serve(async (req) => {
  const sec = req.headers.get('x-descarga-secreto') ?? '';
  const { data: ok } = await sb.rpc('validar_secreto_descarga', { s: sec });
  if (ok !== true) return new Response('no autorizado', { status: 401 });

  const p = await req.json().catch(() => ({}));
  const salida: any = {};
  // La reparación lleva su propio registro (reparacion_texto); no llena la bitácora de descargas.
  if (p.reparar) {
    try {
      salida.reparar = await reparar(Math.min(Number(p.limite ?? 40), 60), p.solo_id);
      return new Response(JSON.stringify(salida), { headers: { 'content-type': 'application/json' } });
    } catch (e) {
      return new Response(JSON.stringify({ error: String(e) }), { status: 500, headers: { 'content-type': 'application/json' } });
    }
  }
  const { data: reg } = await sb.from('descargas').insert({ fuente: 'cgr', detalle: JSON.stringify(p).slice(0, 300) }).select('id').single();
  const inicio = Date.now();
  // Deja escrito en qué iba: si la función se corta, la fila lo dice.
  const anotar = async (paso: string) => {
    console.log(`descarga ${reg?.id}: ${paso}`);
    await sb.from('descargas').update({ detalle: paso }).eq('id', reg?.id);
  };
  try {
    if (p.desde && p.hasta) {
      await anotar(`pidiendo la lista ${p.desde} a ${p.hasta}`);
      const { esperados, filas } = await bajarLista(p.desde, p.hasta);
      salida.esperados = esperados; salida.en_lista = filas.length;
      if (filas.length) {
        await anotar(`guardando ${filas.length} de la lista`);
        await conReintento('guardar lista', async () => {
          const { error } = await sb.from('documentos').upsert(filas, { onConflict: 'fuente,id_fuente', ignoreDuplicates: true });
          if (error) throw new Error('guardar lista: ' + error.message);
        });
      }
      if (esperados >= 0 && esperados !== filas.length) salida.aviso = `la fuente dice ${esperados} y se leyeron ${filas.length}`;
      if (esperados >= 500) salida.aviso = (salida.aviso ?? '') + ' rango con 500 o más: partir en rangos menores';
    }
    if (p.texto) {
      const lim = Math.min(Number(p.limite ?? 40), 80);
      let q = sb.from('documentos').select('id,id_fuente').eq('fuente', 'cgr').is('texto', null).order('fecha', { ascending: false }).limit(lim);
      if (p.desde_iso) q = q.gte('fecha', p.desde_iso);
      if (p.hasta_iso) q = q.lte('fecha', p.hasta_iso);
      await anotar('buscando textos pendientes');
      const pend = await conReintento('pendientes', async () => {
        const { data, error } = await q;
        if (error) throw new Error('pendientes: ' + error.message);
        return data ?? [];
      });
      await anotar(`bajando ${pend.length} textos`);
      let hechos = 0, sinTexto = 0, fallos = 0, sinTiempo = 0, primerFallo = '';
      for (const [i, d] of pend.entries()) {
        if (Date.now() - inicio > PRESUPUESTO_MS) { sinTiempo = pend.length - i; break; }
        try {
          const t = await bajarTexto(d.id_fuente);
          if (t === null) { fallos++; primerFallo ||= 'la fuente respondió algo ilegible'; continue; }
          const h = t ? await sha256(t) : 'sin_texto';
          const { error } = await sb.from('documentos').update({ texto: t, texto_sha256: h, largo_fuente: t.length, descargado_en: new Date().toISOString(), actualizado_en: new Date().toISOString() }).eq('id', d.id);
          if (error) throw error;
          if (t) hechos++; else sinTexto++;
        } catch (e) { fallos++; primerFallo ||= String((e as Error)?.message ?? e); }
        await dormir(PAUSA_MS);
      }
      salida.texto = { pendientes_leidos: pend.length, con_texto: hechos, sin_texto_en_fuente: sinTexto, fallos, sin_tiempo: sinTiempo, primer_fallo: primerFallo || undefined };
    }
    if (p.muestra) {
      const { data: m } = await sb.from('documentos').select('numero,largo_fuente,texto_sha256').eq('fuente', 'cgr').not('texto', 'is', null).limit(3);
      salida.muestra = m;
    }
    const motivos = [
      salida.aviso,
      salida.texto?.fallos ? `${salida.texto.fallos} textos no se pudieron bajar (${salida.texto.primer_fallo})` : '',
      salida.texto?.sin_tiempo ? `quedaron ${salida.texto.sin_tiempo} textos para la próxima pasada por falta de tiempo` : '',
    ].filter(Boolean).join('. ');
    const hayAviso = motivos !== '';
    await sb.from('descargas').update({ fin: new Date().toISOString(), esperados: salida.esperados ?? null, guardados: salida.en_lista ?? null, estado: hayAviso ? 'revisar' : 'al_dia', detalle: (motivos || JSON.stringify(salida)).slice(0, 500) }).eq('id', reg?.id);
    return new Response(JSON.stringify(salida), { headers: { 'content-type': 'application/json' } });
  } catch (e) {
    salida.error = String(e);
    console.error(`descarga ${reg?.id}: falló`, salida.error);
    await sb.from('descargas').update({ fin: new Date().toISOString(), estado: 'fallo', detalle: String(e).slice(0, 500) }).eq('id', reg?.id);
    return new Response(JSON.stringify(salida), { status: 500, headers: { 'content-type': 'application/json' } });
  }
});
