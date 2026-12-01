// SOLO DESARROLLO. Se importa dentro de `if (import.meta.env.DEV)`, así que no entra en el build.
// Los JSON se sirven desde ../fixtures (fuera del repo) con el plugin `fixtures` de vite.config.ts.
import { setAsistenteImpl, setInvestigarImpl, setRpcImpl, type TurnoIA } from './api';

const ARCHIVO: Record<string, string> = {
  rpc_kpis: 'kpis', rpc_forecast: 'forecast', rpc_calendario_mes: 'calendario',
  rpc_ingresos_egresos_mes: 'ingresos_egresos', rpc_liquidez_comprometida: 'liquidez_comprometida',
  rpc_compromisos: 'compromisos', rpc_snapshot_semanal: 'snapshot', rpc_ajustes: 'ajustes', rpc_dashboard: 'dashboard',
  rpc_caja: 'caja',
  rpc_semana: 'snapshot',
};

export function activarFixtures(params: URLSearchParams) {
  const fallan = (params.get('error') || '').split(',').filter(Boolean);
  const backupDias = params.get('backup_dias');
  setRpcImpl(async (name, args) => {
    await new Promise((r) => setTimeout(r, 60));
    if (fallan.includes('all') || fallan.includes(name)) throw new Error('Fallo simulado (modo desarrollo)');
    if (name.startsWith('rpc_mov_') || name === 'rpc_pendiente_descartar') return simularEscritura(name, args);
    if (name === 'rpc_ia_marcar') return { ok: true };
    if (name === 'rpc_analisis_estado') return analisisEstadoSim(String(args.p_id), params);
    if (name === 'rpc_analisis_ultimo') return ultimoAnalisis ? { id: ultimoAnalisis.id, conversacion: ultimoAnalisis.conversacion, estado: 'listo' } : null;
    if (name === 'rpc_ia_conversaciones') return [
      { id: '11111111-1111-4111-8111-111111111111', ultimo: '2026-11-08T20:00:00Z', inicio: '2026-11-08T19:58:00Z', mensajes: 4,
        pregunta: 'Quiero cambiar la moto en 12 cuotas', titulo: 'Moto en 12 cuotas', veredicto: 'ajustado', guardado: true },
      { id: '22222222-2222-4222-8222-222222222222', ultimo: '2026-11-07T15:00:00Z', inicio: '2026-11-07T14:59:00Z', mensajes: 2,
        pregunta: '¿Dónde puedo recortar?', titulo: null, veredicto: null, guardado: false },
    ];
    if (name === 'rpc_ia_conversacion') return [
      { id: 1, rol: 'usuario', contenido: { texto: '¿Dónde puedo recortar?' }, guardado: false },
      { id: 2, rol: 'asistente', contenido: { tipo: 'respuesta', texto: 'Lo más recortable son las salidas y el delivery (texto de ejemplo).' }, guardado: false },
    ];
    if (name === 'rpc_caja' && caja) return JSON.parse(JSON.stringify(caja));
    if (name.startsWith('rpc_meta') || name.startsWith('rpc_alerta') || name.startsWith('rpc_push_')) return simularMetasAvisos(name, args, params);
    if (name === 'rpc_tarjetas_hoy') return tarjetasHoySim();
    const res = await fetch(`/__fixtures/${ARCHIVO[name]}.json`);
    if (!res.ok) throw new Error(`Sin fixture para ${name}`);
    let data = await res.json();
    const esc = args.p_escenario as string | undefined;
    if (esc && data && !Array.isArray(data) && data[esc]) data = data[esc];
    if (name === 'rpc_caja') {
      caja = data;
      // ?anul=1: un pago confirmado que después se anuló, con su reversa (datos sintéticos)
      if (new URLSearchParams(location.search).get('anul') === '1') {
        const base = { fecha: caja.hoy, moneda: 'ARS', cuenta_id: 100, subcat_id: 28, titulo: 'Transporte', grupo: 'Transporte', contra_cuenta_id: null, contra_monto: null };
        caja.movimientos.unshift(
          { ...base, id: 9902, ts: caja.hoy + 'T11:30:00', monto: -7022, signo: -1, editable: false, reversa: true, anulado_el: null, nota: 'Anulación · MERPAGO VIAJES PRUEBA' },
          { ...base, id: 9901, ts: caja.hoy + 'T11:26:00', monto: 7022, signo: -1, editable: true, reversa: false, anulado_el: caja.hoy, nota: 'MERPAGO VIAJES PRUEBA' });
      }
      return JSON.parse(JSON.stringify(caja));
    }
    if (name === 'rpc_semana') return { ...data, es_actual: !args?.p_fecha, en_curso: false, dias: 7, hay_anterior: true };
    if (name === 'rpc_kpis' && backupDias) data = { ...data, backup: { ...data.backup, dias: Number(backupDias), estado: 'viejo' } };
    return data;
  });
}

