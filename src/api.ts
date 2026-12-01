// Acceso a datos: todo número sale de los RPC de Supabase. La app no calcula finanzas.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = 'https://ikbmkscrtecijwmyuaqb.supabase.co';
// Key publishable (pública por diseño). Los datos los protegen login + MFA + RLS/RPC con chequeo de dueño.
export const SUPABASE_KEY = 'sb_publishable_afLlaBSG4PD1mKdIh8ZcQw_VPjSolYH';

export const supabase: SupabaseClient = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'ctf-auth' },
});

export type Escenario = 'central' | 'conservador' | 'optimista';
export const ESCENARIOS: Escenario[] = ['conservador', 'central', 'optimista'];

type RpcFn = (name: string, args: Record<string, unknown>) => Promise<unknown>;

// Avisos a la app cuando la sesión deja de servir (para volver a evaluar login / MFA).
const oyentes = new Set<() => void>();
export function onSesionInvalida(f: () => void) { oyentes.add(f); return () => oyentes.delete(f); }
const avisar = () => oyentes.forEach((f) => f());

export class SesionError extends Error {}

function esErrorDeSesion(e: { code?: string; message?: string; status?: number } | null): boolean {
  if (!e) return false;
  return e.status === 401 || e.code === 'PGRST301' || e.code === 'PGRST303' || /jwt|token/i.test(e.message || '');
}

/** Sin aal2 no se llama a ningún RPC de datos. */
async function exigirAal2() {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || data.currentLevel !== 'aal2') { avisar(); throw new SesionError('Falta el segundo factor'); }
}

let rpcImpl: RpcFn = async (name, args) => {
  await exigirAal2();
  let r = await supabase.rpc(name, args);
  if (r.error && esErrorDeSesion({ ...r.error, status: r.status })) {
    // Un solo intento de refrescar la sesión; si falla, se cierra y vuelve al login.
    const { error } = await supabase.auth.refreshSession();
    if (error) { await supabase.auth.signOut({ scope: 'local' }); avisar(); throw new SesionError('Sesión vencida'); }
    await exigirAal2();
    r = await supabase.rpc(name, args);
    if (r.error && esErrorDeSesion({ ...r.error, status: r.status })) { await supabase.auth.signOut({ scope: 'local' }); avisar(); throw new SesionError('Sesión vencida'); }
  }
  if (r.error) throw new Error(r.error.message || 'Error del servidor');
  return r.data;
};

/** RPC sin caché (para estados que cambian, como las notificaciones). */
export function rpcDirecto<T>(name: string, args: Record<string, unknown> = {}): Promise<T> { return rpcImpl(name, args) as Promise<T>; }

/** Solo para `vite dev` con fixtures (ver main.tsx). */
export function setRpcImpl(fn: RpcFn) {
  rpcImpl = fn;
}

const cache = new Map<string, Promise<unknown>>();

export function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const key = name + JSON.stringify(args);
  let p = cache.get(key);
  if (!p) {
    p = rpcImpl(name, args);
    cache.set(key, p);
    p.catch(() => cache.delete(key));
  }
  return p as Promise<T>;
}

export function limpiarCache() {
  cache.clear();
}

