// Arma la consulta FTS5: palabras con prefijo, sinónimos de uso común y plural simple.
const VACIAS = new Set('a al ante con contra de del desde el en es entre la las le lo los me mi no o para pero por que se sin sobre su sus un una uno y ya como cuando donde si fue han he hay ser son le les nos mas muy'.split(' '));
const SINONIMOS = [['vacaciones', 'feriado'], ['profesor', 'docente'], ['despido', 'desvinculacion', 'termino'], ['sueldo', 'remuneracion'], ['licencia', 'reposo'], ['paradocente', 'asistente']];
const limpiar = (t) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const raiz = (p) => (p.length > 5 && /(es)$/.test(p) ? p.slice(0, -2) : p.length > 4 && p.endsWith('s') ? p.slice(0, -1) : p);

export function consultaFTS(texto) {
  const palabras = (limpiar(String(texto)).match(/[a-z0-9ñ]+/g) ?? []).filter((p) => p.length > 1 && !VACIAS.has(p)).slice(0, 10);
  return palabras.map((p) => {
    const grupo = SINONIMOS.find((g) => g.some((s) => raiz(s) === raiz(p))) ?? [p];
    const opciones = [...new Set(grupo.map((s) => `"${raiz(s)}"*`))];
    return opciones.length > 1 ? `(${opciones.join(' OR ')})` : opciones[0];
  }).join(' AND ');
}
