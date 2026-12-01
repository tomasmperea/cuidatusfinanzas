// Fase 19 — Asistente con investigación (borrador aprobado el 26/11): confirmación, investigando, resultado,
// comparación completa y detalle de una opción. Todos los números vienen del servidor; acá solo se muestran.
// Solo lectura: decide y opera Tomás.
import { useEffect, useRef, useState } from 'preact/hooks';
import { api, type AltAnalisis, type Escenario, type EstadoAnalisis, type Perfil, type PropuestaAnalisis, type ResultadoAnalisis } from '../api';
import { fmtAbrev, fmtDDMM, fmtFechaHora, nombreMes } from '../format';
import { Icon } from '../ui';

const PERFIL_BASE: Perfil = 'moderado';   // = parametros.ia_perfil_riesgo; el servidor manda el real al lanzar
const PERFIL: Record<Perfil, string> = { conservador: 'Conservador', moderado: 'Moderado', arriesgado: 'Arriesgado' };
const RIESGO: Record<string, string> = { bajo: 'Bajo', medio: 'Medio', alto: 'Alto' };
const ESC: Record<Escenario, string> = { conservador: 'Conservador', central: 'Central', optimista: 'Optimista' };
const ESCS: Escenario[] = ['conservador', 'central', 'optimista'];
const PASOS = ['Tu liquidez, valles y metas', 'Tasas, bonos y dólar', 'Research y noticias', 'Escenarios', 'Impacto en tu liquidez'];
const nf2 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const plazoTxt = (n: number, dias?: number | null) => (dias ? `${dias} ${dias === 1 ? 'día' : 'días'}`
  : n === 1 ? '1 mes' : n === 12 ? '1 año' : n % 12 === 0 ? `${n / 12} años` : `${n} meses`);
/** Plazo de un análisis: en días si Tomás lo pidió así (Fase 22), si no en meses */
const plazoR = (r: { plazo_meses: number; plazo_dias?: number | null }) => plazoTxt(r.plazo_meses, r.plazo_dias);
const ptsTxt = (x: number) => `${x >= 0 ? '+' : '−'}${nf2.format(Math.abs(x))} pts`;
const mesTxt = (ym: string | null | undefined) => (ym ? nombreMes(ym + '-01') : '');
function hastaDe(desde: string, meses: number, dias?: number | null) {
  if (dias) return new Date(Date.parse(desde + 'T00:00:00Z') + dias * 86400000).toISOString().slice(0, 10);
  const [y, m, d] = desde.split('-').map(Number);
  const f = new Date(Date.UTC(y, m - 1 + meses, 1));
  const ult = new Date(Date.UTC(f.getUTCFullYear(), f.getUTCMonth() + 1, 0)).getUTCDate();
  f.setUTCDate(Math.min(d, ult));
  return f.toISOString().slice(0, 10);
}
const pie = <p class="small an-pie"><Icon n="candado" size={16} /><span>Solo lee tus datos. Decidís y operás vos.</span></p>;

