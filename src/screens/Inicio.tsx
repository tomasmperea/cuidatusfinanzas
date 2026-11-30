import { api, type Ajustes, type Compromiso, type Escenario, type Kpis } from '../api';
import { Curva90 } from '../chart';
import { fmtAbrev, fmtDDMM, fmtDia, fmtEntero, fmtExacto, fmtPct, fmtUSD, normalizarTexto, sumarDias, estaOculto, taparEnTexto } from '../format';
import { Icon, Load, Monto, useAsync } from '../ui';
import { SelectorEscenario } from './comunes';
import { BotonAsistente } from './Asistente';
import { TarjetaMetas } from './Metas';

export function Inicio({ esc, setEsc, irA }: { esc: Escenario; setEsc: (e: Escenario) => void; irA: (t: string) => void }) {
  const kpis = useAsync(() => api.kpis(esc), [esc]);
  const fc = useAsync(() => Promise.all([api.forecast(esc), api.forecast('conservador'), api.forecast('optimista')]), [esc]);
  const aj = useAsync(() => api.ajustes(), []);
  const comp = useAsync(() => api.compromisos(), []);

  return (
    <>
      <div class="pad"><SelectorEscenario esc={esc} setEsc={setEsc} /></div>
      <Load a={kpis} que="los indicadores" h={300}>{(k) => <><Aviso k={k} /><KpiGrid k={k} /></>}</Load>
      <Load a={fc} que="la curva de 90 días" h={240}>
        {([sel, con, opt]) => (
          <section class="card" aria-label="Próximos 90 días. Tocá un día para ver el saldo." style="padding:12px 12px 10px">
            <h2>Próximos 90 días</h2>
            {kpis.data && <Curva90 esc={esc} sel={sel} con={con} opt={opt} piso={kpis.data.piso.umbral} minimo={kpis.data.minimo_90d} />}
          </section>
        )}
      </Load>
      <TarjetaMetas irA={irA} />
      {/* Ajustes preventivos: del escenario central; solo si el RPC devuelve ítems (máx. 3). */}
      {esc !== 'central' ? (
        <div class="pad small" data-testid="ajustes-central">Los ajustes se calculan sobre el escenario central.</div>
      ) : aj.error ? <AjustesError reload={aj.reload} /> : aj.data && <AjustesCard d={aj.data} />}
      <Load a={comp} que="los próximos compromisos" h={200}>
        {(c) => <Proximos7 items={c} hoy={kpis.data?.hoy ?? c[0]?.fecha} irA={irA} />}
      </Load>
      <BotonAsistente />
    </>
  );
}

type Ajuste = NonNullable<Ajustes['ajustes']>[number];

/** Impacto que se muestra: el mismo que usó el motor para ordenar.
 *  Riesgo de perforar el piso → mejora del mínimo; tendencia a la baja → mejora del saldo a 30 días.
 *  Sin impacto (< $1) la fila no se muestra; sin filas, no hay tarjeta. */
type Impacto = { valor: number; que: string; nota?: string };
export function impactoAjuste(a: Ajuste, riesgo: boolean): Impacto | null {
  const v = riesgo ? a.impacto?.delta_minimo : a.impacto?.delta_saldo_30d;
  if (v == null || !(v >= 1)) return null;
  return riesgo ? { valor: v, que: 'Mejora el mínimo en' } : { valor: v, que: 'Mejora el saldo a 30 días en', nota: 'a 30 días' };
}

function AjustesCard({ d }: { d: Ajustes }) {
  const riesgo = !!d.disparo?.riesgo;
  const filas = (d.ajustes ?? []).map((a) => ({ a, imp: impactoAjuste(a, riesgo) })).filter((f) => f.imp).slice(0, 3);
  if (!filas.length) return null;
  return (
    <section class="card" aria-label="Ajustes preventivos" data-testid="ajustes" style="gap:4px">
      <h2>Ajustes preventivos</h2>
      <ul class="rows">
        {filas.map(({ a, imp }) => <FilaAjuste a={a} imp={imp!} />)}
      </ul>
    </section>
  );
}

