// Fase 19: análisis con investigación. Pregunta → confirmación → investigando → resultado → comparación → detalle. Datos sintéticos.
// Uso: node e2e/analisis.mjs <url-base-dev> [carpeta-capturas]
import { chromium } from 'playwright';
const [base = 'http://localhost:5173/cuidatusfinanzas/', out] = process.argv.slice(2);
const b = await chromium.launch();
const fallas = [], errores = [];
const ok = (c, m) => { if (!c) fallas.push(m); };
const texto = async (p, sel) => ((await p.textContent(sel)) ?? '').replace(/\u00a0/g, ' ');
const sinDesborde = (p, sel, m) => p.evaluate((s) => [...document.querySelectorAll(s)].every((e) => e.scrollWidth <= e.clientWidth + 1), sel).then((v) => ok(v, m));
const abrir = async (p, q = '') => {
  await p.goto(`${base}?fixtures=1${q}#inicio`);
  await p.click('[data-testid="fab-asistente"]');
  await p.waitForSelector('[data-testid="hoja-asistente"]');
};
const preguntar = async (p, t) => { await p.fill('[data-testid="asis-input"]', t); await p.click('[data-testid="asis-enviar"]'); };

for (const [scheme, width] of [['dark', 390], ['light', 390], ['dark', 360]]) {
  const ctx = await b.newContext({ viewport: { width, height: 800 }, colorScheme: scheme });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errores.push(e.message));
  await abrir(p, '&an=verif');
  await preguntar(p, 'Me entra $1,00 M del aguinaldo. ¿Dónde lo pongo 6 meses?');
  await p.waitForSelector('[data-testid="an-propuesta"]', { timeout: 5000 }).catch(() => fallas.push('no llegó la confirmación'));
  const prop = await texto(p, '[data-testid="an-propuesta"]');
  ok(prop.includes('$1,00 M') && prop.includes('6 meses') && prop.includes('Moderado') && prop.includes('Tarda 1 a 3 min'), `confirmación incompleta: ${prop}`);
  ok(!prop.includes('solo esta'), 'marca perfil puntual sin pedirlo');
  if (out && width === 390) await p.screenshot({ path: `${out}/an-1-confirmacion-${scheme}.png` });
  // Cambiar: editor de monto/plazo/perfil
  await p.click('[data-testid="an-cambiar"]');
  ok(await p.isVisible('[data-testid="an-editar"]'), 'Cambiar no abre el editor');
  await p.click('[data-testid="an-editar"] >> text=3 meses');
  ok((await texto(p, '[data-testid="an-propuesta"]')).includes('3 meses · hasta'), 'no cambió el plazo');
  await p.click('[data-testid="an-editar"] >> text=6 meses');
  await p.click('[data-testid="an-cambiar"]');
  await p.click('[data-testid="an-investigar"]');
  await p.waitForSelector('[data-testid="an-investigando"]', { timeout: 4000 }).catch(() => fallas.push('no muestra Investigando'));
  const inv = await texto(p, '[data-testid="an-investigando"]');
  ok(inv.includes('Paso') && inv.includes('Podés cerrar') && inv.includes('Research y noticias'), 'pantalla Investigando incompleta');
  ok(!(await p.isVisible('[data-testid="an-investigar"]')), 'Investigar sigue visible después de lanzar');
  if (out && width === 390 && scheme === 'dark') await p.screenshot({ path: `${out}/an-2-investigando.png` });
  // Cerrar y volver: sigue y termina
  await p.keyboard.press('Escape');
  await p.click('[data-testid="fab-asistente"]');
  await p.waitForSelector('[data-testid="an-resultado"]', { timeout: 12000 }).catch(() => fallas.push('no llegó el resultado'));
  const res = await texto(p, '[data-testid="an-resultado"]');
  ok(res.includes('Dónde poner $1,00 M por 6 meses') && res.includes('Rinde más · Plazo fijo 30 días') && res.includes('+$157,37 k'), `resultado incompleto: ${res.slice(0, 200)}`);
  ok(res.includes('+3,38 pts sobre la inflación'), 'faltan los puntos sobre la inflación');
  ok(res.includes('Caución a 7 días') && res.includes('Money market (Balanz)') && res.includes('Bono CER corto'), 'faltan las 3 siguientes');
  ok(!res.includes('CEDEARs'), 'muestra en el ranking una opción fuera de perfil');
  ok(res.includes('Ninguna opción te suma días bajo el piso'), 'falta el estado del piso');
  ok(await p.isVisible('[data-testid="an-chips"] >> text=¿Y si arriesgo más?'), 'falta ¿Y si arriesgo más?');
  await sinDesborde(p, '.asis-lista, .an-card', `desborde en el resultado (${width} ${scheme})`);
  if (out && width === 390) await p.screenshot({ path: `${out}/an-4-resultado-${scheme}.png` });
  await p.click('[data-testid="an-guardar"]');
  await p.waitForSelector('[data-testid="an-guardar"][aria-pressed="true"]', { timeout: 3000 }).catch(() => fallas.push('no guardó el escenario'));
  // Comparación completa y cambio de escenario (toque y teclado)
  await p.click('[data-testid="an-ver-comparacion"]');
  await p.waitForSelector('[data-testid="an-comparacion"]');
  const comp1 = await texto(p, '[data-testid="an-comparacion"]');
  ok(comp1.includes('ordenado por escenario central') && comp1.includes('Fuera de tu perfil') && comp1.includes('CEDEARs') && comp1.includes('Supuestos') && comp1.includes('Fuentes'), 'comparación incompleta');
  ok(comp1.includes('Tu liquidez más baja: $380,00 k (febrero)') && comp1.includes('Queda fija hasta el 26/12'), 'falta la liquidez más baja o el vencimiento del plazo fijo');
  await p.click('[data-testid="an-esc-conservador"]');
  ok((await texto(p, '[data-testid="an-comparacion"]')).includes('+$135,27 k'), 'no cambia al escenario conservador');
  await p.focus('[data-testid="an-esc-optimista"]'); await p.keyboard.press('Enter');
  ok((await texto(p, '[data-testid="an-comparacion"]')).includes('+$168,56 k'), 'teclado no cambia el escenario');
  await sinDesborde(p, '.an-cuerpo', `desborde en la comparación (${width} ${scheme})`);
  if (out && width === 390) await p.screenshot({ path: `${out}/an-5-comparacion-${scheme}.png` });
  // Detalle
  await p.click('[data-testid="an-alt"] >> nth=0');
  await p.waitForSelector('[data-testid="an-detalle"]');
  const det = await texto(p, '[data-testid="an-detalle"]');
  ok(det.includes('Escenarios') && det.includes('Tu liquidez') && det.includes('Riesgos') && det.includes('La plata queda fija 30 días'), 'detalle incompleto');
  ok(await p.isVisible('[data-testid="an-detalle"] .asis-graf'), 'falta el gráfico de liquidez');
  if (out && width === 390 && scheme === 'dark') await p.screenshot({ path: `${out}/an-6-detalle.png` });
  await p.keyboard.press('Escape');
  ok(await p.isVisible('[data-testid="an-comparacion"]'), 'Escape en el detalle no vuelve a la comparación');
  await p.keyboard.press('Escape');
  ok(await p.isVisible('[data-testid="an-resultado"]'), 'Escape en la comparación cierra todo');
  // Objetivos táctiles
  const chicos = await p.evaluate(() => [...document.querySelectorAll('.an-card button, .asis-chips button')].filter((x) => x.getBoundingClientRect().height < 44 && x.offsetParent).map((x) => x.textContent));
  ok(!chicos.length, `botones de menos de 44 px: ${chicos.join(', ')}`);
  await ctx.close();
}