// ---------- Tipos (subset de los contratos de fase3 §4.1 y fase5) ----------
export interface Backup {
  archivo?: string; ultimo_movimiento?: string | null; dias?: number | null; estado?: string; procesado_en?: string;
}
export interface Kpis {
  hoy: string; escenario: Escenario; liquidez_hoy: number;
  burn_rate: { diario: number; mensual: number; regla?: string };
  saldo_neto_30d: {
    fecha: string; saldo: number; variacion_pct?: number | null; variacion_monto?: number | null;
    tendencia?: { direccion: string; simbolo: string | null; delta: number | null; ayer: number | null };
  };
  minimo_90d: { fecha: string; saldo: number };
  piso: { umbral: number; primer_dia_bajo_piso: string | null; dias_bajo_piso: number; primer_dia_bajo_cero: string | null; dias_bajo_cero: number };
  backup: Backup;
}
export interface ForecastDia {
  fecha: string; saldo_inicio: number; ingresos: number; egresos_compromisos: number; egresos_variables: number;
  saldo_fin: number; alerta: string; eventos: Array<{ tipo: string; concepto: string; monto: number; monto_usd?: number; origen?: string }>;
}
export interface EventoDia {
  tipo: string; concepto: string; tarjeta?: string | null; monto: number; monto_usd?: number; signo: number;
  fuente?: string; origen?: string; estado_ciclo?: string;
}
export interface CalDia {
  fecha: string; dia_semana: number; tipo: 'real' | 'sin_backup' | 'proyectado'; saldo_cierre: number;
  ingresos: number; egresos: number; bajo_piso: boolean; bajo_cero: boolean; eventos: EventoDia[];
}
export interface Calendario {
  mes: string; hoy: string; escenario: Escenario; piso: number; datos_backup_hasta: string | null;
  resumen: { minimo: number; fecha_minimo: string; primer_dia_bajo_piso: string | null; dias_bajo_piso: number; dias_bajo_cero: number; cierre_mes: number };
  dias: CalDia[];
}
export interface Compromiso {
  fecha: string; tipo: 'tc' | 'fijo' | 'servicio'; tarjeta: string | null; concepto: string; monto_ars: number; monto_usd: number;
  origen: 'resumen_confirmado' | 'estimado' | 'fijo_estimado' | string; base: string; estado_ciclo: string; vto_banco: string | null;
  detalle: Record<string, any>;
}
export interface Bloque {
  ingresos_recurrentes: { sueldo: number; aguinaldo: number; total: number };
  egresos_fijos: { vivienda: number; servicios: number; prestamos: number; tarjetas: number; tarjetas_usd: number; total: number };
  gasto_variable: number; liquidez_libre: number; otros_ingresos: number; liquidez_libre_con_otros_ingresos: number;
}
export interface IngresosEgresos {
  mes: string; hoy: string; escenario?: string; estado_mes: string; real_hasta: string | null; datos_backup_hasta: string | null;
  real: Bloque; proyectado: Bloque; total: Bloque;
  detalle: Array<{ fecha: string; grupo: string; concepto: string; monto: number; fuente: string; origen: string }>;
}
export interface LiquidezComprometida {
  mes: string; hoy: string; ingreso_mensual: number; disponible_libre: number;
  grupos: Array<{ grupo: string; nombre: string; monto: number; pct_ingreso: number; nota?: string }>;
  tarjeta_total: { monto: number; cuotas: number; resto: number; usd: number };
  cuotas_futuras?: { monto: number; compras: number; hasta: string };
  proximo_cobro?: { fecha: string; tipo: string; concepto: string; monto: number } | null;
}
export interface Snapshot {
  hoy: string; semana: { desde: string; hasta: string }; datos_backup_hasta: string | null;
  gasto_semana: number; promedio_semanal: number; desvio_neto: number; desvio_neto_pct: number;
  desvios: Array<{ categoria: string; real: number; promedio: number; desvio: number; desvio_pct: number; lado: string }>;
  desvios_descartados?: number;
  compromisos_7d: { total: number; items: Array<{ fecha: string; tipo: string; concepto: string; tarjeta: string | null; monto_ars: number; monto_usd: number; origen: string }> };
  proximo_valle: { fecha: string; saldo: number } | null;
  primer_dia_bajo_piso: { fecha: string; piso: number; dias: number; minimo: number } | null;
  liquidez_hoy: number; texto: string;
  dias?: number; en_curso?: boolean; es_actual?: boolean; lunes?: string; domingo?: string; hay_anterior?: boolean;
}
export interface Ajustes {
  estado: 'ok' | 'sin_disparo' | 'desactualizado' | 'sin_corrida' | string; fecha_corrida?: string;
  disparo?: { activo: boolean; motivo: string; riesgo?: boolean; tendencia_baja?: boolean };
  base?: { minimo: number; fecha_minimo: string; dias_bajo_piso: number; piso: number };
  ajustes?: Array<{ id: number; rank: number; titulo: string; texto: string; impacto?: { delta_minimo?: number; minimo_nuevo: number; dias_bajo_piso_nuevo: number; delta_saldo_30d?: number } }>;
}
export interface Dashboard {
  compromisos_90d: { total_ars: number; total_usd: number; por_origen: Record<string, number> };
  reserva_usd?: { saldo: number; comprometido_tc_90d: number; libre: number };
}

