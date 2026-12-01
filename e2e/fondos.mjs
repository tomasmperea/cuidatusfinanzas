// Fase 24: Fondos = lo apartado. Recorrido contra `vite dev` con ?fixtures=1 (datos inventados, escrituras en memoria).
// Uso: node e2e/fondos.mjs <url-base-dev> <carpeta-salida>   (la salida va FUERA del repo)
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const [base = 'http://localhost:5173/cuidatusfinanzas/', out = '../capturas'] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const errores = [];
const fallas = [];
const ok = (cond, msg) => { if (!cond) fallas.push(msg); };
const txt = (p, sel) => p.textContent(sel).then((t) => (t ?? '').replace(/\s+/g, ' ').trim());

async function revisar(p, donde) {
  const r = await p.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const chicos = [...document.querySelectorAll('button, a, input')].filter((e) => e.offsetParent !== null).map((e) => {
      const b = e.getBoundingClientRect(); return { t: (e.getAttribute('aria-label') || e.textContent || '').trim().slice(0, 30), w: b.width, h: b.height };
    }).filter((x) => x.h < 40 || x.w < 40)   // mismo criterio que e2e/caja.mjs (lápiz y tacho de las filas: 40×48).map((x) => `"${x.t}" ${Math.round(x.w)}×${Math.round(x.h)}`);
    const anchos = [...document.querySelectorAll('.hero-card *, .sheet *, .sugerencia *')].filter((e) => !(e instanceof SVGElement) && e.getBoundingClientRect().right > vw + 0.5).map((e) => e.className || e.tagName);
    return { chicos, anchos };
  });
  r.anchos.forEach((x) => fallas.push(`${donde}: se pasa del ancho: ${x}`));
  return r.chicos;
}

