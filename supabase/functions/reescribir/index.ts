// Convierte un relato en términos de búsqueda con Gemini. Solo cuentas institucionales.
// La clave vive como secreto del proyecto (GEMINI_API_KEY); nunca llega al navegador.
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'access-control-allow-origin': 'https://buscador-juridico-daem.vercel.app',
  'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const responder = (cuerpo: unknown, status = 200) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { ...CORS, 'content-type': 'application/json' } });

const RUT = /\b\d{1,2}\.?\d{3}\.?\d{3}\s?-\s?[\dkK]\b/;
const INSTRUCCION = `Eres asistente de búsqueda de dictámenes de la Contraloría General de la República de Chile para un departamento municipal de educación.
El usuario describe un problema. Devuelve solo entre 2 y 5 términos jurídicos chilenos para buscarlo, separados por espacios, sin explicación, sin comillas y sin puntuación.
La búsqueda exige que aparezcan todos, así que usa pocos y los más distintivos. No inventes números de dictamen ni respondas la consulta.`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { authorization: req.headers.get('authorization') ?? '' } },
    auth: { persistSession: false },
  });
  const { data: institucional } = await sb.rpc('es_cuenta_institucional');
  if (institucional !== true) return responder({ error: 'No autorizado' }, 401);

  const clave = Deno.env.get('GEMINI_API_KEY');
  if (!clave) return responder({ error: 'La ayuda con IA todavía no está configurada.' }, 503);

  const { relato } = await req.json().catch(() => ({}));
  const texto = String(relato ?? '').trim().slice(0, 500);
  if (texto.length < 8) return responder({ error: 'Cuenta el problema con un poco más de detalle.' }, 400);
  if (RUT.test(texto)) return responder({ error: 'Quita el RUT antes de pedir ayuda a la IA.' }, 400);

  const modelo = Deno.env.get('GEMINI_MODEL') ?? 'gemini-flash-latest';
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': clave },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: INSTRUCCION }] },
        contents: [{ role: 'user', parts: [{ text: texto }] }],
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) {
      console.error('gemini', r.status, (await r.text()).slice(0, 300));
      return responder({ error: r.status === 429 ? 'Se alcanzó el cupo gratuito por ahora. Busca sin la IA.' : 'La IA no respondió. Busca sin ella.' }, 502);
    }
    const j = await r.json();
    const consulta = String(j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join(' ') ?? '')
      .replace(/["“”.,;:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
    return consulta ? responder({ consulta }) : responder({ error: 'La IA no propuso nada. Busca sin ella.' }, 502);
  } catch (e) {
    console.error('gemini', String(e));
    return responder({ error: 'La IA tardó demasiado. Busca sin ella.' }, 504);
  }
});
