# Actualizar los dictámenes de la Dirección del Trabajo

Cada madrugada la función revisa el mes actual y el anterior y guarda lo nuevo (`src/actualizar.js`).
Para cargar o rehacer años completos, desde esta carpeta:

1. `python3 bajar.py` (con años, por ejemplo `python3 bajar.py 2027`, baja solo esos).
   La primera vez de todos los años tarda unas 3 horas. Deja las páginas en `paginas/`.
2. `python3 cargar.py` arma `dt.sql`. Revisa que "sin leer" sea 0.
   Ojo: `dt.sql` reemplaza la base completa, así que `paginas/` debe tener todos los años.
3. `npx wrangler login` y luego `npx wrangler whoami`: la cuenta debe ser la del DAEM
   (la `account_id` de `wrangler.toml`).
4. `npx wrangler d1 execute dictamenes-dt --remote --file=dt.sql`
5. `npx wrangler logout`