// ---- Escrituras simuladas en memoria (solo para probar la pantalla Caja en desarrollo) ----
let caja: any = null;
let sec = 900000;
const borrados = new Map<number, any>();
function simularEscritura(name: string, a: any) {
  if (!caja) throw new Error('Abrí Caja primero');
  const cta = (id: number) => caja.cuentas.find((c: any) => c.id === id);
  const mover = (m: any, k: number) => {
    const c = cta(m.cuenta_id); c.saldo += k * m.signo * m.monto;
    // Fase 24: la cuenta 100 ES la liquidez (su saldo ya es el total); Fondos (102) y Dólares (2) no son liquidez
    if (m.cuenta_id === 100) { caja.liquidez.saldo += k * m.signo * m.monto; caja.liquidez.var_mes += k * m.signo * m.monto; }
    if (m.cuenta_id === 102 && caja.reserva_total != null) caja.reserva_total += k * m.signo * m.monto;
    if (caja.proyeccion && m.cuenta_id === 100) caja.proyeccion.minimo += k * m.signo * m.monto;
  };
  if (name === 'rpc_mov_guardar') {
    const p = a.p;
    if (p.id) { const v = caja.movimientos.find((m: any) => m.id === p.id); if (v) { mover(v, -1); caja.movimientos = caja.movimientos.filter((m: any) => m !== v); } }
    const sub = caja.subcategorias.find((s: any) => s.id === p.subcat_id) || { nombre: 'Transferencia', grupo: 'Transferencia' };
    const m = { id: ++sec, ts: p.fecha + 'T19:12:00', fecha: p.fecha, monto: p.monto, signo: p.tipo === 'ingreso' ? 1 : -1, moneda: cta(p.cuenta_id).moneda,
      cuenta_id: p.cuenta_id, subcat_id: p.tipo === 'transferencia' ? 1 : p.subcat_id, editable: true, nota: p.nota,
      titulo: p.tipo === 'transferencia' ? (p.destino_id === 102 ? 'Apartado' : p.cuenta_id === 102 ? 'Liberado' : 'A ' + cta(p.destino_id).nombre) : sub.nombre, grupo: sub.grupo,
      contra_cuenta_id: p.destino_id ?? null, contra_monto: p.monto_destino ?? null };
    mover(m, 1);
    if (p.tipo === 'transferencia') { mover({ cuenta_id: p.destino_id, signo: 1, monto: p.monto_destino }, 1); }
    caja.movimientos.unshift(m);
    if (p.evid_id) { (m as any)._evid = caja.pendientes.find((x: any) => x.id === p.evid_id); caja.pendientes = caja.pendientes.filter((x: any) => x.id !== p.evid_id); }
    return { ok: true, id: m.id, liquidez: caja.liquidez.saldo };
  }
  if (name === 'rpc_mov_borrar') {
    // como la base: al borrar, la conciliación libera el aviso del banco y vuelve a "a confirmar"
    if (a.p_deshacer) { const m = borrados.get(a.p_id); if (m) { mover(m, 1); if (m.contra_cuenta_id) mover({ cuenta_id: m.contra_cuenta_id, signo: 1, monto: m.contra_monto }, 1); caja.movimientos.unshift(m); if (m._evid) caja.pendientes = caja.pendientes.filter((x: any) => x.id !== m._evid.id); } return { ok: true }; }
    const m = caja.movimientos.find((x: any) => x.id === a.p_id);
    if (m) { mover(m, -1); if (m.contra_cuenta_id) mover({ cuenta_id: m.contra_cuenta_id, signo: 1, monto: m.contra_monto }, -1); borrados.set(m.id, m); caja.movimientos = caja.movimientos.filter((x: any) => x !== m); if (m._evid) caja.pendientes = [m._evid, ...caja.pendientes].sort((x: any, y: any) => (y.fecha + y.ts).localeCompare(x.fecha + x.ts)); }
    return { ok: true };
  }
  if (name === 'rpc_pendiente_descartar') {
    if (!a.p_deshacer) { borrados.set(-a.p_evid_id, caja.pendientes.find((x: any) => x.id === a.p_evid_id)); caja.pendientes = caja.pendientes.filter((x: any) => x.id !== a.p_evid_id); }
    else { const x = borrados.get(-a.p_evid_id); if (x) caja.pendientes.unshift(x); }
    return { ok: true };
  }
  return { ok: true };
}