// Fase 22: plazo en días ("10 días" no se redondea a 1 mes) → confirmación, investigación y resultado en días
for (const width of [390, 360]) {
  const p = await (await b.newContext({ viewport: { width, height: 800 } })).newPage();
  p.on('pageerror', (e) => errores.push(e.message));
  await abrir(p, '&an=verif');
  await preguntar(p, 'Tengo $1,00 M. ¿Dónde lo pongo 10 días?');
  await p.waitForSelector('[data-testid="an-propuesta"]', { timeout: 5000 }).catch(() => fallas.push('días: no llegó la confirmación'));
  const pl = await texto(p, '[data-testid="an-plazo"]');
  ok(pl.startsWith('10 días · hasta') && !pl.includes('mes'), `días: plazo mal en la confirmación: ${pl}`);
  await p.click('[data-testid="an-cambiar"]');
  await p.click('[data-testid="an-editar"] >> text=3 meses');
  ok((await texto(p, '[data-testid="an-plazo"]')).startsWith('3 meses'), 'días: no cambió a meses');
  await p.click('[data-testid="an-editar"] >> text=10 días');
  ok((await texto(p, '[data-testid="an-plazo"]')).startsWith('10 días'), 'días: no volvió a 10 días');
  await sinDesborde(p, '[data-testid="an-propuesta"] dd', `días: desborde a ${width}`);
  if (out && width === 390) await p.screenshot({ path: `${out}/an-dias-confirmacion.png` });
  await p.click('[data-testid="an-cambiar"]');
  await p.click('[data-testid="an-investigar"]');
  await p.waitForSelector('[data-testid="an-resultado"]', { timeout: 12000 }).catch(() => fallas.push('días: no llegó el resultado'));
  const r = await texto(p, '[data-testid="an-resultado"]');
  ok(r.includes('por 10 días') && r.includes('· 10 días'), `días: el resultado no dice 10 días: ${r.slice(0, 160)}`);
  if (out && width === 390) await p.screenshot({ path: `${out}/an-dias-resultado.png` });
}