function FilaAjuste({ a, imp }: { a: Ajuste; imp: Impacto }) {
  const titulo = taparEnTexto(normalizarTexto(a.titulo));
  // con el ojito activo no se lee el texto de la IA (trae montos)
  const label = `${titulo}.${estaOculto() ? '' : ' ' + normalizarTexto(a.texto)} ${imp.que} ${fmtExacto(imp.valor)}.`;
  return (
    <li class="fila1">
      <span class="sr">{label}</span>
      <span class="dos-lineas" aria-hidden="true">{titulo}</span>
      <span class="aj-imp" aria-hidden="true">
        <span class="num good" style="font-weight:650">{fmtAbrev(imp.valor, { signoMas: true })}</span>
        {imp.nota && <span class="small">{imp.nota}</span>}
      </span>
    </li>
  );
}

function AjustesError({ reload }: { reload: () => void }) {
  return (
    <section class="card" aria-label="Ajustes preventivos" role="status">
      <h2>Ajustes preventivos</h2>
      <div class="small">No pudimos cargar esta sección. <button class="linkbtn" onClick={reload}>Reintentar</button></div>
    </section>
  );
}

function Aviso({ k }: { k: Kpis }) {
  const p = k.piso;
  const min = <span class="nw">{fmtEntero(k.minimo_90d.saldo)}</span>;
  if (!p.primer_dia_bajo_piso) {
    return (
      <section class="aviso ok" aria-label="Aviso de valle">
        <span class="sr">{`Sin valles bajo el piso en 90 días. Mínimo ${fmtExacto(k.minimo_90d.saldo)} el ${fmtDia(k.minimo_90d.fecha)}.`}</span>
        <Icon n="ok" color="var(--good)" size={22} />
        <div class="num" aria-hidden="true"><div class="tit">No perforás el piso</div><div class="det">Mínimo {min} el {fmtDDMM(k.minimo_90d.fecha)}</div></div>
      </section>
    );
  }
  return (
    <section class="aviso" data-testid="aviso" aria-label="Aviso de valle">
      <span class="sr">{`El ${fmtDia(p.primer_dia_bajo_piso)} tu saldo perfora el piso de ${fmtEntero(p.umbral)}. ` +
        `Mínimo ${fmtExacto(k.minimo_90d.saldo)} el ${fmtDia(k.minimo_90d.fecha)}; ${p.dias_bajo_piso} días bajo el piso en 90 días.`}</span>
      <div style="padding-top:2px"><Icon n="warn" color="var(--warn)" size={22} /></div>
      <div class="num" aria-hidden="true" style="display:flex;flex-direction:column;gap:2px">
        <div class="tit">Perforás el piso el {fmtDia(p.primer_dia_bajo_piso)}</div>
        <div class="det">Mínimo <b class="warn">{min}</b> el {fmtDDMM(k.minimo_90d.fecha)}</div>
      </div>
    </section>
  );
}