// ---------- 1 / 1b: confirmación ----------
export function Propuesta({ p, hoy, activo, lanzar }: {
  p: PropuestaAnalisis; hoy: string; activo: boolean; lanzar: (q: { monto: number; plazo_meses: number; plazo_dias?: number | null; perfil: Perfil | null; desde?: string }) => Promise<void>;
}) {
  const [monto, setMonto] = useState(p.monto);
  const [plazo, setPlazo] = useState(p.plazo_meses);
  const [dias, setDias] = useState<number | null>(p.plazo_dias ?? null);   // Fase 22: plazo en días
  const [perfil, setPerfil] = useState<Perfil>(p.perfil ?? PERFIL_BASE);
  const [editar, setEditar] = useState(false);
  const [estado, setEstado] = useState<'listo' | 'enviando' | 'lanzado'>('listo');
  const [error, setError] = useState<string | null>(null);
  const desde = p.desde && p.desde > hoy ? p.desde : hoy;
  const puntual = perfil !== PERFIL_BASE;
  const ir = async () => {
    setEstado('enviando'); setError(null);
    try { await lanzar({ monto, plazo_meses: plazo, plazo_dias: dias, perfil: puntual ? perfil : null, desde: p.desde }); setEstado('lanzado'); }
    catch (e) { setError(e instanceof Error ? e.message : 'No pude empezar el análisis.'); setEstado('listo'); }
  };
  const bloqueado = !activo || estado !== 'listo';
  return (
    <article class="asis-card an-card" data-testid="an-propuesta" aria-label="Análisis con investigación: confirmá los datos">
      <div class="asis-card-top"><span class="v-tag v-an">Análisis</span><span class="small">Tarda 1 a 3 min</span></div>
      <div class="asis-tit">Lo investigo con datos de mercado</div>
      <dl class="asis-datos num">
        <dt>Monto</dt><dd data-testid="an-monto">{fmtAbrev(monto)}</dd>
        <dt>Plazo</dt><dd data-testid="an-plazo">{plazoTxt(plazo, dias)} · hasta {fmtDDMM(hastaDe(desde, plazo, dias))}</dd>
        <dt>Perfil</dt><dd data-testid="an-perfil">{PERFIL[perfil]}{puntual ? ' · solo esta' : ''}</dd>
      </dl>
      {editar && !bloqueado && (
        <div class="an-editar" data-testid="an-editar">
          <label class="small" for="an-monto-in">Monto en pesos</label>
          <input id="an-monto-in" class="an-input num" inputMode="numeric" autocomplete="off" value={String(Math.round(monto))}
            onInput={(e) => { const v = Number((e.target as HTMLInputElement).value.replace(/\D/g, '')); if (v > 0) setMonto(v); }} />
          <div class="small" id="an-plazo-l">Plazo</div>
          <div class="asis-chips" role="group" aria-labelledby="an-plazo-l">
            {p.plazo_dias ? <button class="chip-g" aria-pressed={dias === p.plazo_dias} onClick={() => setDias(p.plazo_dias!)}>{plazoTxt(0, p.plazo_dias)}</button> : null}
            {[1, 3, 6, 12, 24].map((n) => <button class="chip-g" aria-pressed={!dias && plazo === n} onClick={() => { setPlazo(n); setDias(null); }}>{plazoTxt(n)}</button>)}
          </div>
          <div class="small" id="an-perfil-l">Perfil (solo para esta consulta)</div>
          <div class="asis-chips" role="group" aria-labelledby="an-perfil-l">
            {(['conservador', 'moderado', 'arriesgado'] as Perfil[]).map((x) => <button class="chip-g" aria-pressed={perfil === x} onClick={() => setPerfil(x)}>{PERFIL[x]}</button>)}
          </div>
        </div>
      )}
      {error && <p class="small an-err" role="alert">{error}</p>}
      {estado !== 'lanzado' && (
        <div class="an-acciones">
          <button class="btn" disabled={bloqueado} onClick={ir} data-testid="an-investigar">{estado === 'enviando' ? 'Empezando…' : 'Investigar'}</button>
          <button class="chip-g" disabled={bloqueado} aria-pressed={editar} onClick={() => setEditar(!editar)} data-testid="an-cambiar">Cambiar</button>
        </div>
      )}
    </article>
  );
}