// ---- Asistente simulado (datos SINTÉTICOS, no son de Tomás) ----
let turno = 0;
export function activarAsistenteFicticio(params: URLSearchParams) {
  const falla = params.get('asis') === 'error';
  setInvestigarImpl(async (p) => {
    await new Promise((r) => setTimeout(r, 300));
    const id = `aaaaaaaa-0000-4000-8000-${String(++secAn).padStart(12, '0')}`;
    analisisSim.set(id, { t0: Date.now(), p });
    ultimoAnalisis = { id, conversacion: p.conversacion };
    return { id, perfil: p.perfil ?? 'moderado', perfil_puntual: !!p.perfil };
  });
  setAsistenteImpl(async (_c, mensaje): Promise<TurnoIA> => {
    await new Promise((r) => setTimeout(r, 400));
    if (falla) throw new Error('Llegaste al máximo de consultas de hoy.');
    turno++;
    const uso = { consultas_hoy: turno, tope_diario: 30, costo_usd: 0.04 };
    // Fase 19: "¿dónde lo pongo?" → propuesta de análisis (o pregunta de plazo si falta)
    if (/aguinaldo|invert|dónde lo pongo|qué hago con|arriesg|si pongo/i.test(mensaje) || /^(1 mes|3 meses|6 meses|1 año o más)$/.test(mensaje)) {
      if (/arriesg/i.test(mensaje)) arriesgar = true;
      if (/2,00 M|2\.000\.000/.test(mensaje)) montoAn = 2_000_000;
      const diasM = mensaje.match(/(\d+) d[ií]as/)?.[1];
      if (diasM) diasAn = Number(diasM);
      const plazo = mensaje.match(/(\d+) mes/)?.[1] ?? (/año/.test(mensaje) ? '12' : diasM ? String(Math.ceil(Number(diasM) / 30)) : null);
      if (!plazo && arriesgar && !plazoAn) return { id: 3, uso, respuesta: { tipo: 'pregunta', texto: '', preguntas: [{ texto: '¿Por cuánto tiempo?', opciones: ['1 mes', '3 meses', '6 meses', '1 año o más'] }] } };
      if (plazo) plazoAn = Number(plazo);
      return { id: 4, uso, respuesta: { tipo: 'analisis', texto: 'Lo investigo con datos de mercado.',
        analisis: { monto: montoAn, plazo_meses: plazoAn || 6, ...(diasAn ? { plazo_dias: diasAn } : {}), ...(arriesgar ? { perfil: 'arriesgado' as const, perfil_cita: 'arriesgar' } : {}) } } };
    }
    if (turno === 1) {
      return { id: 1, uso, respuesta: { tipo: 'pregunta', texto: 'Para proyectarlo bien me faltan dos datos:', preguntas: [
        { texto: '¿Entregás la moto actual?', opciones: ['Sí', 'No'] },
        { texto: '¿Cuándo pagás la primera cuota?', opciones: ['Este mes', 'El mes que viene'] }] } };
    }
    const meses = 39;
    const serie = Array.from({ length: meses }, (_, i) => {
      const d = new Date(2026, 10 + i, 1);
      const mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const base = 1000000 + 60000 * i + (i % 6 === 1 ? 900000 : 0);
      return { mes, min_sin: base, min_con: base - 300000 * Math.min(i, 36) + 250000 * Math.floor(i / 2), dias: i === 4 ? 9 : 0 };
    });
    const min = serie.reduce((b, p) => (p.min_con < b.min_con ? p : b));
    return { id: 2, uso, respuesta: {
      tipo: 'veredicto', veredicto: 'ajustado', titulo: 'Moto nueva en 36 cuotas', chips: ['¿Y en 24 cuotas?', '¿Y si la entrego?'],
      recordar: mensaje.includes('dólares') ? 'No usar los dólares para consumo' : undefined,
      texto: 'Te da, pero en marzo quedás bajo el piso unos días. Si arrancás después del aguinaldo, lo evitás.',
      simulaciones: {
        central: { meses, desde: serie[0].mes, hasta: serie[meses - 1].mes, piso: 200000, minimo_con: min.min_con, mes_minimo_con: min.mes,
          minimo_sin: -265000, mes_minimo_sin: serie[0].mes, dias_bajo_piso: 9, primer_dia_bajo_piso: '2027-03-22', quiebre: null,
          dias_bajo_piso_sin: 3, quiebre_sin: '2026-11-23', desde_fecha_compra: '2026-12-10', minimo_con_desde_compra: min.min_con,
          minimo_sin_desde_compra: 1000000, mes_minimo_con_desde_compra: min.mes, egreso_recurrente_sobre_sueldo_pct: 9.6,
          cierre_con: 2500000, cierre_sin: 4000000, costo_total_escenario: 10800000, egreso_mensual_max_escenario: 300000,
          primer_egreso_sobre_sueldo_pct: 9.6, serie,
          supuestos: { sueldo_regla: 'sigue a la inflación con un aumento cada 3 meses', inflacion_mensual: 0.01657,
            inflacion_fuente: 'BCRA REM octubre 2026 (relevado 28-30/10/2026): mediana', alquiler_regla: 'ICL cada 4 meses; contrato hasta 08/2028, después se asume renovación igual' } },
        conservador: { minimo_con: -400000, mes_minimo_con: '2029-10', dias_bajo_piso: 120, cierre_con: -300000, quiebre: '2029-06-30', minimo_con_desde_compra: -400000, minimo_sin_desde_compra: 100000, dias_bajo_piso_sin: 60 },
        optimista: { minimo_con: 150000, mes_minimo_con: '2027-03', dias_bajo_piso: 3, cierre_con: 9000000, quiebre: null },
      } } };
  });
}

