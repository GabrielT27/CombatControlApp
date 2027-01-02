import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function respond(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function keyFromEnvironment(legacyName: string, keySetName: string) {
  const legacy = Deno.env.get(legacyName)
  if (legacy) return legacy
  const keySet = Deno.env.get(keySetName)
  if (!keySet) return null
  try {
    const parsed = JSON.parse(keySet) as Record<string, string>
    return parsed.default ?? Object.values(parsed)[0] ?? null
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return respond(405, { error: 'Método não permitido.' })

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return respond(401, { error: 'Faça login para convidar um professor.' })
  }

  const url = Deno.env.get('SUPABASE_URL')
  const publicKey = keyFromEnvironment('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS')
  const serviceKey = keyFromEnvironment('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS')
  const appUrl = Deno.env.get('APP_URL')
  if (!url || !publicKey || !serviceKey || !appUrl) {
    console.error('Missing Supabase or APP_URL function configuration.')
    return respond(500, { error: 'O serviço de convites não está configurado.' })
  }

  const token = authorization.slice('Bearer '.length)
  const userClient = createClient(url, publicKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: authorization } },
  })
  const adminClient = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  let invitationToken: string | null = null
  try {
    const { data: userData, error: userError } = await userClient.auth.getUser(token)
    if (userError || !userData.user) return respond(401, { error: 'Sua sessão expirou. Entre novamente.' })

    const { data: owner, error: ownerError } = await userClient.from('perfis')
      .select('ct_id, role, ativo').eq('id', userData.user.id).maybeSingle()
    if (ownerError) throw ownerError
    if (!owner || owner.role !== 'dono' || !owner.ativo) {
      return respond(403, { error: 'Somente o dono do CT pode convidar professores.' })
    }

    let payload: unknown
    try {
      payload = await request.json()
    } catch {
      return respond(400, { error: 'O corpo da solicitação não é um JSON válido.' })
    }
    if (!isRecord(payload)) return respond(400, { error: 'Informe o nome e o e-mail do professor.' })

    const name = typeof payload.name === 'string' ? payload.name.trim() : ''
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
    if (name.length < 2 || name.length > 120) {
      return respond(400, { error: 'Informe um nome entre 2 e 120 caracteres.' })
    }
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return respond(400, { error: 'Informe um endereço de e-mail válido.' })
    }

    const { data: ct, error: ctError } = await userClient.from('cts')
      .select('limite_professores, plano').eq('id', owner.ct_id).single()
    if (ctError) throw ctError
    const { count, error: countError } = await userClient.from('perfis')
      .select('id', { count: 'exact', head: true })
      .eq('ct_id', owner.ct_id)
      .eq('role', 'professor')
      .eq('ativo', true)
    if (countError) throw countError
    if (ct.limite_professores !== null && (count ?? 0) >= ct.limite_professores) {
      return respond(409, {
        error: `O plano ${ct.plano.toUpperCase()} permite até ${ct.limite_professores} professores.`,
      })
    }

    invitationToken = crypto.randomUUID()
    const { error: inviteRecordError } = await adminClient.from('convites_professores').insert({
      token: invitationToken,
      ct_id: owner.ct_id,
      email,
      nome: name,
      criado_por: userData.user.id,
    })
    if (inviteRecordError) throw inviteRecordError

    const redirectTo = new URL('/convite/aceitar', appUrl).toString()
    const { data: linkData, error: linkError } = await adminClient.auth.admin.generateLink({
      type: 'invite',
      email,
      options: {
        data: { nome: name, combat_staff_invite_token: invitationToken },
        redirectTo,
      },
    })
    if (linkError) {
      await adminClient.from('convites_professores')
        .delete().eq('token', invitationToken).eq('ct_id', owner.ct_id)
      const alreadyExists = /already|registered|exists/i.test(linkError.message)
      return respond(alreadyExists ? 409 : 400, { error: linkError.message })
    }
    const activationLink = linkData.properties?.action_link
    if (!activationLink) throw new Error('Supabase não retornou o link de ativação.')

    return respond(200, {
      email,
      activation_link: activationLink,
    })
  } catch (error) {
    if (invitationToken) {
      const { error: cleanupError } = await adminClient.from('convites_professores')
        .delete().eq('token', invitationToken)
      if (cleanupError) console.error('Failed to clean up an incomplete staff invitation.', cleanupError)
    }
    console.error('Staff invitation failed.', error)
    return respond(500, { error: 'Não foi possível gerar o convite do professor.' })
  }
})