// ---------- 2 / 4 / 7: un análisis en el chat (se consulta hasta que termina) ----------
export function MsgAnalisis({ id, ultimo, enviar, ocupado, reintentar }: {
  id: string; ultimo: boolean; enviar: (t: string) => void; ocupado: boolean; reintentar: (e: EstadoAnalisis) => Promise<void>;
}) {
  const [e, setE] = useState<EstadoAnalisis | null>(null);
  const [falla, setFalla] = useState(false);
  const [vista, setVista] = useState<null | 'comparacion' | string>(null);
  const [guardado, setGuardado] = useState(false);
  const [reintentando, setReintentando] = useState(false);
  useEffect(() => {
    let vivo = true; let t: ReturnType<typeof setTimeout>;
    const mirar = async () => {
      try {
        const x = await api.analisisEstado(id);
        if (!vivo) return;
        setE(x); setFalla(false); if (x?.guardado) setGuardado(true);
        if (x && (x.estado === 'pendiente' || x.estado === 'investigando')) t = setTimeout(mirar, 3000);
      } catch { if (vivo) { setFalla(true); t = setTimeout(mirar, 6000); } }
    };
    mirar();
    return () => { vivo = false; clearTimeout(t); };
  }, [id]);

  if (!e) return <div class="burb ia pensando" role="status">{falla ? 'No pude consultar el análisis. Reintento…' : 'Cargando el análisis…'}</div>;
  if (e.estado === 'error' || (e.estado === 'listo' && !e.resultado)) {
    return (
      <article class="asis-card an-card" data-testid="an-error">
        <p style="margin:0" class="asis-txt" role="alert">No pude terminar el análisis. Tu liquidez no se tocó.</p>
        {ultimo && <div class="an-acciones"><button class="btn" disabled={reintentando || ocupado} data-testid="an-reintentar"
          onClick={async () => { setReintentando(true); try { await reintentar(e); } finally { setReintentando(false); } }}>{reintentando ? 'Empezando…' : 'Reintentar'}</button></div>}
      </article>
    );
  }
  if (e.estado !== 'listo') return <Investigando paso={e.paso} />;
  const r = e.resultado!;
  const por = new Map(r.alternativas.map((a) => [a.id, a]));
  const guardar = async () => { if (!e.mensaje_id) return; try { await api.iaMarcar('guardar', e.mensaje_id, null); setGuardado(true); } catch { /* queda para reintentar */ } };
  return (
    <>
      <Resultado r={r} por={por} abrir={setVista} />
      {ultimo && (
        <div class="asis-chips" data-testid="an-chips">
          <button class="chip-g" aria-pressed={guardado} disabled={guardado || !e.mensaje_id} onClick={guardar} data-testid="an-guardar">{guardado ? 'Escenario guardado' : 'Guardar escenario'}</button>
          {r.perfil !== 'arriesgado' && <button class="chip-g" disabled={ocupado} onClick={() => enviar('¿Y si arriesgo más?')}>¿Y si arriesgo más?</button>}
        </div>
      )}
      {vista === 'comparacion' && <Comparacion r={r} por={por} cerrar={() => setVista(null)} abrir={setVista} />}
      {vista && vista !== 'comparacion' && por.get(vista) && <Detalle r={r} a={por.get(vista)!} cerrar={() => setVista('comparacion')} />}
    </>
  );
}

function Investigando({ paso }: { paso: number }) {
  const n = Math.min(Math.max(paso, 1), 5);
  return (
    <article class="asis-card an-card" data-testid="an-investigando" aria-label={`Análisis, paso ${n} de 5`}>
      <div class="asis-card-top"><span class="v-tag v-an">Análisis</span><span class="small">Paso {n} de 5</span></div>
      <div class="asis-tit" role="status">Investigando…</div>
      <ol class="an-pasos">
        {PASOS.map((t, i) => {
          const st = i + 1 < n ? 'listo' : i + 1 === n ? 'en curso' : 'pendiente';
          return (
            <li class={`an-paso ${st.replace(' ', '-')}`}>
              <span class="an-dot" aria-hidden="true">{st === 'listo' ? <Icon n="check" size={18} /> : null}</span>
              <span>{t}<span class="sr">, {st}</span></span>
            </li>
          );
        })}
      </ol>
      <p class="small" style="margin:0">Podés cerrar. Te aviso cuando esté.</p>
    </article>
  );
}

function encabezado(r: ResultadoAnalisis) {
  return `Perfil ${PERFIL[r.perfil].toLowerCase()}${r.perfil_puntual ? ' (solo esta consulta)' : ''} · ${plazoR(r)}`;
}
/** Frase del resultado, armada con reglas (sin montos, para que el ojito no tenga nada que tapar). */
function frase(r: ResultadoAnalisis, top: AltAnalisis | undefined) {
  if (!top) return 'Ninguna opción de tu perfil cuida tu liquidez en este plazo.';
  const base = r.base.central?.minimo;
  const menos = top.inmoviliza && top.minimo.central != null && base != null && top.minimo.central < base - Math.max(r.piso, 0.2 * Math.abs(base));
  return menos ? `${top.nombre} rinde más, pero en ${mesTxt(top.minimo_mes)} te deja menos margen.` : `${top.nombre} rinde más y no te suma días bajo el piso.`;
}

