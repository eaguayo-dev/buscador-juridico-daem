// Consulta en vivo a Ley Chile (BCN) cuando una persona la pide. Solo cuentas institucionales.
// No guarda ni indexa nada: las condiciones de uso de la API lo prohíben.
// La clave vive como secreto BCN_API_KEY; nunca llega al navegador ni a los registros.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { leerNormas } from './normas.ts';

const CORS = {
  'access-control-allow-origin': 'https://buscador-juridico-daem.vercel.app',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'content-type': 'application/json' } });

const RUT = /\b\d{1,2}\.?\d{3}\.?\d{3}\s?-\s?[\dkK]\b/;
const CUANTAS = 10;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { authorization: req.headers.get('authorization') ?? '' } },
    auth: { persistSession: false },
  });
  const { data: institucional } = await sb.rpc('es_cuenta_institucional');
  if (institucional !== true) return responder({ error: 'No autorizado' }, 401);

  const { q } = await req.json().catch(() => ({}));
  const texto = String(q ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (texto.length < 3) return responder({ error: 'Escribe qué norma buscas.' }, 400);
  if (RUT.test(texto)) return responder({ error: 'Quita el RUT antes de consultar Ley Chile.' }, 400);

  const clave = Deno.env.get('BCN_API_KEY');
  if (!clave) return responder({ error: 'La consulta a Ley Chile todavía no está configurada.' }, 503);

  const direccion = new URL('https://www.bcn.cl/leychile/api/v1/servicio/61/');
  direccion.search = new URLSearchParams({ cadena: texto, cantidad: String(CUANTAS), secret: clave.trim() }).toString();
  try {
    const r = await fetch(direccion, { signal: AbortSignal.timeout(25_000) });
    if (r.status === 429) return responder({ error: 'Se agotaron las consultas a Ley Chile por hoy.' }, 429);
    if (!r.ok) {
      console.error('leychile estado', r.status);
      return responder({ error: 'Ley Chile no respondió. Inténtalo más tarde.' }, 502);
    }
    return responder(leerNormas(new Uint8Array(await r.arrayBuffer())));
  } catch (e) {
    // Solo el tipo de error: el mensaje puede incluir la dirección con la clave.
    console.error('leychile', e instanceof Error ? e.name : 'error');
    return responder({ error: 'Ley Chile no respondió. Inténtalo más tarde.' }, 502);
  }
});