function KpiGrid({ k }: { k: Kpis }) {
  const s30 = k.saldo_neto_30d;
  const t = s30.tendencia;
  const warn = (n: number) => (n < k.piso.umbral ? 'warn' : '');
  const conTend = t && t.direccion !== 'sin_datos' && t.delta != null;
  return (
    <section class="kpis" aria-label="Indicadores">
      <div class="kpi hero" data-testid="kpi-liquidez">
        <svg class="blob" width="150" height="150" viewBox="0 0 150 150" aria-hidden="true"><path d="M75 5c18 0 22 18 38 26s34 6 34 30-18 24-22 40-6 44-32 44-26-20-42-28S3 112 3 88s16-26 20-42S47 5 75 5z" fill="#FFFFFF" /></svg>
        <div class="eyebrow">Tenés hoy</div>
        <Monto n={k.liquidez_hoy} titulo="Liquidez hoy" cls={`disp val ${k.liquidez_hoy < 0 ? 'warn' : ''}`} />
        <div class="chips">
          <Monto n={k.burn_rate.diario} titulo="Gasto promedio por día" cls="num"
            extra={[['Por mes', fmtExacto(k.burn_rate.mensual)]]}><span>&nbsp;por día</span></Monto>
        </div>
      </div>
      <div class="kpi">
        <span class="ico" style="background:var(--p-menta);color:var(--p-menta-ink)" aria-hidden="true"><Icon n="cal" size={18} /></span>
        <div class="eyebrow">A 30 días</div>
        <Monto n={s30.saldo} titulo={`Saldo a 30 días (${fmtDia(s30.fecha)})`} cls={`disp val ${warn(s30.saldo)}`}
          extra={[
            ...(s30.variacion_pct != null ? [['Var. contra hoy', fmtPct(s30.variacion_pct, { signoMas: true })] as [string, string]] : []),
            ...(s30.variacion_monto != null ? [['Diferencia', fmtExacto(s30.variacion_monto, { signoMas: true })] as [string, string]] : []),
            ...(conTend ? [['Contra la proyección de ayer', fmtExacto(t!.delta!, { signoMas: true })] as [string, string]] : []),
          ]} />
        {(s30.variacion_pct != null || conTend) && (
          <div class="sub num"><span class="sr">{`Variación ${fmtPct(s30.variacion_pct, { signoMas: true })} contra hoy${conTend ? `; tendencia ${t!.delta! >= 0 ? 'al alza' : 'a la baja'} ${fmtExacto(t!.delta!, { signoMas: true })} contra ayer` : ''}`}</span>
            {conTend && <span aria-hidden="true" class={t!.delta! >= 0 ? 'good' : 'bad'}>{t!.delta! >= 0 ? '▲ ' : '▼ '}</span>}
            <span aria-hidden="true">{fmtPct(s30.variacion_pct, { signoMas: true })}</span>
          </div>
        )}
      </div>
      <div class="kpi">
        <span class="ico" style="background:var(--p-durazno);color:var(--p-durazno-ink)" aria-hidden="true"><Icon n="warn" size={18} /></span>
        <div class="eyebrow">Mínimo 90 días</div>
        <span style="display:flex;flex-wrap:wrap;align-items:center;column-gap:6px;min-width:0">
          <Monto n={k.minimo_90d.saldo} titulo={`Mínimo a 90 días (${fmtDia(k.minimo_90d.fecha)})`} cls={`disp val ${warn(k.minimo_90d.saldo)}`} />
          <span class="sub num">{fmtDDMM(k.minimo_90d.fecha)}</span>
        </span>
      </div>
    </section>
  );
}

export function nombreCompromiso(c: Compromiso): string {
  if (c.tipo === 'fijo') return c.concepto.startsWith('Alquiler') ? 'Alquiler' : c.concepto;
  return c.tarjeta || c.concepto;
}

export function esPagado(c: { estado?: string; estado_ciclo?: string }): boolean {
  return c.estado === 'pagado' || c.estado_ciclo === 'pagado';
}

const ORIGEN: Record<string, string> = {
  resumen_confirmado: 'resumen confirmado', estimado: 'estimado', fijo_estimado: 'fijo', recurrente_estimado: 'recurrente estimado', expenless: 'real',
};
export function origenTexto(o?: string): string {
  return o ? ORIGEN[o] || o : '';
}

/** El monto es una estimación (no viene de un resumen, de un pago real ni de un fijo sin ajuste). */
export function montoEstimado(c: { origen?: string; base?: string }): boolean {
  if (!c.origen || c.origen === 'resumen_confirmado' || c.origen === 'expenless') return false;
  if (c.origen === 'fijo_estimado') return c.base ? c.base.includes('icl') : true;   // sin base (calendario): proyectado
  return true;
}
/** Texto corto del monto para el detalle. */
function montoTexto(c: Compromiso): string {
  if (esPagado(c)) return 'pagado';
  if (c.origen === 'resumen_confirmado') return 'del resumen';
  if (c.origen === 'expenless') return 'real';
  if (c.origen === 'fijo_estimado') return c.base?.includes('icl') ? 'estimado (ajuste ICL)' : 'fijo';
  if (c.tipo === 'tc') return 'estimado (falta el resumen)';
  return 'estimado';
}
/** La fecha de pago es estimada: el banco todavía no informó el cierre de ese ciclo. */
const fechaEstimada = (c: Compromiso) => c.tipo === 'tc' && c.estado_ciclo === 'estimado';