function Resultado({ r, por, abrir }: { r: ResultadoAnalisis; por: Map<string, AltAnalisis>; abrir: (v: string) => void }) {
  const lista = r.ranking.map((id) => por.get(id)!).filter(Boolean);
  const top = lista[0];
  const perfora = r.descartadas_piso.map((id) => por.get(id)!).filter(Boolean);
  return (
    <article class="asis-card an-card" data-testid="an-resultado" aria-label={`Resultado del análisis. ${frase(r, top)}`}>
      <div class="asis-card-top"><span class="v-tag v-an">Análisis</span><span class="small">{encabezado(r)}</span></div>
      <div class="asis-tit">Dónde poner {fmtAbrev(r.monto)} por {plazoR(r)}</div>
      <div class="asis-txt">{frase(r, top)}</div>
      {perfora.length > 0 && (
        <div class="an-alerta" role="note" data-testid="an-perfora">
          <strong>Con {perfora[0].nombre} perforás el piso</strong>
          {perfora[0].minimo.central != null && <span>En {mesTxt(perfora[0].minimo_mes)} quedan {fmtAbrev(perfora[0].minimo.central)} disponibles.</span>}
          <span>Lo saqué del ranking.</span>
        </div>
      )}
      {top && (
        <button class="an-top" onClick={() => abrir(top.id)} data-testid="an-top">
          <span class="small">Rinde más · {top.nombre}</span>
          <span class="an-big num">{fmtAbrev(top.ganancia.central, { signoMas: true })}</span>
          <span class="small">{ptsTxt(top.pts_inflacion.central)} sobre la inflación</span>
          {!top.verificado && <span class="v-tag v-aj an-nv">No verificado</span>}
        </button>
      )}
      {lista.length > 1 && (
        <ul class="an-lista">
          {lista.slice(1, 4).map((a) => (
            <li><button class="an-fila" onClick={() => abrir(a.id)}>
              <span class="an-fila-txt">
                <span class="an-nom">{a.nombre}</span>
                <span class="an-tags"><span class={`an-riesgo r-${a.riesgo}`}>{RIESGO[a.riesgo]}</span>{!a.verificado && <span class="v-tag v-aj an-nv">No verificado</span>}</span>
              </span>
              <span class="num an-g">{fmtAbrev(a.ganancia.central, { signoMas: true })}</span>
            </button></li>
          ))}
        </ul>
      )}
      <p class="small" style="margin:0" data-testid="an-piso">
        {perfora.length ? `${perfora.map((a) => a.nombre).join(', ')}: descartado por el piso.` : 'Ninguna opción te suma días bajo el piso.'}
      </p>
      {r.avisos.includes('data912_caido') && <p class="small" style="margin:0">No respondió data912. Los precios salen solo de la web.</p>}
      <button class="btn sec" onClick={() => abrir('comparacion')} data-testid="an-ver-comparacion">Ver comparación completa</button>
    </article>
  );
}

// ---------- 5: comparación completa ----------
function Hoja({ titulo, cerrar, children, testid }: { titulo: string; cerrar: () => void; children: preact.ComponentChildren; testid: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); cerrar(); } };
    addEventListener('keydown', k, true);
    return () => removeEventListener('keydown', k, true);
  }, []);
  return (
    <div class="an-hoja" role="dialog" aria-modal="true" aria-label={titulo} data-testid={testid} ref={ref}>
      <header class="asis-head">
        <button class="iconbtn" aria-label="Volver" onClick={cerrar}><Icon n="atras" size={22} /></button>
        <h2>{titulo}</h2>
      </header>
      <div class="an-cuerpo">{children}</div>
    </div>
  );
}

