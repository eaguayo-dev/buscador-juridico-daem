// Lee la respuesta XML del servicio 61 de Ley Chile:
// <Normas total="N"><Norma><IdNorma/><TiposNumeros><TipoNumero><Descripcion/><Numero/>...
import { XMLParser } from 'npm:fast-xml-parser@4';

const lector = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  isArray: (nombre) => nombre === 'Norma' || nombre === 'TipoNumero',
});

const MESES: Record<string, string> = {
  JAN: '01', ENE: '01', FEB: '02', MAR: '03', APR: '04', ABR: '04', MAY: '05', JUN: '06',
  JUL: '07', AUG: '08', AGO: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12', DIC: '12',
};

// Deja toda fecha como AAAA-MM-DD; si no la reconoce, la omite.
function fecha(v: unknown): string {
  const t = String(v ?? '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const m = t.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})$/);
  const mes = m && MESES[m[2].toUpperCase()];
  return m && mes ? `${m[3]}-${mes}-${m[1].padStart(2, '0')}` : '';
}

const limpio = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();

export function leerNormas(bytes: Uint8Array) {
  const cabecera = new TextDecoder('latin1').decode(bytes.slice(0, 120));
  const codificacion = cabecera.match(/encoding=["']([^"']+)["']/i)?.[1] ?? 'utf-8';
  const xml = new TextDecoder(codificacion).decode(bytes);
  if (!xml.trim()) return { total: 0, resultados: [] };

  const raiz = lector.parse(xml)?.Normas;
  if (raiz === undefined) throw new Error('respuesta inesperada');

  // deno-lint-ignore no-explicit-any
  const resultados = (raiz?.Norma ?? []).map((n: any) => {
    const tn = n.TiposNumeros?.TipoNumero?.[0] ?? {};
    const id = limpio(n.IdNorma ?? n['@idNorma']).replace(/\D/g, '');
    return {
      id,
      tipo: limpio(tn.Descripcion ?? tn.Tipo),
      numero: limpio(tn.Numero),
      titulo: limpio(n.TituloNorma),
      publicada: fecha(n.FechaPublicacion),
      url: `https://www.bcn.cl/leychile/navegar?idNorma=${id}`,
    };
  }).filter((r: { id: string }) => r.id);

  return { total: Number(raiz?.['@total']) || resultados.length, resultados };
}
