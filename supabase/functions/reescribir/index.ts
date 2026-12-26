// Convierte un relato en términos de búsqueda con Claude o Gemini. Solo cuentas institucionales.
// Las claves viven como secretos del proyecto; nunca llegan al navegador.
import Anthropic from 'npm:@anthropic-ai/sdk';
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

  const { relato } = await req.json().catch(() => ({}));
  const texto = String(relato ?? '').trim().slice(0, 500);
  if (texto.length < 8) return responder({ error: 'Cuenta el problema con un poco más de detalle.' }, 400);
  if (RUT.test(texto)) return responder({ error: 'Quita el RUT antes de pedir ayuda a la IA.' }, 400);

  // Primero Claude; si no está configurado o falla, se intenta con Gemini.
  const proveedores = [
    { nombre: 'claude', clave: Deno.env.get('ANTHROPIC_API_KEY'), pedir: conClaude },
    { nombre: 'gemini', clave: Deno.env.get('GEMINI_API_KEY'), pedir: conGemini },
  ].filter((p) => p.clave);
  if (!proveedores.length) return responder({ error: 'La ayuda con IA todavía no está configurada.' }, 503);

  for (const p of proveedores) {
    try {
      const consulta = (await p.pedir(p.clave!, texto)).replace(/["“”.,;:*]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
      if (consulta) return responder({ consulta });
      console.error(p.nombre, 'sin propuesta');
    } catch (e) {
      console.error(p.nombre, String(e).slice(0, 300));
    }
  }
  return responder({ error: 'La IA no respondió. Busca sin ella.' }, 502);
});

// El modelo se cambia con el secreto ANTHROPIC_MODEL, sin tocar el código.
async function conClaude(apiKey: string, texto: string): Promise<string> {
  const claude = new Anthropic({ apiKey, timeout: 15_000, maxRetries: 0 });
  const r = await claude.messages.create({
    model: Deno.env.get('ANTHROPIC_MODEL') ?? 'claude-haiku-5-5',
    max_tokens: 200,
    thinking: { type: 'disabled' },
    output_config: { effort: 'low' },
    system: INSTRUCCION,
    messages: [{ role: 'user', content: texto }],
  });
  if (r.stop_reason !== 'end_turn') throw new Error(`stop_reason ${r.stop_reason}`);
  return r.content.map((b) => (b.type === 'text' ? b.text : '')).join(' ');
}

async function conGemini(clave: string, texto: string): Promise<string> {
  const modelo = Deno.env.get('GEMINI_MODEL') ?? 'gemini-flash-latest';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': clave },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: INSTRUCCION }] },
      contents: [{ role: 'user', parts: [{ text: texto }] }],
    }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return String(j?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? '').join(' ') ?? '');
}