// ---------- Caja (registro de movimientos) ----------
export type Flujo = 'gasto' | 'ingreso' | 'transferencia';
export interface Subcat { id: number; nombre: string; grupo: string; flujo: Flujo; uso?: number }
export interface CuentaCaja { id: number; nombre: string; moneda: 'ARS' | 'USD'; saldo: number | null }
export interface MovCaja {
  id: number; fecha: string; ts: string; monto: number; signo: number; moneda: string; cuenta_id: number;
  subcat_id: number | null; editable: boolean; nota: string | null; titulo: string; grupo: string;
  contra_cuenta_id: number | null; contra_monto: number | null;
  /** reversa de un pago anulado (monto negativo, no se edita) / fecha en que se anuló este pago */
  reversa?: boolean; anulado_el?: string | null;
  /** Santander ↔ Balanz: movimiento dentro de la liquidez (se muestra en gris, no cambia la liquidez) */
  interna?: boolean;
}
export interface Pendiente {
  id: number; fecha: string; ts: string | null; monto: number; signo: number; descripcion: string | null;
  sugerencia: { tipo: Flujo; subcat_id?: number; nota?: string; destino_id?: number };
}
export interface Caja {
  hoy: string; desde: string | null; activo: boolean;
  liquidez: { saldo: number; var_mes: number };
  cuentas: CuentaCaja[]; subcategorias: Subcat[]; atajos: Array<{ id: number; nombre: string; grupo: string }>;
  tarjetas: string[]; movimientos: MovCaja[]; pendientes: Pendiente[];
  /** Fase 24: para Apartar / Liberar */
  proyeccion?: { minimo: number; fecha: string } | null; piso?: number;
  metas?: Array<{ id: number; nombre: string; objetivo: number; pct: number }>; reserva_total?: number;
}
export interface MovInput {
  id?: number; tipo: Flujo; monto: number; cuenta_id: number; subcat_id?: number | null; destino_id?: number | null;
  monto_destino?: number | null; fecha?: string; nota?: string | null; evid_id?: number | null;
}
type Guardado = { ok: boolean; id: number; liquidez: number };

/** Escrituras: nunca pasan por la caché y la vacían (todo lo demás se recalcula). */
async function escribir<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const r = (await rpcImpl(name, args)) as T;
  limpiarCache();
  return r;
}

// ---------- Asistente "¿Me lo puedo permitir?" (Edge Function asistente) ----------
export interface SimTarjeta {
  meses: number; desde: string; hasta: string; piso: number;
  minimo_con: number; mes_minimo_con: string; minimo_sin: number; mes_minimo_sin: string;
  dias_bajo_piso: number; primer_dia_bajo_piso: string | null; quiebre: string | null;
  cierre_con: number; cierre_sin: number; costo_total_escenario: number; egreso_mensual_max_escenario: number;
  primer_egreso_sobre_sueldo_pct: number | null;
  // efecto de la decisión (desde la fecha de la compra); opcionales en conversaciones guardadas antes del 09/11
  egreso_recurrente_sobre_sueldo_pct?: number | null;
  dias_bajo_piso_sin?: number; quiebre_sin?: string | null; desde_fecha_compra?: string | null;
  minimo_con_desde_compra?: number; minimo_sin_desde_compra?: number; mes_minimo_con_desde_compra?: string | null;
  supuestos: Record<string, any>;
  serie: Array<{ mes: string; min_con: number; min_sin: number; dias: number }>;
}
export interface SimRango { minimo_con: number; mes_minimo_con: string; dias_bajo_piso: number; cierre_con: number; quiebre: string | null;
  dias_bajo_piso_sin?: number; minimo_con_desde_compra?: number; minimo_sin_desde_compra?: number }
export interface RespuestaIA {
  tipo: 'pregunta' | 'veredicto' | 'respuesta' | 'error' | 'analisis'; texto: string;
  /** Fase 19: propuesta de análisis (antes de Investigar) o, ya lanzado, el id del análisis. */
  analisis?: PropuestaAnalisis; analisis_id?: string;
  preguntas?: Array<{ texto: string; opciones: string[] }>;
  veredicto?: 'te_da' | 'ajustado' | 'no_te_da'; titulo?: string; chips?: string[]; recordar?: string;
  simulaciones?: { central: SimTarjeta; conservador?: SimRango; optimista?: SimRango };
}
export interface ConvResumen { id: string; ultimo: string; inicio: string; mensajes: number; pregunta: string | null; titulo: string | null; veredicto: string | null; guardado: boolean }
export interface MsgGuardado { id: number; rol: 'usuario' | 'asistente'; contenido: any; guardado: boolean }
export interface TurnoIA { id: number | null; respuesta: RespuestaIA; uso?: { consultas_hoy: number; tope_diario: number; costo_usd: number } }
type AsistenteFn = (conversacion: string, mensaje: string) => Promise<TurnoIA>;

