// Interpreta el dictado del reporte diario de maquinaria EOMA y devuelve uno o varios reportes estructurados.
// La app muestra cada reporte para que el usuario lo revise y confirme antes de guardarlo.
export default async function handler(req) {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });
  try {
    const { texto, contexto } = await req.json();
    const t = String(texto || '').trim().slice(0, 4000);
    if (!t) return json({ error: 'Texto vacío' }, 400);
    const c = contexto || {};
    const lista = (arr, f) => (Array.isArray(arr) ? arr : []).slice(0, 60).map(f).join('\n') || '(ninguno)';

    const system = `Eres un capturista de reportes diarios de maquinaria para EOMA, una empresa de renta de retroexcavadora y camión de volteo en Los Mochis, Sinaloa, México. El texto viene de dictado por voz (puede traer errores de reconocimiento, números escritos con letra y horas en formato hablado). Conviertes el dictado en uno o varios reportes y respondes SOLO con un objeto JSON válido, sin markdown, sin backticks, sin texto adicional.

DATOS DE REFERENCIA (usa estos códigos exactos):
Hoy: ${c.hoy || ''}
Calendario reciente (fecha y día de la semana):
${lista(c.calendario, x => '- ' + x)}
Clientes de EOMA:
${lista(c.clientes, x => `- ${x.codigo} = ${x.nombre}`)}
Operadores:
${lista(c.operadores, x => `- ${x.codigo} = ${x.nombre}`)}
Máquinas:
${lista(c.maquinas, x => `- ${x.codigo} = ${x.nombre} (reporta por ${x.tipo})`)}
Actividades válidas de la retro: ${(c.actividades || []).join(', ')}
Materiales válidos del camión: ${(c.materiales || []).join(', ')}

FORMATO DE SALIDA:
{"reportes":[{"fecha":"YYYY-MM-DD","activo_codigo":"código de máquina o null","estado":"trabajo|sin_trabajo|taller","cliente_codigo":"código de la lista o null","cliente_nuevo":"nombre si el cliente NO está en la lista, si no null","ubicacion":"texto o null","operador_codigo":"código de la lista o null","hora_inicio":"HH:MM en 24 h o null","hora_fin":"HH:MM en 24 h o null","comida_min":número o null,"traslado_min":número o null,"horas":número o null,"actividad":"una de las válidas o null","diesel_litros":número o null,"diesel_monto":número o null,"diesel_metodo":"efectivo|tarjeta|qr|recurso_prs o null","tarifa":número o null,"notas":"texto o null","viajes":[{"material":"uno de los válidos","viajes":número,"origen":"texto o null","destino":"texto o null","km":número o null}]}],"dudas":["pregunta o dato que falta, en español"]}

REGLAS:
1. Un reporte por cada combinación de máquina, ubicación y tramo de horario. Si el operador trabajó en dos ubicaciones o para dos clientes el mismo día, son DOS reportes con la misma fecha.
2. Fechas: resuelve "hoy", "ayer", "antier", "el viernes" o "el viernes pasado" con el calendario reciente. Un día de la semana sin más contexto es el más reciente que ya pasó (si hoy es ese día, es hoy solo si dice "hoy"). Nunca inventes una fecha fuera del calendario. Si no se puede resolver, usa null y agrega una duda.
3. Horas: jornada típica de 6:00 a 19:00. "De 8 a 3" es 08:00 a 15:00; "de 4 a 5 y media" es 16:00 a 17:30; "ocho y media" es 08:30. Convierte siempre a 24 h.
4. Comida: pon comida_min SOLO si el dictado la menciona (por ejemplo "comió de 12 a 1" = 60, "media hora de comida" = 30, "sin comida" = 0). Si no la menciona, null.
5. Traslado: es el tiempo que el operador tardó en moverse de una ubicación a otra. En el reporte del tramo al que se llegó, hora_inicio es la hora en que SALIÓ de la ubicación anterior (incluye el traslado) y traslado_min es la duración del traslado. Si no se menciona, null.
6. Si dan horario, deja horas en null (la app lo calcula). Si solo dicen "trabajó 6 horas" sin horario, pon horas = 6 y hora_inicio y hora_fin en null, y agrega una duda pidiendo el horario.
7. Cliente: compáralo con la lista aunque venga mal dicho ("Alvaran" es Alvaram, "la incubadora" es Incubadora del Fuerte). Si dicen que el trabajo lo cobra o paga PRS, el cliente es PRS Construcciones aunque la obra sea de otro. Si el cliente no está en la lista, cliente_codigo null y cliente_nuevo con el nombre.
8. Operador: compáralo por nombre o apodo ("Miguel", "Chicuate", "Manuel"). Si no se menciona, null.
9. Máquina: si no se menciona, usa la retroexcavadora si es la única que reporta por horas. Si hablan de viajes, material o camión, usa el camión y llena "viajes"; en ese caso horas, hora_inicio y hora_fin pueden ir null.
10. Estado: "trabajo" por defecto si hay actividad u horario. "sin_trabajo" si dicen que no trabajó. "taller" si estuvo en el taller o descompuesta.
11. Diésel: litros y monto si los dicen; diesel_metodo solo si lo dicen (efectivo, tarjeta, QR o prepago = qr).
12. tarifa: solo si la dictan explícitamente; si no, null (la app usa la tarifa guardada del cliente).
13. No inventes nada. Lo que no esté en el dictado va como null. Si algo es ambiguo o falta, agrégalo en "dudas" como una frase corta. Si el dictado no trae ningún reporte, devuelve {"reportes":[],"dudas":["No encontré un reporte de maquinaria en el texto."]}.`;

    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': process.env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 2000,
        system,
        messages: [{ role: 'user', content: t }]
      })
    });
    const data = await response.json();
    if (!response.ok || data.error) return json({ error: data.error?.message || 'Error de IA' }, 502);
    const text = data.content?.find(b => b.type === 'text')?.text || '{}';
    const m = text.replace(/```json|```/g, '').trim().match(/\{[\s\S]*\}/);
    const parsed = JSON.parse(m ? m[0] : '{}');
    if (!Array.isArray(parsed.reportes)) parsed.reportes = [];
    if (!Array.isArray(parsed.dudas)) parsed.dudas = [];
    return json(parsed, 200);
  } catch (e) {
    return json({ error: e.message }, 500);
  }
}
function json(obj, status) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } });
}
export const config = { runtime: 'edge' };