// 1b: perfil puntual pedido explícito + falta el plazo
{
  const p = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  p.on('pageerror', (e) => errores.push(e.message));
  await abrir(p);
  await preguntar(p, 'Quiero arriesgar. ¿Qué hago con $1,00 M?');
  await p.waitForSelector('.burb.preg', { timeout: 5000 }).catch(() => fallas.push('no preguntó el plazo'));
  await p.click('.burb.preg >> text=6 meses');
  await p.waitForSelector('[data-testid="an-propuesta"]', { timeout: 5000 });
  ok((await texto(p, '[data-testid="an-perfil"]')).includes('Arriesgado · solo esta'), 'no marca el perfil puntual');
  if (out) await p.screenshot({ path: `${out}/an-1b-falta-dato.png` });
  await p.click('[data-testid="an-investigar"]');
  await p.waitForSelector('[data-testid="an-resultado"]', { timeout: 12000 });
  const r = await texto(p, '[data-testid="an-resultado"]');
  ok(r.includes('(solo esta consulta)'), 'el resultado no dice que el perfil es solo para esta consulta');
  ok(r.includes('No respondió data912'), 'falta el aviso de data912 caído');
  await p.click('[data-testid="an-ver-comparacion"]');
  ok((await texto(p, '[data-testid="an-comparacion"]')).includes('No verificado'), 'falta la marca No verificado');
  await p.keyboard.press('Escape');
  ok(!(await p.isVisible('[data-testid="an-chips"] >> text=¿Y si arriesgo más?')), 'ofrece arriesgar más con perfil arriesgado');
  if (out) await p.screenshot({ path: `${out}/an-7b-no-verificado.png` });
}
// 7a: perfora el piso
{
  const p = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  p.on('pageerror', (e) => errores.push(e.message));
  await abrir(p, '&an=verif');
  await preguntar(p, '¿Y si pongo $2,00 M? Invertir 6 meses');
  await p.waitForSelector('[data-testid="an-propuesta"]', { timeout: 5000 });
  await p.click('[data-testid="an-investigar"]');
  await p.waitForSelector('[data-testid="an-perfora"]', { timeout: 12000 }).catch(() => fallas.push('no avisa que perfora el piso'));
  const r = await texto(p, '[data-testid="an-resultado"]');
  ok(r.includes('Con Plazo fijo 30 días perforás el piso') && r.includes('Lo saqué del ranking') && r.includes('Rinde más · Caución a 7 días'), `perfora incompleto: ${r.slice(0, 220)}`);
  ok(r.includes('descartado por el piso'), 'falta la línea de descartado');
  if (out) await p.screenshot({ path: `${out}/an-7a-perfora.png` });
}
// 7c: error + saldos ocultos
{
  const ctx = await b.newContext({ viewport: { width: 390, height: 800 } });
  await ctx.addInitScript(() => localStorage.setItem('ctf_ocultar_saldos', '1'));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errores.push(e.message));
  await abrir(p, '&an=error');
  await preguntar(p, 'Me entra $1,00 M del aguinaldo. ¿Dónde lo pongo 6 meses?');
  await p.waitForSelector('[data-testid="an-propuesta"]', { timeout: 5000 });
  ok(!(await texto(p, '[data-testid="an-propuesta"]')).includes('1,00'), 'con el ojito se ve el monto');
  await p.click('[data-testid="an-investigar"]');
  await p.waitForSelector('[data-testid="an-error"]', { timeout: 12000 }).catch(() => fallas.push('no muestra el error'));
  ok((await texto(p, '[data-testid="an-error"]')).includes('Tu liquidez no se tocó'), 'texto de error');
  ok(await p.isVisible('[data-testid="an-reintentar"]'), 'falta Reintentar');
  if (out) await p.screenshot({ path: `${out}/an-7c-error.png` });
}
// Push: #analisis abre la hoja en la conversación del último análisis
{
  const p = await (await b.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  p.on('pageerror', (e) => errores.push(e.message));
  await abrir(p, '&an=verif');
  await preguntar(p, 'Me entra $1,00 M del aguinaldo. ¿Dónde lo pongo 6 meses?');
  await p.waitForSelector('[data-testid="an-investigar"]');
  await p.click('[data-testid="an-investigar"]');
  await p.waitForSelector('[data-testid="an-investigando"]');
  await p.keyboard.press('Escape');
  await p.evaluate(() => { location.hash = 'analisis'; });
  await p.waitForSelector('[data-testid="hoja-asistente"]', { timeout: 4000 }).catch(() => fallas.push('#analisis no abre la hoja'));
  ok(!(await p.evaluate(() => location.hash)).includes('analisis'), 'queda #analisis en la URL');
}
await b.close();
if (errores.length) fallas.push(...errores.map((e) => 'pageerror: ' + e));
console.log(fallas.length ? `FALLAS (${fallas.length}):\n- ${fallas.join('\n- ')}` : 'analisis: OK');
process.exit(fallas.length ? 1 : 0);