let asistenteImpl: AsistenteFn = async (conversacion, mensaje) => {
  await exigirAal2();
  const { data, error } = await supabase.functions.invoke('asistente', { body: { conversacion, mensaje } });
  if (error) {
    let msg = 'No pude responder ahora. Probá de nuevo en un rato.';
    const ctx = (error as { context?: Response }).context;
    const status = ctx instanceof Response ? ctx.status : 0;
    try { const j = status ? await ctx!.json() : null; if (j?.mensaje) msg = j.mensaje; if (status === 401 || status === 403) { avisar(); } } catch { /* sin cuerpo */ }
    // Se cortó la conexión (el teléfono suele cortar pedidos largos) pero la respuesta puede haberse guardado igual: se busca en la base
    if (!status || status >= 502) {
      const rec = await recuperarRespuesta(conversacion, mensaje);
      if (rec) return rec;
    }
    throw new Error(msg);
  }
  return data as TurnoIA;
};

/** Busca en la conversación guardada la respuesta a `mensaje` (hasta ~75 s, cada 5 s). */
async function recuperarRespuesta(conversacion: string, mensaje: string): Promise<TurnoIA | null> {
  for (let i = 0; i < 15; i++) {
    try {
      const msgs = (await rpcImpl('rpc_ia_conversacion', { p_conversacion: conversacion })) as MsgGuardado[];
      let k = -1;
      msgs.forEach((m, j) => { if (m.rol === 'usuario' && String(m.contenido?.texto ?? '').trim() === mensaje.trim()) k = j; });
      if (k < 0) return null;                    // la pregunta ni llegó a registrarse: no hay nada que esperar
      const r = msgs.slice(k + 1).find((m) => m.rol === 'asistente');
      if (r) return { id: r.contenido?.tipo === 'error' ? null : r.id, respuesta: r.contenido as RespuestaIA };
    } catch { /* se reintenta */ }
    await new Promise((ok) => setTimeout(ok, 5000));
  }
  return null;
}
/** Solo para `vite dev` con fixtures. */
export function setAsistenteImpl(fn: AsistenteFn) { asistenteImpl = fn; }

// ---------- Análisis con investigación (Fase 19, Edge Function "investigar", asíncrono) ----------
// Todos los números salen del cálculo en el servidor (tasas con fuente + simulación de liquidez); la app solo los muestra.
export type Perfil = 'conservador' | 'moderado' | 'arriesgado';
export interface PropuestaAnalisis { monto: number; plazo_meses: number; plazo_dias?: number | null; desde?: string; perfil?: Perfil; perfil_cita?: string; objetivo?: string }
export interface PedidoAnalisis { conversacion: string; pregunta: string; monto: number; plazo_meses: number; plazo_dias?: number | null; desde?: string; perfil?: Perfil | null }
type Esc3 = Record<Escenario, number>;
export interface AltAnalisis {
  id: string; tipo: string; nombre: string; ticker?: string; moneda: 'ARS' | 'CER' | 'USD'; riesgo: 'bajo' | 'medio' | 'alto';
  rescate: string; rescate_dias: number; tasa: Esc3; tasa_txt: string;
  fuente: { nombre: string; fecha?: string | null; url?: string }; verificado: boolean; motivo_no_verificado?: string; riesgos: string[];
  ganancia: Esc3; pts_inflacion: Esc3; minimo: Record<Escenario, number | null>; minimo_mes: string | null; dias_extra_bajo_piso: number;
  perfora: boolean; fuera_de_perfil: boolean; inmoviliza: boolean; meta_antes_del_rescate: boolean; fija_hasta?: string | null;
  serie: Array<{ mes: string; con: number; sin: number }>;
}
export interface ResultadoAnalisis {
  version: number; generado: string; monto: number; plazo_meses: number; plazo_dias?: number | null; desde: string; hasta: string; dias: number;
  perfil: Perfil; perfil_puntual: boolean; piso: number;
  inflacion: { mensual: number; periodo: number; fuente: string };
  base: Record<Escenario, { minimo: number; mes: string | null } | null>;
  alternativas: AltAnalisis[]; ranking: string[]; descartadas_piso: string[]; fuera_perfil: string[];
  contexto: string[]; supuestos: string[]; avisos: string[];
  fuentes: Array<{ nombre: string; detalle?: string; fecha?: string | null; url?: string }>;
}
export interface EstadoAnalisis {
  id: string; conversacion: string; estado: 'pendiente' | 'investigando' | 'listo' | 'error'; paso: number;
  monto: number; plazo_meses: number; plazo_dias?: number | null; desde: string; perfil: Perfil; perfil_puntual: boolean; pregunta: string;
  mensaje_id: number | null; guardado: boolean; error: string | null; resultado: ResultadoAnalisis | null;
}
type InvestigarFn = (p: PedidoAnalisis) => Promise<{ id: string; perfil: Perfil; perfil_puntual: boolean }>;
let investigarImpl: InvestigarFn = async (p) => {
  await exigirAal2();
  // El análisis sigue en el servidor con esta sesión hasta 3 min: se renueva antes para que no venza en el medio.
  await supabase.auth.refreshSession().catch(() => { /* sigue con la actual */ });
  const { data, error } = await supabase.functions.invoke('investigar', { body: p });
  if (error) {
    let msg = 'No pude empezar el análisis. Probá de nuevo en un rato.';
    const ctx = (error as { context?: Response }).context;
    const status = ctx instanceof Response ? ctx.status : 0;
    try { const j = status ? await ctx!.json() : null; if (j?.mensaje) msg = j.mensaje; if (status === 401 || status === 403) avisar(); } catch { /* sin cuerpo */ }
    throw new Error(msg);
  }
  return data;
};
/** Solo para `vite dev` con fixtures. */
export function setInvestigarImpl(fn: InvestigarFn) { investigarImpl = fn; }