function Comparacion({ r, por, cerrar, abrir }: { r: ResultadoAnalisis; por: Map<string, AltAnalisis>; cerrar: () => void; abrir: (v: string) => void }) {
  const [esc, setEsc] = useState<Escenario>('central');
  const orden = [...r.ranking, ...r.descartadas_piso].map((id) => por.get(id)!).filter(Boolean);
  const fuera = r.fuera_perfil.map((id) => por.get(id)!).filter(Boolean);
  return (
    <Hoja titulo="Comparación" cerrar={cerrar} testid="an-comparacion">
      <div class="an-resumen">
        <span class="an-big num">{fmtAbrev(r.monto)}</span>
        <span class="small">{plazoR(r)} · Perfil {PERFIL[r.perfil].toLowerCase()}{r.perfil_puntual ? ' (solo esta consulta)' : ''}</span>
        <span class="small">Datos al {fmtFechaHora(r.generado)} · ordenado por escenario central</span>
      </div>
      <div class="an-seg" role="group" aria-label="Escenario">
        {ESCS.map((e) => <button aria-pressed={esc === e} onClick={() => setEsc(e)} data-testid={`an-esc-${e}`}>{ESC[e]}</button>)}
      </div>
      <ul class="an-cards">
        {orden.map((a) => (
          <li><button class={`an-alt ${a.perfora ? 'perfora' : ''}`} onClick={() => abrir(a.id)} data-testid="an-alt">
            <span class="an-alt-top"><strong class="an-nom">{a.nombre}</strong><span class="num an-g">{fmtAbrev(a.ganancia[esc], { signoMas: true })}</span></span>
            <span class="an-alt-fila small"><span>{a.tasa_txt}</span><span class="num">{ptsTxt(a.pts_inflacion[esc])} vs inflación</span></span>
            <span class="an-alt-fila small">
              <span class={`an-riesgo r-${a.riesgo}`}>Riesgo {RIESGO[a.riesgo].toLowerCase()}</span>
              <span>Rescate: {a.rescate}</span>
              {!a.verificado && <span class="v-tag v-aj an-nv">No verificado</span>}
            </span>
            {a.minimo[esc] != null && <span class="an-alt-fila small"><span>Tu liquidez más baja: {fmtAbrev(a.minimo[esc])}{a.minimo_mes ? ` (${mesTxt(a.minimo_mes)})` : ''}</span></span>}
            {a.fija_hasta && <span class="an-alt-fila small"><span>Queda fija hasta el {fmtDDMM(a.fija_hasta)}</span></span>}
            {a.perfora && <span class="an-alt-fila small an-err">Perfora el piso: fuera del ranking</span>}
            {a.meta_antes_del_rescate && <span class="an-alt-fila small">Una de tus metas vence mientras la plata está fija</span>}
          </button></li>
        ))}
      </ul>
      {fuera.length > 0 && (
        <section class="an-sec" aria-labelledby="an-fuera">
          <h3 id="an-fuera">Fuera de tu perfil</h3>
          {fuera.map((a) => (
            <div class="an-alt fuera">
              <span class="an-alt-top"><strong class="an-nom">{a.nombre}</strong><span class="num an-g">{fmtAbrev(a.ganancia[esc], { signoMas: true })}</span></span>
              <span class="small">Riesgo {RIESGO[a.riesgo].toLowerCase()}. Pedí “quiero arriesgar” para incluirlo.</span>
            </div>
          ))}
        </section>
      )}
      {r.contexto.length > 0 && <section class="an-sec"><h3>Panorama</h3><ul class="an-ul">{r.contexto.map((c) => <li>{c}</li>)}</ul></section>}
      <section class="an-sec"><h3>Supuestos</h3><ul class="an-ul">{r.supuestos.map((c) => <li>{c}</li>)}</ul></section>
      <section class="an-sec"><h3>Fuentes</h3>
        <ul class="an-ul">{r.fuentes.map((f) => <li>{f.url ? <a href={f.url} target="_blank" rel="noopener noreferrer">{f.nombre}</a> : f.nombre}{f.detalle ? ` · ${f.detalle}` : ''}{f.fecha ? ` · ${fmtDDMM(f.fecha)}` : ''}</li>)}</ul>
      </section>
      {pie}
    </Hoja>
  );
}