/** Texto completo para lectores de pantalla. */
export function ariaCompromiso(c: Compromiso): string {
  const tj = c.detalle?.tarjetas as Array<{ tarjeta: string; monto_ars: number }> | undefined;
  return [
    `${nombreCompromiso(c)}, ${fmtDia(c.fecha)}: ${fmtExacto(c.monto_ars)}`,
    c.monto_usd > 0 ? `más ${fmtUSD(c.monto_usd)} de la reserva` : '',
    `monto ${montoTexto(c)}`, fechaEstimada(c) ? 'fecha estimada' : '',
    tj?.length ? tj.map((t) => `${t.tarjeta} ${fmtExacto(t.monto_ars)}`).join(', ') : '',
  ].filter(Boolean).join('. ');
}

export function detalleCompromiso(c: Compromiso): Array<[string, string]> {
  const x: Array<[string, string]> = [['Fecha de pago', fmtDia(c.fecha) + (fechaEstimada(c) ? ' (estimada)' : '')], ['Monto', montoTexto(c)]];
  if (c.vto_banco && c.vto_banco !== c.fecha) x.push(['Vencimiento del banco', fmtDia(c.vto_banco)]);
  const tj = c.detalle?.tarjetas as Array<{ tarjeta: string; monto_ars: number }> | undefined;
  tj?.forEach((t) => x.push([t.tarjeta, fmtExacto(t.monto_ars)]));
  if (c.detalle?.cuotas_informadas != null) x.push(['Cuotas', fmtExacto(c.detalle.cuotas_informadas)]);
  if (c.detalle?.consumos_informados != null) x.push(['Consumos', fmtExacto(c.detalle.consumos_informados)]);
  if (c.monto_usd > 0) x.push(['De la reserva', fmtUSD(c.monto_usd)]);
  return x;
}

function Proximos7({ items, hoy, irA }: { items: Compromiso[]; hoy?: string; irA: (t: string) => void }) {
  const hasta = hoy ? sumarDias(hoy, 7) : '';
  // Solo lo que todavía tiene monto a pagar (lo pagado o en $0 no se muestra)
  const prox = items.filter((c) => (!hoy || (c.fecha >= hoy && c.fecha <= hasta)) && (c.monto_ars > 0 || c.monto_usd > 0));
  return (
    <section class="card" aria-label="Próximos 7 días" style="gap:4px">
      <div class="cardhead"><h2>Próximos 7 días</h2><button class="linkbtn" onClick={() => irA('compromisos')}>Ver todos</button></div>
      {prox.length === 0 ? <div class="small">Nada por pagar en los próximos 7 días.</div> : (
        <ul class="rows">{prox.map((c) => <FilaCompromiso c={c} />)}</ul>
      )}
    </section>
  );
}

/** Fila mínima: fecha · nombre · monto (✓ si está pagado). */
export function FilaCompromiso({ c, sinNombre }: { c: Compromiso; sinNombre?: boolean }) {
  const nombre = nombreCompromiso(c);
  return (
    <li class="fila1">
      <span class="sr">{ariaCompromiso(c)}</span>
      <span class="num muted" style="flex:none;width:80px" aria-hidden="true">{fmtDia(c.fecha)}</span>
      {!sinNombre && <span class="ell" aria-hidden="true">{nombre}</span>}
      {sinNombre && <span style="flex:1" />}
      {esPagado(c) && <span class="good small" aria-hidden="true" style="display:flex;align-items:center;gap:4px"><Icon n="check" size={16} />{(c as any).etiqueta_estado ?? 'Pagado'}</span>}
      {!esPagado(c) && <span style="display:flex;flex-direction:column;align-items:flex-end">
        <Monto n={c.monto_ars} titulo={`${nombre} · ${fmtDia(c.fecha)}`} cls="monto" aprox={montoEstimado(c)}
          usd={c.monto_usd > 0 ? `+ ${fmtUSD(c.monto_usd)} de la reserva` : undefined} extra={detalleCompromiso(c)} />
        {c.monto_usd > 0 && <span class="small num" style="margin-top:-12px" aria-hidden="true">+ {fmtUSD(c.monto_usd)}</span>}
      </span>}
    </li>
  );
}