// ---------- Metas de ahorro (cada meta = % de la reserva: Fondos + dólares) ----------
export type EstadoMeta = 'cumplida' | 'vencida' | 'atrasada' | 'en_riesgo' | 'en_camino';
export interface Meta {
  id: number; nombre: string; hipotetica?: boolean; objetivo: number; fecha_objetivo: string; pct: number;
  avance: number; avance_pct: number; falta: number; meses_restantes: number;
  necesario_mes: number | null; aporte_reserva_mes: number | null; esperado_hoy: number; desvio: number;
  ritmo_mes: number; fecha_estimada: string | null;
  proyeccion: { mes: string; margen_sobre_piso: number | null; necesitas_apartado: number; llega: boolean | null };
  estado: EstadoMeta; base_fecha: string; creada: string;
}
export interface Reserva {
  fondos_ars: number; usd: number; cotizacion: number | null; cotizacion_tipo: string; cotizacion_fecha: string | null;
  cotizacion_vieja: boolean; usd_en_ars: number; total: number;
}
export interface Metas {
  hoy: string; reserva: Reserva; ritmo_reserva_mes: number; piso: number;
  asignado_pct: number; libre_pct: number; asignado: number; libre: number;
  valle: { minimo: number; fecha: string; asignado_en_pesos: number; toca_metas: boolean; liberar?: number; piso?: number };
  metas: Meta[];
  /** Sugerencia de ahorro del mes (no automática) */
  sugerencia?: { monto: number; minimo: number; fecha: string; mes: string } | null;
  historial: Record<string, Array<{ fecha: string; avance: number }>>;
  movimientos_reserva: Array<{ id: number; fecha: string; cuenta_id: number; moneda: string; monto: number; titulo: string }>;
  archivadas: Array<{ id: number; nombre: string; objetivo: number; fecha_objetivo: string; pct: number; estado: string }>;
}
export interface MetaInput { id?: number | null; nombre: string; objetivo: number; fecha_objetivo: string; pct: number }
export interface MetaSim { meta: Meta; otras: Array<{ id: number; nombre: string; pct: number }>; reserva: Reserva }

// ---------- Avisos (campanita) ----------
export type TipoAlerta = 'aumento' | 'suscripcion_nueva' | 'duplicado' | 'meta_desvio' | 'meta_en_riesgo' | 'metas_valle' | 'vencimiento' | 'anulacion';
export type EstadoAlerta = 'nueva' | 'vista' | 'validada' | 'descartada';
export interface Alerta {
  id: number; tipo: TipoAlerta; fecha: string; rubro: string | null; titulo: string; detalle: Record<string, any>;
  estado: EstadoAlerta; resuelta_en: string | null; no_reconocida?: boolean;
  cargo?: { tarjeta: string | null; fecha: string; monto: number; descripcion: string; cupon: string | null;
            resumen_cierre: string | null; resumen_vencimiento: string | null; resumen_estado: string | null } | null;
}
export interface Alertas { nuevas: number; items: Alerta[] }