// ---- Metas y avisos simulados (datos sintéticos, en memoria) ----
const HOY = '2026-11-10';
const RES = { fondos_ars: 450000, usd: 100, cotizacion: 1520, cotizacion_tipo: 'oficial compra', cotizacion_fecha: HOY, cotizacion_vieja: false, usd_en_ars: 152000, total: 602000 };
let metasSim: any[] | null = null;
let alertasSim: any[] = [];
let sigMeta = 10;
function iniciarSim(p: URLSearchParams) {
  if (metasSim) return;
  metasSim = p.get('metas') === '0' ? [] : [
    { id: 1, nombre: 'Viaje', objetivo: 1500000, fecha_objetivo: '2027-06-30', pct: 0.7, base_fecha: '2026-09-01', base_avance: 150000, estado: 'activa' },
    { id: 2, nombre: 'Fondo de emergencia', objetivo: 3000000, fecha_objetivo: '2027-12-31', pct: 0.3, base_fecha: '2026-11-10', base_avance: 180600, estado: 'activa' },
  ];
  alertasSim = p.get('avisos') === '0' ? [] : [
    { id: 1, tipo: 'aumento', fecha: '2026-11-06', rubro: 'Servicios', titulo: 'Luz subió 8%', estado: 'nueva', resuelta_en: null,
      detalle: { comercio: 'Luz', monto: 21600, monto_anterior: 20000, variacion_pct: 8, umbral_pct: 4.7 } },
    { id: 2, tipo: 'suscripcion_nueva', fecha: '2026-10-20', rubro: 'Suscripciones', titulo: 'Suscripción nueva: Streaming', estado: 'nueva', resuelta_en: null,
      detalle: { comercio: 'Streaming', monto: 9990, primera_vez: '2026-10-20', cargos: 1 }, no_reconocida: false,
      cargo: { tarjeta: 'Visa de prueba (de otra persona)', fecha: '2026-10-20', monto: 9990.5, descripcion: 'STREAMING SA', cupon: '01234',
               resumen_cierre: '2026-10-23', resumen_vencimiento: '2026-11-04', resumen_estado: 'confirmado' } },
    { id: 3, tipo: 'meta_desvio', fecha: HOY, rubro: 'Metas', titulo: 'Meta Viaje: vas atrasado', estado: 'vista', resuelta_en: null,
      detalle: { meta_id: 1, nombre: 'Viaje', avance: 421400, esperado_hoy: 520000, objetivo: 1500000, fecha_objetivo: '2027-06-30', aporte_reserva_mes: 210000 } },
    { id: 4, tipo: 'duplicado', fecha: '2026-11-02', rubro: 'Tarjeta', titulo: 'Posible cargo duplicado', estado: 'validada', resuelta_en: '2026-11-03T10:00:00Z',
      detalle: { comercio: 'Comercio', monto: 5000, fechas: ['2026-11-01', '2026-11-02'] } },
  ];
  if (p.get('anul') === '1') alertasSim.unshift(
    { id: 7, tipo: 'anulacion', fecha: HOY, rubro: 'Transporte', titulo: 'Pago anulado: ya volvió a tu liquidez', estado: 'nueva', resuelta_en: null,
      detalle: { etapa: 'revertido', monto: 7022, comercio: 'MERPAGO VIAJES PRUEBA', fecha_pago: HOY, fecha_anulacion: HOY, via: 'banco' } },
    { id: 8, tipo: 'anulacion', fecha: HOY, rubro: 'Anulaciones', titulo: 'Se anuló un pago que no habías confirmado', estado: 'nueva', resuelta_en: null,
      detalle: { etapa: 'sin_confirmar', monto: 1500, comercio: 'COMERCIO PRUEBA', fecha_pago: '2026-11-09', fecha_anulacion: '2026-11-09', via: 'banco' } }
  );
  if (p.get('venc') === '1') alertasSim.unshift(
    { id: 5, tipo: 'vencimiento', fecha: HOY, rubro: 'Vencimientos', titulo: 'Gas vence el 13/11', estado: 'nueva', resuelta_en: null,
      detalle: { item: 'gas:1', tipo_pago: 'gas', nombre: 'Gas', vence: '2026-11-13', monto: 16013, etapa: 'pronto' } },
    { id: 6, tipo: 'vencimiento', fecha: HOY, rubro: 'Vencimientos', titulo: 'Tarjeta de prueba: venció el 08/11 y no figura pagado', estado: 'nueva', resuelta_en: null,
      detalle: { item: 'tc:9', tipo_pago: 'tarjeta', nombre: 'Tarjeta de prueba', vence: '2026-11-08', vto_banco: '2026-11-02', monto: 250000, monto_usd: 12.5, etapa: 'vencido' } }
  );
}
function tarjetasHoySim() {
  const t = (id: number, nombre: string, banco: string, cierre: string, paga: string, despues: string, reintegro = false, vto = paga) =>
    ({ id, nombre, banco, cierre, vto_banco: vto, cierre_estado: 'anunciado', paga, dias: Math.round(dias(HOY, paga)), paga_despues_cierre: despues, reintegro });
  return { hoy: HOY, tarjetas: [
    // empate a propósito (mismo pago, distinto cierre), en el orden en que lo manda la base
    t(5, 'MasterCard Banco A (de otra persona)', 'Banco A', '2026-11-17', '2026-12-10', '2027-01-08', true, '2026-12-01'),
    t(4, 'Visa Banco A (extensión)', 'Banco A', HOY, '2026-12-10', '2027-01-08', true, '2026-11-24'),
    t(2, 'AMEX Banco B', 'Banco B', '2026-11-26', '2026-12-09', '2027-01-11'),
    // cierre estimado por el motor (el banco todavía no lo informó)
    { ...t(1, 'Visa Banco B', 'Banco B', '2026-11-26', '2026-12-04', '2027-01-08'), cierre_estado: 'estimado' },
  ] };
}
const dias = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / 86400000;
function calcMeta(m: any, extra = false) {
  const avance = Math.round(m.pct * RES.total);
  const falta = Math.max(m.objetivo - avance, 0);
  const meses = Math.max(dias(HOY, m.fecha_objetivo) / 30.4375, 0);
  const f = Math.min(Math.max(dias(m.base_fecha, HOY) / Math.max(dias(m.base_fecha, m.fecha_objetivo), 1), 0), 1);
  const esperado = Math.round(m.base_avance + (m.objetivo - m.base_avance) * f);
  const llega = m.objetivo < 2500000;
  const estado = avance >= m.objetivo ? 'cumplida' : avance < esperado - 0.1 * m.objetivo ? 'atrasada' : !llega ? 'en_riesgo' : 'en_camino';
  return { id: m.id, nombre: m.nombre, hipotetica: extra, objetivo: m.objetivo, fecha_objetivo: m.fecha_objetivo, pct: m.pct, avance,
    avance_pct: Math.round(1000 * avance / m.objetivo) / 10, falta, meses_restantes: Math.round(meses * 10) / 10,
    necesario_mes: meses >= 0.5 ? Math.round(falta / meses) : null, aporte_reserva_mes: meses >= 0.5 ? Math.round(falta / meses / m.pct) : null,
    esperado_hoy: esperado, desvio: avance - esperado, ritmo_mes: Math.round(m.pct * 120000), fecha_estimada: '2027-09-15',
    proyeccion: { mes: m.fecha_objetivo.slice(0, 7), margen_sobre_piso: llega ? 2400000 : 1800000, necesitas_apartado: m.objetivo + 100000, llega },
    estado, base_fecha: m.base_fecha, creada: m.base_fecha };
}
function estadoMetas() {
  const act = metasSim!.filter((m) => m.estado === 'activa');
  const tot = act.reduce((a, m) => a + m.pct, 0);
  return { hoy: HOY, reserva: RES, ritmo_reserva_mes: 120000, piso: 200000, asignado_pct: tot, libre_pct: Math.max(1 - tot, 0),
    asignado: Math.round(tot * RES.total), libre: Math.round(Math.max(1 - tot, 0) * RES.total),
    valle: { minimo: -230000, fecha: '2026-11-30', asignado_en_pesos: Math.round(tot * RES.fondos_ars), toca_metas: act.length > 0, liberar: 90000, piso: 200000 },
    sugerencia: new URLSearchParams(location.search).get('sug') === '0' ? null : { monto: 180000, minimo: 232000, fecha: '2026-12-17', mes: '2026-12' },
    metas: act.map((m) => calcMeta(m)).sort((a, b) => a.fecha_objetivo.localeCompare(b.fecha_objetivo)),
    historial: Object.fromEntries(act.map((m) => [String(m.id), [
      { fecha: '2026-09-15', avance: Math.round(m.pct * 380000) }, { fecha: '2026-10-15', avance: Math.round(m.pct * 520000) }]])),
    movimientos_reserva: [
      { id: 1, fecha: '2026-11-01', cuenta_id: 102, moneda: 'ARS', monto: 80000, titulo: 'Apartado' },
      { id: 2, fecha: '2026-10-05', cuenta_id: 2, moneda: 'USD', monto: 50, titulo: 'Desde Día a día' }],
    archivadas: metasSim!.filter((m) => m.estado !== 'activa').map((m) => ({ id: m.id, nombre: m.nombre, objetivo: m.objetivo, fecha_objetivo: m.fecha_objetivo, pct: m.pct, estado: m.estado })) };
}
function repartir(fijo: number | null) {
  const act = metasSim!.filter((m) => m.estado === 'activa');
  const f = act.find((m) => m.id === fijo)?.pct ?? 0;
  const otras = act.filter((m) => m.id !== fijo);
  const s = otras.reduce((a, m) => a + m.pct, 0);
  if (s <= 0) { const x = act.find((m) => m.id === fijo); if (x) x.pct = 1; return; }
  otras.forEach((m) => { m.pct = m.pct * (1 - f) / s; m.base_fecha = HOY; m.base_avance = Math.round(m.pct * RES.total); });
}
function simularMetasAvisos(name: string, a: any, params: URLSearchParams) {
  iniciarSim(params);
  if (name === 'rpc_metas') return params.get('lento') ? new Promise((ok) => setTimeout(() => ok(estadoMetas()), 900)) : estadoMetas();
  if (name === 'rpc_meta_simular' || name === 'rpc_meta_guardar') {
    const p = a.p;
    if (!p.nombre?.trim() || !(p.objetivo > 0) || !(p.fecha_objetivo > HOY)) throw new Error('Datos inválidos');
    const otras = metasSim!.filter((m) => m.estado === 'activa' && m.id !== p.id);
    const pct = otras.length ? p.pct : 1;
    if (otras.length && (pct < 0.01 || pct > 0.99)) throw new Error('Elegí un porcentaje entre 1% y 99%');
    if (name === 'rpc_meta_simular') {
      const s = otras.reduce((x, m) => x + m.pct, 0);
      return { meta: calcMeta({ ...p, id: p.id ?? -1, pct, base_fecha: HOY, base_avance: pct * RES.total }, true),
        otras: otras.map((m) => ({ id: m.id, nombre: m.nombre, pct: m.pct * (1 - pct) / s })), reserva: RES };
    }
    let id = p.id;
    if (id) Object.assign(metasSim!.find((m) => m.id === id), { nombre: p.nombre, objetivo: p.objetivo, fecha_objetivo: p.fecha_objetivo, pct, base_fecha: HOY, base_avance: Math.round(pct * RES.total) });
    else { id = ++sigMeta; metasSim!.push({ id, nombre: p.nombre, objetivo: p.objetivo, fecha_objetivo: p.fecha_objetivo, pct, base_fecha: HOY, base_avance: Math.round(pct * RES.total), estado: 'activa' }); }
    repartir(id);
    return { ok: true, id };
  }
  if (name === 'rpc_meta_estado') {
    const m = metasSim!.find((x) => x.id === a.p_id);
    if (a.p_estado === 'archivada') { m.estado = 'archivada'; repartir(null); }
    else { const n = metasSim!.filter((x) => x.estado === 'activa').length; m.estado = 'activa'; m.pct = n ? Math.min(m.pct, 0.99) : 1; repartir(m.id); }
    return { ok: true };
  }
  const nuevas = () => alertasSim.filter((x) => x.estado === 'nueva').length;
  if (name === 'rpc_alertas') return { nuevas: nuevas(), items: JSON.parse(JSON.stringify(alertasSim)) };
  if (name === 'rpc_alerta_marcar') {
    const x = alertasSim.find((y) => y.id === a.p_id);
    if (a.p_estado === 'no_reconocida') { x.estado = 'vista'; x.no_reconocida = true; }
    else { x.estado = a.p_estado; if (a.p_estado === 'validada') x.no_reconocida = false; }
    x.resuelta_en = ['validada', 'descartada'].includes(a.p_estado) ? new Date().toISOString() : null;
    return { ok: true, nuevas: nuevas() };
  }
  if (name === 'rpc_push_estado') return { listo: false, activa: false };
  return { ok: true };
}

