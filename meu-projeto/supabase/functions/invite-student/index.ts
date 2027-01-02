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

function configuredKey(legacyName: string, keySetName: string) {
  const legacyKey = Deno.env.get(legacyName)
  if (legacyKey) return legacyKey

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

async function removePendingStudent(
  adminClient: ReturnType<typeof createClient>,
  studentId: string,
) {
  const { error } = await adminClient
    .from('alunos')
    .delete()
    .eq('id', studentId)

  if (error) console.error('Failed to clean up an incomplete student invitation.', error)
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }
  if (request.method !== 'POST') {
    return respond(405, { error: 'Método não permitido.' })
  }

  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) {
    return respond(401, { error: 'Faça login para enviar um convite.' })
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const publishableKey = configuredKey('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS')
  const serviceKey = configuredKey('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS')
  if (!supabaseUrl || !publishableKey || !serviceKey) {
    console.error('Missing Supabase function configuration.')
    return respond(500, { error: 'O serviço de convites não está configurado.' })
  }

  const accessToken = authorization.slice('Bearer '.length)
  const userClient = createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: authorization } },
  })
  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  let studentId: string | null = null
  let createdStudent = false

  try {
    const { data: userData, error: userError } = await userClient.auth.getUser(accessToken)
    if (userError || !userData.user) {
      return respond(401, { error: 'Sua sessão expirou. Entre novamente.' })
    }

    const { data: profile, error: profileError } = await userClient
      .from('perfis')
      .select('ct_id, role, ativo')
      .eq('id', userData.user.id)
      .maybeSingle()

    if (profileError) throw profileError
    if (!profile || !profile.ativo || !['dono', 'professor'].includes(profile.role)) {
      return respond(403, { error: 'Somente a equipe do CT pode convidar alunos.' })
    }

    let payload: unknown
    try {
      payload = await request.json()
    } catch {
      return respond(400, { error: 'O corpo da solicitação não é um JSON válido.' })
    }

    if (!isRecord(payload)) {
      return respond(400, { error: 'Informe nome, e-mail e modalidade do aluno.' })
    }

    const name = typeof payload.name === 'string' ? payload.name.trim() : ''
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
    const modality = typeof payload.modality === 'string' ? payload.modality.trim() : ''
    const alunoId = typeof payload.aluno_id === 'string' ? payload.aluno_id.trim() : ''
    if (payload.aluno_id !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(alunoId)) {
      return respond(400, { error: 'O identificador do aluno é inválido.' })
    }
    if (!alunoId && (name.length < 2 || name.length > 120)) {
      return respond(400, { error: 'Informe um nome entre 2 e 120 caracteres.' })
    }
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return respond(400, { error: 'Informe um endereço de e-mail válido.' })
    }
    if (!alunoId && !modality) {
      return respond(400, { error: 'Selecione uma modalidade ativa no CT.' })
    }

    const { data: ct, error: ctError } = await userClient
      .from('cts')
      .select('modalidades_ativas, plano, limite_alunos')
      .eq('id', profile.ct_id)
      .single()

    if (ctError) throw ctError
    if (!alunoId && !ct.modalidades_ativas.includes(modality)) {
      return respond(400, { error: 'A modalidade selecionada não está ativa neste CT.' })
    }

    let studentName = name
    if (alunoId) {
      const { data: student, error: studentError } = await userClient
        .from('alunos')
        .select('id, ct_id, nome, modalidade, user_id')
        .eq('id', alunoId)
        .maybeSingle()

      if (studentError) throw studentError
      if (!student || student.ct_id !== profile.ct_id) {
        return respond(404, { error: 'O aluno não foi encontrado neste CT.' })
      }
      if (student.user_id) {
        return respond(409, { error: 'Este aluno já possui uma conta vinculada.' })
      }

      const { data: pendingInvite, error: pendingInviteError } = await adminClient
        .from('convites_alunos')
        .select('token')
        .eq('aluno_id', student.id)
        .is('consumed_at', null)
        .gt('expires_at', new Date().toISOString())
        .limit(1)
        .maybeSingle()

      if (pendingInviteError) throw pendingInviteError
      if (pendingInvite) {
        return respond(409, { error: 'Este aluno já possui um convite pendente.' })
      }
      studentId = student.id
      studentName = student.nome
    } else {
      const { count: currentStudents, error: countError } = await userClient
        .from('alunos')
        .select('id', { count: 'exact', head: true })
        .eq('ct_id', profile.ct_id)
        .eq('status', 'ativo')

      if (countError) throw countError
      if (ct.limite_alunos !== null && (currentStudents ?? 0) >= ct.limite_alunos) {
        return respond(409, {
          error: `O plano ${ct.plano.toUpperCase()} permite até ${ct.limite_alunos} alunos ativos. Convites pendentes também ocupam vaga.`,
        })
      }

      const { data: student, error: studentError } = await userClient
        .from('alunos')
        .insert({
          ct_id: profile.ct_id,
          nome,
          modalidade,
          user_id: null,
        })
        .select('id')
        .single()

      if (studentError) {
        if (studentError.message.includes('APP_COMBATE_LIMIT:')) {
          return respond(409, {
            error: `${studentError.message.split('APP_COMBATE_LIMIT:')[1].trim()} Convites pendentes também ocupam vaga.`,
          })
        }
        throw studentError
      }
      studentId = student.id
      createdStudent = true
    }

    const invitationToken = crypto.randomUUID()
    const { error: inviteRecordError } = await adminClient
      .from('convites_alunos')
      .insert({
        token: invitationToken,
        ct_id: profile.ct_id,
        aluno_id: studentId,
        email,
        nome: studentName,
        criado_por: userData.user.id,
      })

    if (inviteRecordError) throw inviteRecordError

    return respond(200, {
      email,
      student_id: studentId,
      student_name: studentName,
      invitation_recorded: true,
    })
  } catch (error) {
    if (createdStudent && studentId) await removePendingStudent(adminClient, studentId)
    console.error('Student invitation failed.', error)
    return respond(500, { error: 'Não foi possível enviar o convite. Tente novamente.' })
  }
})