// ---------- ¿Qué tarjeta uso hoy? ----------
export interface TarjetaHoy {
  id: number; nombre: string; banco: string; cierre: string | null; vto_banco: string | null; cierre_estado: string | null;
  paga: string; dias: number; paga_despues_cierre: string | null; reintegro: boolean;
}
export interface TarjetasHoy { hoy: string; tarjetas: TarjetaHoy[] }

export const api = {
  metas: () => rpcImpl('rpc_metas', {}) as Promise<Metas>,
  metaSimular: (m: MetaInput) => rpcImpl('rpc_meta_simular', { p: m }) as Promise<MetaSim>,
  metaGuardar: (m: MetaInput) => escribir<{ ok: boolean; id: number }>('rpc_meta_guardar', { p: m }),
  metaEstado: (id: number, estado: 'activa' | 'archivada') => escribir<{ ok: boolean }>('rpc_meta_estado', { p_id: id, p_estado: estado }),
  alertas: () => rpcImpl('rpc_alertas', {}) as Promise<Alertas>,
  tarjetasHoy: () => rpcImpl('rpc_tarjetas_hoy', {}) as Promise<TarjetasHoy>,
  alertaMarcar: (id: number, estado: EstadoAlerta | 'no_reconocida') => rpcImpl('rpc_alerta_marcar', { p_id: id, p_estado: estado }) as Promise<{ ok: boolean; nuevas: number }>,
  asistente: (conversacion: string, mensaje: string) => asistenteImpl(conversacion, mensaje),
  investigar: (p: PedidoAnalisis) => investigarImpl(p),
  analisisEstado: (id: string) => rpcImpl('rpc_analisis_estado', { p_id: id }) as Promise<EstadoAnalisis | null>,
  analisisUltimo: () => rpcImpl('rpc_analisis_ultimo', {}) as Promise<{ id: string; conversacion: string; estado: string } | null>,
  iaConversaciones: () => rpcImpl('rpc_ia_conversaciones', { p_limite: 30 }) as Promise<ConvResumen[]>,
  iaConversacion: (id: string) => rpcImpl('rpc_ia_conversacion', { p_conversacion: id }) as Promise<MsgGuardado[]>,
  iaMarcar: (accion: 'guardar' | 'recordar' | 'olvidar', id: number | null, texto: string | null = null) =>
    rpcImpl('rpc_ia_marcar', { p_accion: accion, p_id: id, p_texto: texto }) as Promise<{ ok: boolean }>,
  caja: (cuenta: number) => rpcImpl('rpc_caja', { p_cuenta: cuenta }) as Promise<Caja>,
  guardarMov: (m: MovInput) => escribir<Guardado>('rpc_mov_guardar', { p: m }),
  borrarMov: (id: number, deshacer = false) => escribir<Guardado>('rpc_mov_borrar', { p_id: id, p_deshacer: deshacer }),
  descartarPendiente: (id: number, deshacer = false) => escribir<{ ok: boolean }>('rpc_pendiente_descartar', { p_evid_id: id, p_deshacer: deshacer }),
  kpis: (e: Escenario) => rpc<Kpis>('rpc_kpis', { p_escenario: e }),
  forecast: (e: Escenario) => rpc<ForecastDia[]>('rpc_forecast', { p_escenario: e, p_horizonte: 90 }),
  calendario: (e: Escenario) => rpc<Calendario>('rpc_calendario_mes', { p_mes: null, p_escenario: e }),
  ingresosEgresos: () => rpc<IngresosEgresos>('rpc_ingresos_egresos_mes', { p_mes: null }),
  liquidezComprometida: () => rpc<LiquidezComprometida>('rpc_liquidez_comprometida', { p_mes: null }),
  compromisos: () => rpc<Compromiso[]>('rpc_compromisos', { p_dias: 90 }),
  snapshot: (fecha: string | null = null) => rpc<Snapshot>('rpc_semana', { p_fecha: fecha }),
  ajustes: () => rpc<Ajustes>('rpc_ajustes'),
  dashboard: () => rpc<Dashboard>('rpc_dashboard'),
};