// ---- Análisis con investigación simulado (datos SINTÉTICOS, no son de Tomás) ----
let secAn = 0, arriesgar = false, montoAn = 1_000_000, plazoAn = 0, diasAn = 0;
let ultimoAnalisis: { id: string; conversacion: string } | null = null;
const analisisSim = new Map<string, { t0: number; p: any }>();
function analisisEstadoSim(id: string, params: URLSearchParams) {
  const a = analisisSim.get(id);
  if (!a) return null;
  const seg = (Date.now() - a.t0) / 1000;
  const base = { id, conversacion: a.p.conversacion, monto: a.p.monto, plazo_meses: a.p.plazo_meses, plazo_dias: a.p.plazo_dias ?? null, desde: '2026-11-26', perfil: a.p.perfil ?? 'moderado',
    perfil_puntual: !!a.p.perfil, pregunta: a.p.pregunta, mensaje_id: 50, guardado: false, error: null, resultado: null };
  if (seg < 4) return { ...base, estado: 'investigando', paso: Math.min(5, 1 + Math.floor(seg / 0.9)) };
  if (params.get('an') === 'error') return { ...base, estado: 'error', paso: 3, error: 'No pude terminar el análisis.' };
  return { ...base, estado: 'listo', paso: 5, resultado: resultadoSim(a.p, params) };
}
function resultadoSim(p: any, params: URLSearchParams) {
  const k = p.monto / 1_000_000, perfil = p.perfil ?? 'moderado';
  const alt = (id: string, nombre: string, riesgo: string, tasa_txt: string, g: number[], pts: number[], min: number[], extra: Partial<any> = {}) => ({
    id, tipo: id.split('-')[0], nombre, moneda: 'ARS', riesgo, rescate: 'en 1 día hábil', rescate_dias: 1, tasa: { conservador: 0, central: 0, optimista: 0 }, tasa_txt,
    fuente: { nombre: 'ArgentinaDatos', fecha: '2026-11-26' }, verificado: true, riesgos: ['La tasa puede bajar al renovar', 'Si la inflación sube, rinde menos que ella'],
    ganancia: { conservador: g[0] * k, central: g[1] * k, optimista: g[2] * k }, pts_inflacion: { conservador: pts[0], central: pts[1], optimista: pts[2] },
    minimo: { conservador: min[0], central: min[1], optimista: min[2] }, minimo_mes: '2027-02', dias_extra_bajo_piso: 0, perfora: false,
    fuera_de_perfil: false, inmoviliza: false, meta_antes_del_rescate: false,
    serie: ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04', '2027-05'].map((mes, i) => ({ mes, sin: 1380000 + 40000 * i, con: 380000 + 40000 * i + (i === 6 ? 1157000 : 0) })),
    ...extra });
  const perforaPF = p.monto >= 2_000_000;
  const alts = [
    alt('plazo_fijo-0', 'Plazo fijo 30 días', 'bajo', 'TNA 30,00%', [135270, 157370, 168560], [1.4, 3.38, 4.38], perforaPF ? [-700000, -620000, -560000] : [370000, 380000, 390000],
      { rescate: 'cada 30 días', rescate_dias: 30, inmoviliza: true, fija_hasta: '2026-12-26', perfora: perforaPF, dias_extra_bajo_piso: perforaPF ? 12 : 0,
        riesgos: ['La plata queda fija 30 días', 'La tasa puede bajar al renovar', 'Si la inflación sube, rinde menos que ella'] }),
    alt('caucion-1', 'Caución a 7 días', 'bajo', 'TNA 28,50%', [132420, 152260, 166630], [1.15, 2.92, 4.2], [1440000, 1440000, 1450000], { rescate: 'cada 7 días' }),
    alt('money_market-2', 'Money market (Balanz)', 'bajo', 'TNA 27,50%', [126340, 146050, 160330], [0.61, 2.37, 3.64], [1430000, 1440000, 1450000], { rescate: 'en el día' }),
    alt('bono_cer-3', 'Bono CER corto', 'medio', 'CER + 4,00%', [84640, 141730, 152650], [-3.12, 1.98, 2.96], [1420000, 1440000, 1440000]),
    alt('on_usd-4', 'ON en dólares', 'medio', 'TIR 7,00% en USD', [65830, 131070, 199600], [-4.8, 1.03, 7.15], [1410000, 1440000, 1460000],
      { moneda: 'USD', verificado: params.get('an') === 'verif', motivo_no_verificado: params.get('an') === 'verif' ? undefined : 'precio_no_coincide', fuente: { nombre: 'ambito.com', url: 'https://www.ambito.com/' } }),
    alt('cedears-5', 'CEDEARs diversificados', 'alto', 'Retorno esperado 12,00% en USD', [-220000, 120000, 350000], [-25, 3, 26], [1400000, 1440000, 1480000],
      { fuera_de_perfil: perfil !== 'arriesgado', moneda: 'USD' }),
  ];
  const enRanking = alts.filter((a) => !a.perfora && !a.fuera_de_perfil).sort((a, b) => b.ganancia.central - a.ganancia.central);
  return {
    version: 1, generado: '2026-11-26T18:40:00Z', monto: p.monto, plazo_meses: p.plazo_meses, plazo_dias: p.plazo_dias ?? null, desde: '2026-11-26', hasta: '2027-05-26', dias: 181,
    perfil, perfil_puntual: !!p.perfil, piso: 100000,
    inflacion: { mensual: 0.019, periodo: 0.1196, fuente: 'REM BCRA' },
    base: { conservador: { minimo: 1370000, mes: '2027-02' }, central: { minimo: 1380000, mes: '2027-02' }, optimista: { minimo: 1390000, mes: '2027-02' } },
    alternativas: alts, ranking: enRanking.map((a) => a.id), descartadas_piso: alts.filter((a) => a.perfora).map((a) => a.id),
    fuera_perfil: alts.filter((a) => a.fuera_de_perfil).map((a) => a.id),
    contexto: ['El BCRA viene bajando tasas', 'El riesgo país sigue alto'],
    supuestos: ['Inflación: 1,90% mensual (REM BCRA), 11,96% en el plazo', 'Dólar: sube 0,50% / 1,50% / 2,50% mensual según escenario',
      'Tasas que se renuevan: conservador 15% más bajas, optimista 5% más altas'],
    avisos: params.get('an') === 'verif' ? [] : ['data912_caido'],
    fuentes: [{ nombre: 'BCRA', detalle: 'Tasas, inflación y dólar mayorista', fecha: '2026-11-25' }, { nombre: 'ambito.com', url: 'https://www.ambito.com/', detalle: 'Ejemplo' }],
  };
}
