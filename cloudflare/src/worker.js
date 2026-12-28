// Búsqueda de dictámenes de la Dirección del Trabajo. Solo responde a cuentas institucionales:
// la sesión se comprueba en Supabase con la misma función que usa el resto del buscador.
import { consultaFTS } from './consulta.js';
import { actualizar } from './actualizar.js';

const ORIGEN = 'https://buscador-juridico-daem.vercel.app';
const SUPABASE = 'https://wkbcnkrgvrsgrbjlqscl.supabase.co';
const PUBLICA = 'sb_publishable_BEMS0js4fwmKgIVbBxRfnw_qMRMETlS'; // clave pública, la misma del sitio
const CORS = { 'access-control-allow-origin': ORIGEN, 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'POST, OPTIONS' };
const responder = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'content-type': 'application/json', 'cache-control': 'no-store' } });

async function esInstitucional(autorizacion) {
  if (!autorizacion?.startsWith('Bearer ')) return false;
  const r = await fetch(`${SUPABASE}/rest/v1/rpc/es_cuenta_institucional`, {
    method: 'POST',
    headers: { apikey: PUBLICA, authorization: autorizacion, 'content-type': 'application/json' },
    body: '{}',
  });
  return r.ok && (await r.json()) === true;
}

export default {
  // Revisión nocturna de dictámenes nuevos (los horarios están en wrangler.toml).
  async scheduled(_evento, env) {
    console.log(JSON.stringify(await actualizar(env)));
  },
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (req.method !== 'POST') return responder({ error: 'Método no permitido' }, 405);
    if (!(await esInstitucional(req.headers.get('authorization')))) return responder({ error: 'No autorizado' }, 401);
    const { q } = await req.json().catch(() => ({}));
    const consulta = consultaFTS(String(q ?? '').slice(0, 300));
    if (!consulta) return responder({ total: 0, resultados: [] });
    const [filas, total] = await env.DB.batch([
      env.DB.prepare(`select d.numero, d.fecha, d.materia, substr(d.resumen, 1, 400) resumen, d.url, d.pdf
        from busqueda join documentos d on d.id = busqueda.rowid where busqueda match ?1
        order by bm25(busqueda, 3, 1) limit 20`).bind(consulta),
      env.DB.prepare('select count(*) n from busqueda where busqueda match ?1').bind(consulta),
    ]);
    return responder({ total: total.results[0].n, resultados: filas.results });
  },
};