// ---------- 6: detalle de una opción ----------
function Detalle({ r, a, cerrar }: { r: ResultadoAnalisis; a: AltAnalisis; cerrar: () => void }) {
  const base = r.base.central?.minimo ?? null;
  return (
    <Hoja titulo={a.nombre} cerrar={cerrar} testid="an-detalle">
      <div class="an-resumen">
        <span class="small">Ganancia en {plazoR(r)} · central</span>
        <span class="an-big num">{fmtAbrev(a.ganancia.central, { signoMas: true })}</span>
        <span class="small">{ptsTxt(a.pts_inflacion.central)} vs inflación · {a.tasa_txt}</span>
        {!a.verificado && <span class="small an-err">No verificado: el dato de la web no se pudo confirmar. Tomalo como aproximado.</span>}
      </div>
      <section class="an-sec"><h3>Escenarios</h3>
        <dl class="asis-datos num">{ESCS.map((e) => <><dt>{ESC[e]}</dt><dd>{fmtAbrev(a.ganancia[e], { signoMas: true })}</dd></>)}</dl>
      </section>
      <section class="an-sec"><h3>Tu liquidez</h3>
        {a.inmoviliza && a.serie.length > 1 && <GraficoLiquidez serie={a.serie} piso={r.piso} />}
        <dl class="asis-datos num">
          <dt>Tu liquidez más baja</dt><dd>{fmtAbrev(a.minimo.central)}{a.minimo_mes ? ` · ${mesTxt(a.minimo_mes)}` : ''}</dd>
          <dt>Sin invertir</dt><dd>{fmtAbrev(base)}</dd>
          <dt>Días extra bajo el piso</dt><dd>{a.dias_extra_bajo_piso > 0 ? `+${a.dias_extra_bajo_piso}` : 'Ninguno'}</dd>
        </dl>
        {a.fija_hasta ? <p class="small" style="margin:0">Queda fija hasta el {fmtDDMM(a.fija_hasta)}; después podés no renovar.</p>
          : <p class="small" style="margin:0">Se rescata {a.rescate}: si hace falta para un pago, sale de acá.</p>}
      </section>
      {a.riesgos.length > 0 && <section class="an-sec"><h3>Riesgos</h3><ul class="an-ul">{a.riesgos.map((x) => <li>{x}</li>)}</ul></section>}
      <section class="an-sec"><h3>Datos</h3>
        <dl class="asis-datos">
          <dt>Tasa</dt><dd>{a.fuente.url ? <a href={a.fuente.url} target="_blank" rel="noopener noreferrer">{a.fuente.nombre}</a> : a.fuente.nombre}{a.fuente.fecha ? ` · ${fmtDDMM(a.fuente.fecha)}` : ''}</dd>
          <dt>Inflación</dt><dd>REM BCRA</dd>
        </dl>
      </section>
      {pie}
    </Hoja>
  );
}

function GraficoLiquidez({ serie, piso }: { serie: Array<{ mes: string; con: number; sin: number }>; piso: number }) {
  const W = 320, H = 120, PB = 18;
  const vals = serie.flatMap((p) => [p.con, p.sin]).concat(piso);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (hi === lo) hi = lo + 1;
  const x = (i: number) => (i / (serie.length - 1)) * W;
  const y = (v: number) => 6 + (1 - (v - lo) / (hi - lo)) * (H - PB - 12);
  const linea = (k: 'con' | 'sin') => serie.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`).join(' ');
  const corto = (ym: string) => `${nombreMes(ym + '-01').slice(0, 3)} ${ym.slice(2, 4)}`;
  return (
    <figure class="an-fig">
      <svg class="asis-graf" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Liquidez mínima mes a mes, con la inversión y sin invertir, frente al piso">
        <line x1="0" x2={W} y1={y(piso)} y2={y(piso)} class="g-piso" />
        {lo < 0 && <line x1="0" x2={W} y1={y(0)} y2={y(0)} class="g-cero" />}
        <path d={linea('sin')} class="g-sin" />
        <path d={linea('con')} class="g-con" />
        <text x="0" y={H - 3} class="g-lbl">{corto(serie[0].mes)}</text>
        <text x={W} y={H - 3} class="g-lbl" text-anchor="end">{corto(serie[serie.length - 1].mes)}</text>
      </svg>
      <figcaption class="an-ley small" aria-hidden="true"><span class="l-con">Con la inversión</span><span class="l-sin">Sin invertir</span><span class="l-piso">Piso</span></figcaption>
    </figure>
  );
}

