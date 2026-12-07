'use server'

import * as z from 'zod'
import { requireUsuario, puedeConsultar } from '@/lib/dal'
import { createAdmin } from '@/lib/supabase/admin'
import { registrarError } from '@/lib/registro-error'
import { CamposBorrador, type DatosBorrador } from '@/lib/borrador-resena'

const Entrada = z.object({ personaId: z.number().int().positive().nullable(), version: z.uuid().nullable(),
  datos: CamposBorrador.nullable() }).strict()

export async function guardarBorradorResena(input: { personaId: number | null; version: string | null; datos: DatosBorrador | null }) {
  const usuario = await requireUsuario('/resenas/nueva')
  const parsed = Entrada.safeParse(input)
  if (!usuario.activo || !parsed.success) return { error: 'No pudimos guardar el borrador. Revise su cuenta y los campos.' }
  if (input.personaId && !(await puedeConsultar(usuario))) return { error: 'Su permiso cambió. Revise su perfil antes de continuar.' }
  try {
    const db = createAdmin({ requestTimeoutMs: 8000 })
    if (!db) throw new Error('Draft storage unavailable')
    const { data, error } = await db.rpc('guardar_borrador_resena', { p_autor_id: usuario.id,
      p_persona_id: parsed.data.personaId, p_version: parsed.data.version, p_datos: parsed.data.datos })
    if (error) throw error
    const fila = data?.[0]
    if (!fila?.guardado) return { conflicto: true, error: 'Este borrador cambió en otra pestaña o dispositivo. Copie sus cambios y vuelva a cargar la página para revisar la versión guardada.' }
    return { version: fila.version as string }
  } catch (error) {
    registrarError('review_draft_save_error', error)
    return { error: 'No pudimos guardar el borrador. Sus datos siguen en esta página. Intente guardar de nuevo antes de salir.' }
  }
}

const EntradaDescarte = z.object({ personaId: z.number().int().positive().nullable() }).strict()

/** Explicit discard: clears whatever version is stored, so a stale tab or a stuck draft can always start over. */
export async function descartarBorradorResena(input: { personaId: number | null }) {
  const usuario = await requireUsuario('/resenas/nueva')
  const parsed = EntradaDescarte.safeParse(input)
  if (!usuario.activo || !parsed.success) return { error: 'No pudimos descartar el borrador. Revise su cuenta e intente de nuevo.' }
  if (parsed.data.personaId && !(await puedeConsultar(usuario))) return { error: 'Su permiso cambió. Revise su perfil antes de continuar.' }
  try {
    const db = createAdmin({ requestTimeoutMs: 8000 })
    if (!db) throw new Error('Draft storage unavailable')
    const clave = { p_autor_id: usuario.id, p_persona_id: parsed.data.personaId }
    const { data: actual, error: errorLectura } = await db.rpc('leer_borrador_resena', clave)
    if (errorLectura) throw errorLectura
    const { data, error } = await db.rpc('guardar_borrador_resena', { ...clave,
      p_version: actual?.[0]?.version ?? null, p_datos: null })
    if (error) throw error
    const fila = data?.[0]
    if (!fila?.guardado) return { error: 'El borrador cambió mientras lo descartábamos. Intente de nuevo.' }
    return { version: fila.version as string }
  } catch (error) {
    registrarError('review_draft_discard_error', error)
    return { error: 'No pudimos descartar el borrador. Intente de nuevo.' }
  }
}