for (const width of [390, 360]) for (const scheme of ['dark', 'light']) {
  const s = `${width}-${scheme === 'light' ? 'claro' : 'oscuro'}`;
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, colorScheme: scheme, locale: 'es-AR', timezoneId: 'America/Argentina/Buenos_Aires' });
  const p = await ctx.newPage();
  p.on('console', (m) => m.type() === 'error' && !/fixture|Fallo simulado|404/.test(m.text()) && errores.push(`[${s}] ${m.text()}`));
  p.on('pageerror', (e) => errores.push(`[${s}] ${e.message}`));
  await p.goto(`${base}?fixtures=1#caja`);
  await p.waitForSelector('[data-testid="liquidez-valor"]');
  await p.waitForTimeout(300);

  // 1) Liquidez: interna en gris y sin lápiz
  ok((await txt(p, '[data-testid="liquidez-caja"] .eyebrow')) === 'Liquidez', `${s}: eyebrow liquidez`);
  ok((await txt(p, '[data-testid="liquidez-valor"]')).includes('2.846.300'), `${s}: liquidez inicial`);
  const interna = p.locator('li.mv', { hasText: 'Santander → Balanz' });
  ok((await interna.locator('.amt.muted').count()) === 1, `${s}: interna en gris`);
  ok((await interna.locator('[aria-label^="Editar"]').count()) === 0, `${s}: interna sin editar`);
  ok(!(await interna.locator('.amt').textContent()).includes('−'), `${s}: interna sin signo`);
  await p.screenshot({ path: `${out}/fondos-1-liquidez-${s}.png` });
  const chicos = await revisar(p, `${s} caja`);

  // 2) Tocar Fondos: la tarjeta grande cambia (el bug)
  await p.click('[data-cuenta="102"]');
  await p.waitForTimeout(150);
  ok((await txt(p, '[data-testid="liquidez-caja"] .eyebrow')) === 'Fondos', `${s}: eyebrow fondos`);
  ok((await txt(p, '[data-testid="liquidez-valor"]')).includes('120.000'), `${s}: valor fondos`);
  ok((await txt(p, '[data-testid="liquidez-caja"] .chips')).includes('Vacaciones 16%'), `${s}: chip meta`);
  await p.click('[data-cuenta="2"]');
  ok((await txt(p, '[data-testid="liquidez-valor"]')).includes('85'), `${s}: valor dólares`);
  ok((await p.locator('[data-testid="apartar-fondos"]').count()) === 0, `${s}: dólares sin apartar`);
  await p.click('[data-cuenta="102"]');
  await p.screenshot({ path: `${out}/fondos-2-fondos-${s}.png` });
  chicos.push(...await revisar(p, `${s} fondos`));

  // 3) Apartar 200.000
  await p.click('[data-testid="apartar-fondos"]');
  await p.waitForSelector('[data-testid="hoja-fondos"]');
  await p.fill('[data-testid="monto-fondos"]', '200000');
  const ef = await txt(p, '[data-testid="efecto-fondos"]');
  ok(ef.includes('2.646.300') && ef.includes('320.000') && ef.includes('212') && ef.includes('17/12'), `${s}: efecto apartar: ${ef}`);
  ok((await p.locator('[data-testid="baja-piso"]').count()) === 0, `${s}: no baja del piso`);
  await p.screenshot({ path: `${out}/fondos-3-apartar-${s}.png` });
  chicos.push(...await revisar(p, `${s} apartar`));

  // 4) 350.000 baja del piso → "Apartar igual"
  await p.fill('[data-testid="monto-fondos"]', '350000');
  ok((await p.locator('[data-testid="baja-piso"]').count()) === 1, `${s}: aviso piso`);
  ok((await txt(p, '[data-testid="guardar-fondos"]')) === 'Apartar igual', `${s}: botón apartar igual`);
  await p.screenshot({ path: `${out}/fondos-4-piso-${s}.png` });
  await p.fill('[data-testid="monto-fondos"]', '200000');
  await p.click('[data-testid="guardar-fondos"]');
  await p.waitForSelector('[data-testid="toast"]');
  await p.waitForTimeout(250);
  ok((await txt(p, '[data-testid="liquidez-valor"]')).includes('320.000'), `${s}: fondos después de apartar`);
  ok((await txt(p, '[data-cuenta="100"]')).includes('2,65'), `${s}: liquidez después de apartar: ${await txt(p, '[data-cuenta="100"]')}`);
  ok((await txt(p, '[data-testid="toast"]')).includes('Apartado'), `${s}: toast`);
  // deshacer vuelve todo
  await p.click('[data-testid="toast"] button');
  await p.waitForTimeout(300);
  ok((await txt(p, '[data-testid="liquidez-valor"]')).includes('120.000'), `${s}: deshacer fondos`);

  // 5) Liberar: no más de lo que hay; muestra la meta
  await p.click('[data-testid="liberar-fondos"]');
  await p.fill('[data-testid="monto-fondos"]', '500000');
  await p.click('[data-testid="guardar-fondos"]');
  ok((await p.locator('.sheet [role="alert"]').count()) === 1, `${s}: error liberar de más`);
  await p.fill('[data-testid="monto-fondos"]', '50000');
  const el = await txt(p, '[data-testid="efecto-fondos"]');
  ok(el.includes('2.896.300') && el.includes('70.000') && el.includes('16% → 13%'), `${s}: efecto liberar: ${el}`);
  await p.screenshot({ path: `${out}/fondos-5-liberar-${s}.png` });
  chicos.push(...await revisar(p, `${s} liberar`));
  await p.keyboard.press('Escape');

  // 6) Inicio: sugerencia → abre Apartar con el monto
  await p.goto(`${base}?fixtures=1#inicio`);
  await p.waitForSelector('[data-testid="sugerencia"]', { timeout: 5000 }).catch(() => fallas.push(`${s}: sin sugerencia`));
  if (await p.locator('[data-testid="sugerencia"]').count()) {
    await p.locator('[data-testid="sugerencia"]').scrollIntoViewIfNeeded();
    await p.locator('[data-testid="sugerencia"]').screenshot({ path: `${out}/fondos-6-sugerencia-${s}.png` });
    chicos.push(...await revisar(p, `${s} inicio`));
    await p.click('[data-testid="sug-apartar"]');
    await p.waitForSelector('[data-testid="hoja-fondos"]', { timeout: 4000 }).catch(() => fallas.push(`${s}: la sugerencia no abrió Apartar`));
    if (await p.locator('[data-testid="hoja-fondos"]').count()) {
      ok((await p.inputValue('[data-testid="monto-fondos"]')).includes('180.000'), `${s}: monto sugerido`);
      ok((await txt(p, '[data-testid="liquidez-caja"] .eyebrow')) === 'Fondos', `${s}: abre en Fondos`);
      await p.keyboard.press('Escape');
    }
    // "Ahora no" la oculta
    await p.goto(`${base}?fixtures=1#inicio`);
    await p.waitForSelector('[data-testid="sug-ahora-no"]');
    await p.click('[data-testid="sug-ahora-no"]');
    ok((await p.locator('[data-testid="sugerencia"]').count()) === 0, `${s}: ahora no`);
  }
  [...new Set(chicos)].forEach((c) => fallas.push(`${s}: táctil chico ${c}`));
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify({ fallas, errores }, null, 2));
process.exit(fallas.length || errores.length ? 1 : 0);
