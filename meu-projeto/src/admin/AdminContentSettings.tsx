import { useEffect, useState, type FormEvent } from 'react'
import { BellRing, Check, Copy, Pencil, Plus, Save, Settings, Trash2, UserPlus, X } from 'lucide-react'
import { useAuth } from '../auth/AuthProvider'
import { CookiePreferencesButton } from '../components/CookieConsent'
import { getErrorMessage } from '../lib/errors'
import { fetchAllPages } from '../lib/pagination'
import { supabase } from '../lib/supabase'
import { resolveAnnouncementImage } from '../lib/announcementImage'
import type { Database, Json } from '../lib/database.types'
import { CompanyDetails, LegalFooterLinks } from '../pages/LegalPages'
import './AdminContentSettings.css'

type Announcement = Database['public']['Tables']['comunicados']['Row']
type CT = Database['public']['Tables']['cts']['Row']
type Teacher = Pick<Database['public']['Tables']['perfis']['Row'], 'id' | 'nome' | 'role' | 'ativo' | 'created_at'>
type BiometricStudent = Pick<Database['public']['Tables']['alunos']['Row'], 'id' | 'nome'>
type SettingsForm = Pick<
  CT,
  'nome' | 'razao_social' | 'cnpj_cpf' | 'telefone' | 'email_dpo' | 'endereco'
  | 'modalidades_ativas' | 'dias_tolerancia_totem' | 'regras_graduacao'
>
type AnnouncementForm = Pick<Announcement, 'titulo' | 'conteudo' | 'imagem_url' | 'data_evento' | 'fixado'>

const emptyAnnouncement: AnnouncementForm = {
  titulo: '',
  conteudo: '',
  imagem_url: '',
  data_evento: null,
  fixado: false,
}

export function AdminAnnouncementsPage() {
  const { profile } = useAuth()
  const [items, setItems] = useState<Announcement[]>([])
  const [imageUrls, setImageUrls] = useState<Record<string, string | null>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [editor, setEditor] = useState<Announcement | null | undefined>(undefined)

  useEffect(() => {
    let active = true
    async function load() {
      if (!profile?.ct_id) {
        setError('O perfil não está associado a um CT.')
        setLoading(false)
        return
      }
      setLoading(true)
      setError(null)
      const { data, error: loadError } = await fetchAllPages((from, to) => supabase.from('comunicados').select('*')
        .eq('ct_id', profile.ct_id).order('fixado', { ascending: false })
        .order('created_at', { ascending: false }).order('id', { ascending: true })
        .range(from, to))
      if (loadError) {
        if (active) {
          setError(getErrorMessage(loadError))
          setLoading(false)
        }
        return
      }
      const signedImages = await Promise.all(data.map(async (item) => {
        try {
          return [item.id, await resolveAnnouncementImage(item.imagem_url)] as const
        } catch (imageError) {
          if (active) setError(`Imagem do comunicado "${item.titulo}": ${getErrorMessage(imageError)}`)
          return [item.id, null] as const
        }
      }))
      if (active) {
        setItems(data)
        setImageUrls(Object.fromEntries(signedImages))
        setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [profile?.ct_id, refreshKey])

  async function deleteItem(item: Announcement) {
    if (!window.confirm(`Excluir o comunicado “${item.titulo}”?`)) return
    setError(null)
    const { error: deleteError } = await supabase.from('comunicados')
      .delete().eq('id', item.id).eq('ct_id', profile?.ct_id ?? '')
    if (deleteError) setError(getErrorMessage(deleteError))
    else setRefreshKey((key) => key + 1)
  }

  return (
    <div className="admin-content-settings-page">
      <header className="content-settings-heading">
        <div><p className="content-settings-kicker">COMUNICAÇÃO COM ALUNOS</p><h2>Novidades &amp; Comunicados</h2><p>Publique avisos e eventos na área dos alunos.</p></div>
        <button className="content-primary-button" onClick={() => setEditor(null)} type="button"><Plus size={16} /> Novo comunicado</button>
      </header>
      {error && <div className="content-alert" role="alert">{error}</div>}
      {loading ? <div className="content-empty" role="status">Carregando comunicados…</div> : items.length === 0 ? (
        <div className="content-empty"><BellRing size={25} /><strong>Nenhum comunicado publicado</strong><span>Crie um aviso para compartilhar com os alunos do CT.</span><button className="content-secondary-button" onClick={() => setEditor(null)} type="button"><Plus size={15} /> Criar comunicado</button></div>
      ) : (
        <section className="announcement-list">
          {items.map((item) => (
            <article className="announcement-card" key={item.id}>
              {imageUrls[item.id] && <img alt="" src={imageUrls[item.id] ?? undefined} />}
              <div className="announcement-copy">
                <div className="announcement-badges">
                  {item.fixado && <span className="announcement-pinned">FIXADO</span>}
                  {item.data_evento && <time>{new Date(`${item.data_evento}T12:00:00`).toLocaleDateString('pt-BR')}</time>}
                </div>
                <h3>{item.titulo}</h3>
                <p>{item.conteudo}</p>
                <small>Publicado em {new Date(item.created_at).toLocaleDateString('pt-BR')}</small>
              </div>
              <div className="announcement-actions">
                <button aria-label={`Editar ${item.titulo}`} onClick={() => setEditor(item)} title="Editar" type="button"><Pencil size={15} /></button>
                <button aria-label={`Excluir ${item.titulo}`} onClick={() => void deleteItem(item)} title="Excluir" type="button"><Trash2 size={15} /></button>
              </div>
            </article>
          ))}
        </section>
      )}
      {editor !== undefined && (
        <AnnouncementEditor
          announcement={editor}
          ctId={profile?.ct_id ?? ''}
          onClose={() => setEditor(undefined)}
          onSaved={() => { setEditor(undefined); setRefreshKey((key) => key + 1) }}
        />
      )}
    </div>
  )
}

function AnnouncementEditor({
  announcement,
  ctId,
  onClose,
  onSaved,
}: {
  announcement: Announcement | null
  ctId: string
  onClose: () => void
  onSaved: () => void
}) {
  const [form, setForm] = useState<AnnouncementForm>(() => announcement
    ? {
      titulo: announcement.titulo,
      conteudo: announcement.conteudo,
      imagem_url: announcement.imagem_url,
      data_evento: announcement.data_evento,
      fixado: announcement.fixado,
    }
    : emptyAnnouncement)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [imageConsentConfirmed, setImageConsentConfirmed] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (form.imagem_url?.trim() && !imageConsentConfirmed) {
      setError('Confirme que todas as pessoas identificáveis na imagem autorizaram o uso em comunicado.')
      return
    }
    setBusy(true)
    setError(null)
    const payload = {
      ...form,
      ct_id: ctId,
      imagem_url: form.imagem_url?.trim() || null,
      data_evento: form.data_evento || null,
    }
    const result = announcement
      ? await supabase.from('comunicados').update(payload).eq('id', announcement.id).eq('ct_id', ctId)
      : await supabase.from('comunicados').insert(payload)
    if (result.error) {
      setError(getErrorMessage(result.error))
      setBusy(false)
      return
    }
    onSaved()
  }

  return (
    <div className="content-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section aria-labelledby="announcement-editor-title" aria-modal="true" className="content-modal" role="dialog">
        <header><div><p className="content-settings-kicker">COMUNICADOS</p><h3 id="announcement-editor-title">{announcement ? 'Editar comunicado' : 'Novo comunicado'}</h3></div><button aria-label="Fechar" onClick={onClose} type="button"><X size={18} /></button></header>
        <form onSubmit={(event) => void submit(event)}>
          <label>Título<input maxLength={140} onChange={(event) => setForm({ ...form, titulo: event.target.value })} required value={form.titulo} /></label>
          <label>Conteúdo<textarea maxLength={5000} onChange={(event) => setForm({ ...form, conteudo: event.target.value })} required rows={6} value={form.conteudo} /></label>
          <label>Imagem (URL ou arquivo privado)<input onChange={(event) => setForm({ ...form, imagem_url: event.target.value })} placeholder="https:// ou caminho da foto no CT" type="text" value={form.imagem_url ?? ''} /></label>
          {form.imagem_url?.trim() && (
            <label className="content-checkbox">
              <input
                checked={imageConsentConfirmed}
                onChange={(event) => setImageConsentConfirmed(event.target.checked)}
                type="checkbox"
              />
              Confirmo que todas as pessoas identificáveis nesta imagem autorizaram sua publicação no comunicado.
            </label>
          )}
          <label>Data do evento<input onChange={(event) => setForm({ ...form, data_evento: event.target.value || null })} type="date" value={form.data_evento ?? ''} /></label>
          <label className="content-checkbox"><input checked={form.fixado} onChange={(event) => setForm({ ...form, fixado: event.target.checked })} type="checkbox" /> Fixar comunicado no topo</label>
          {error && <p className="content-alert" role="alert">{error}</p>}
          <footer><button className="content-secondary-button" onClick={onClose} type="button">Cancelar</button><button className="content-primary-button" disabled={busy} type="submit">{busy ? 'Salvando…' : 'Salvar comunicado'}</button></footer>
        </form>
      </section>
    </div>
  )
}

export function AdminSettingsPage() {
  const { profile } = useAuth()
  const [settings, setSettings] = useState<SettingsForm | null>(null)
  const [teachers, setTeachers] = useState<Teacher[]>([])
  const [biometricStudents, setBiometricStudents] = useState<BiometricStudent[]>([])
  const [selectedBiometricStudent, setSelectedBiometricStudent] = useState('')
  const [revokingBiometric, setRevokingBiometric] = useState(false)
  const [rulesText, setRulesText] = useState('{}')
  const [modalitiesText, setModalitiesText] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [refreshKey, setRefreshKey] = useState(0)
  const [showInvite, setShowInvite] = useState(false)
  const [activationLink, setActivationLink] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      if (!profile?.ct_id) {
        setError('O perfil não está associado a um CT.')
        setLoading(false)
        return
      }
      setLoading(true)
      setError(null)
      const [ctResult, teacherResult, biometricResult] = await Promise.all([
        supabase.from('cts').select(
          'nome, razao_social, cnpj_cpf, telefone, email_dpo, endereco, modalidades_ativas, dias_tolerancia_totem, regras_graduacao',
        ).eq('id', profile.ct_id).single(),
        fetchAllPages((from, to) => supabase.from('perfis').select('id, nome, role, ativo, created_at')
          .eq('ct_id', profile.ct_id).in('role', ['dono', 'professor']).order('nome')
          .order('id', { ascending: true }).range(from, to)),
        fetchAllPages((from, to) => supabase.from('alunos').select('id, nome')
          .eq('ct_id', profile.ct_id).eq('consentimento_biometria', true).order('nome')
          .order('id', { ascending: true }).range(from, to)),
      ])
      if (active) {
        if (ctResult.error) setError(getErrorMessage(ctResult.error))
        else {
          setSettings(ctResult.data)
          setRulesText(JSON.stringify(ctResult.data.regras_graduacao, null, 2))
          setModalitiesText(ctResult.data.modalidades_ativas.join('\n'))
        }
        if (teacherResult.error && !ctResult.error) setError(getErrorMessage(teacherResult.error))
        else if (!teacherResult.error) setTeachers(teacherResult.data)
        if (biometricResult.error && !ctResult.error) setError(getErrorMessage(biometricResult.error))
        else if (!biometricResult.error) {
          setBiometricStudents(biometricResult.data)
          setSelectedBiometricStudent((current) => (
            biometricResult.data.some((student) => student.id === current)
              ? current
              : biometricResult.data[0]?.id ?? ''
          ))
        }
        setLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [profile?.ct_id, refreshKey])

  function update<K extends keyof SettingsForm>(key: K, value: SettingsForm[K]) {
    setSettings((current) => current ? { ...current, [key]: value } : current)
  }

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!profile?.ct_id || !settings) return
    let rules: Json
    try {
      rules = JSON.parse(rulesText) as Json
      if (!rules || typeof rules !== 'object' || Array.isArray(rules)) throw new Error('O JSON deve ser um objeto por modalidade.')
    } catch (parseError) {
      setError(parseError instanceof Error ? parseError.message : 'Formato das regras inválido.')
      return
    }
    const modalities = [...new Set(modalitiesText.split(/[\n,]/).map((item) => item.trim()).filter(Boolean))]
    if (modalities.length === 0) {
      setError('Cadastre ao menos uma modalidade ativa.')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    const { error: saveError } = await supabase.from('cts').update({
      ...settings,
      modalidades_ativas: modalities,
      regras_graduacao: rules,
    }).eq('id', profile.ct_id)
    if (saveError) setError(getErrorMessage(saveError))
    else {
      setNotice('Configurações salvas.')
      setRefreshKey((key) => key + 1)
    }
    setBusy(false)
  }

  async function copyInviteLink() {
    if (!activationLink) return
    try {
      await navigator.clipboard.writeText(activationLink)
      setCopied(true)
      setError(null)
    } catch (copyError) {
      setError(`Não foi possível copiar o link automaticamente: ${getErrorMessage(copyError)}`)
    }
  }

  async function setTeacherActive(teacher: Teacher) {
    const active = !teacher.ativo
    const action = active ? 'reativar' : 'desativar'
    if (!window.confirm(`Deseja ${action} o professor ${teacher.nome}?`)) return

    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const { error: updateError } = await supabase.rpc('set_ct_teacher_active', {
        p_teacher_id: teacher.id,
        p_ativo: active,
      })
      if (updateError) throw updateError
      setNotice(`Professor ${teacher.nome} ${active ? 'reativado' : 'desativado'}.`)
      setTeachers((current) => current.map((item) => (
        item.id === teacher.id ? { ...item, ativo: active } : item
      )))
    } catch (updateError) {
      setError(getErrorMessage(updateError))
    } finally {
      setBusy(false)
    }
  }

  async function revokeStudentBiometric() {
    const student = biometricStudents.find((item) => item.id === selectedBiometricStudent)
    if (!profile?.ct_id || !student) return
    if (!window.confirm(`Revogar o consentimento biométrico e excluir o vetor facial de ${student.nome}?`)) return
    setRevokingBiometric(true)
    setError(null)
    setNotice(null)
    try {
      const { data, error: revokeError } = await supabase.from('alunos').update({
        face_embedding: null,
        consentimento_biometria: false,
        consentimento_biometria_em: null,
      }).eq('ct_id', profile.ct_id).eq('id', student.id)
        .eq('consentimento_biometria', true).select('id')
      if (revokeError) throw revokeError
      if (data.length === 0) throw new Error('O consentimento já foi revogado ou o cadastro não está disponível.')
      setNotice(`Consentimento biométrico de ${student.nome} revogado; vetor facial removido.`)
      setRefreshKey((key) => key + 1)
    } catch (revokeError) {
      setError(getErrorMessage(revokeError))
    } finally {
      setRevokingBiometric(false)
    }
  }

  if (loading || !settings) return <div className="admin-content-settings-page"><div className="content-empty" role="status">Carregando configurações…</div></div>

  return (
    <div className="admin-content-settings-page">
      <header className="content-settings-heading">
        <div><p className="content-settings-kicker">GESTÃO DO CT</p><h2>Configurações</h2><p>Dados do centro, modalidades e equipe.</p></div>
        <Settings size={20} />
      </header>
      {error && <div className="content-alert" role="alert">{error}</div>}
      {notice && <div className="content-notice" role="status">{notice}</div>}
      {profile?.role !== 'dono' && <p className="content-permission-note">Apenas o dono do CT pode alterar estas configurações ou convidar professores.</p>}

      <form className="ct-settings-card" onSubmit={(event) => void saveSettings(event)}>
        <header><div><p className="content-settings-kicker">IDENTIFICAÇÃO</p><h3>Dados do centro de treinamento</h3></div><Save size={17} /></header>
        <div className="ct-settings-grid">
          <label>Nome do CT<input disabled={profile?.role !== 'dono'} maxLength={140} onChange={(event) => update('nome', event.target.value)} required value={settings.nome} /></label>
          <label>Razão social<input disabled={profile?.role !== 'dono'} onChange={(event) => update('razao_social', event.target.value || null)} value={settings.razao_social ?? ''} /></label>
          <label>CNPJ / CPF<input disabled={profile?.role !== 'dono'} onChange={(event) => update('cnpj_cpf', event.target.value || null)} value={settings.cnpj_cpf ?? ''} /></label>
          <label>Telefone<input disabled={profile?.role !== 'dono'} onChange={(event) => update('telefone', event.target.value || null)} value={settings.telefone ?? ''} /></label>
          <label>E-mail DPO<input disabled={profile?.role !== 'dono'} onChange={(event) => update('email_dpo', event.target.value || null)} type="email" value={settings.email_dpo ?? ''} /></label>
          <label>Endereço<input disabled={profile?.role !== 'dono'} onChange={(event) => update('endereco', event.target.value || null)} value={settings.endereco ?? ''} /></label>
          <label>Dias de tolerância do totem<input disabled={profile?.role !== 'dono'} max="90" min="0" onChange={(event) => update('dias_tolerancia_totem', Number(event.target.value))} type="number" value={settings.dias_tolerancia_totem} /></label>
          <label>Modalidades ativas <small>Uma por linha (ou separadas por vírgula)</small><textarea disabled={profile?.role !== 'dono'} onChange={(event) => setModalitiesText(event.target.value)} rows={4} value={modalitiesText} /></label>
          <label className="ct-settings-rules">Regras de graduação (JSON)<small>Configure a sequência de faixas por modalidade.</small><textarea disabled={profile?.role !== 'dono'} onChange={(event) => setRulesText(event.target.value)} spellCheck={false} rows={10} value={rulesText} /></label>
        </div>
        {profile?.role === 'dono' && <footer><button className="content-primary-button" disabled={busy} type="submit">{busy ? 'Salvando…' : 'Salvar configurações'}</button></footer>}
      </form>

      <section aria-labelledby="company-transparency-title" className="ct-settings-card">
        <header><div><p className="content-settings-kicker">TRANSPARÊNCIA</p><h3 id="company-transparency-title">Identificação do controlador</h3></div></header>
        <CompanyDetails values={settings} />
      </section>

      <section aria-labelledby="biometric-revocation-title" className="ct-settings-card">
        <header><div><p className="content-settings-kicker">PRIVACIDADE</p><h3 id="biometric-revocation-title">Consentimentos biométricos</h3></div></header>
        <p>Revogue a autorização individualmente. A ação exclui o vetor facial e o registro de consentimento do aluno selecionado.</p>
        {biometricStudents.length > 0 ? (
          <div className="biometric-revocation-controls">
            <label>
              Aluno com consentimento ativo
              <select
                aria-label="Selecionar aluno para revogar biometria facial"
                onChange={(event) => setSelectedBiometricStudent(event.target.value)}
                value={selectedBiometricStudent}
              >
                {biometricStudents.map((student) => (
                  <option key={student.id} value={student.id}>{student.nome}</option>
                ))}
              </select>
            </label>
            <button
              className="content-primary-button"
              disabled={revokingBiometric || !selectedBiometricStudent}
              onClick={() => void revokeStudentBiometric()}
              type="button"
            >
              {revokingBiometric ? 'Revogando…' : 'Revogar Biometria Facial'}
            </button>
          </div>
        ) : <p>Nenhum aluno possui consentimento biométrico ativo.</p>}
      </section>

      <section className="ct-settings-card">
        <header><div><p className="content-settings-kicker">EQUIPE DO CT</p><h3>Professores</h3></div>{profile?.role === 'dono' && <button className="content-primary-button" onClick={() => { setActivationLink(null); setShowInvite(true) }} type="button"><UserPlus size={15} /> Convidar professor</button>}</header>
        {teachers.length === 0 ? <p className="content-list-empty">Nenhum professor cadastrado.</p> : (
          <ul className="teacher-list">{teachers.map((teacher) => (
            <li key={teacher.id}>
              <span className="teacher-avatar">{teacher.nome.slice(0, 1).toUpperCase()}</span>
              <strong>{teacher.nome}</strong>
              <span className={`teacher-role role-${teacher.role}`}>{teacher.role === 'dono' ? 'Dono' : 'Professor'}</span>
              {teacher.role === 'professor' && !teacher.ativo && <span className="teacher-inactive">Desativado</span>}
              <small>{new Date(teacher.created_at).toLocaleDateString('pt-BR')}</small>
              {profile?.role === 'dono' && teacher.role === 'professor' && (
                <button
                  className="teacher-access-button"
                  disabled={busy}
                  onClick={() => void setTeacherActive(teacher)}
                  type="button"
                >
                  {teacher.ativo ? 'Desativar' : 'Reativar'}
                </button>
              )}
            </li>
          ))}</ul>
        )}
      </section>

      {showInvite && (
        <TeacherInviteModal
          activationLink={activationLink}
          copied={copied}
          onClose={() => setShowInvite(false)}
          onCopy={() => void copyInviteLink()}
          onError={setError}
          onInvited={(link) => { setActivationLink(link); setCopied(false); setRefreshKey((key) => key + 1) }}
        />
      )}
      <section aria-label="Informações legais e cookies" className="ct-settings-card legal-settings-links">
        <h3>Privacidade e conformidade</h3>
        <LegalFooterLinks />
        <CookiePreferencesButton />
      </section>
    </div>
  )
}

function TeacherInviteModal({
  activationLink,
  copied,
  onClose,
  onCopy,
  onError,
  onInvited,
}: {
  activationLink: string | null
  copied: boolean
  onClose: () => void
  onCopy: () => void
  onError: (message: string | null) => void
  onInvited: (link: string) => void
}) {
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    onError(null)
    try {
      const { data, error: invokeError } = await supabase.functions.invoke<{
        activation_link?: string
        error?: string
      }>('invite-staff', { body: { name: name.trim(), email: email.trim() } })
      if (invokeError) {
        const context = 'context' in invokeError ? invokeError.context : null
        if (context instanceof Response) {
          const response = await context.json() as { error?: unknown }
          if (typeof response.error === 'string') throw new Error(response.error)
        }
        throw invokeError
      }
      if (data?.error) throw new Error(data.error)
      if (!data?.activation_link) throw new Error('O servidor não retornou o link de ativação.')
      onInvited(data.activation_link)
    } catch (inviteError) {
      setError(getErrorMessage(inviteError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="content-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section aria-labelledby="teacher-invite-title" aria-modal="true" className="content-modal" role="dialog">
        <header><div><p className="content-settings-kicker">EQUIPE DO CT</p><h3 id="teacher-invite-title">Convidar professor</h3></div><button aria-label="Fechar" onClick={onClose} type="button"><X size={18} /></button></header>
        {activationLink ? (
          <div className="teacher-invite-result">
            <p className="content-notice"><Check size={14} /> Convite criado. Compartilhe o link com o professor para ativar o acesso.</p>
            <textarea readOnly value={activationLink} />
            <button className="content-primary-button" onClick={onCopy} type="button"><Copy size={15} />{copied ? 'Link copiado' : 'Copiar link'}</button>
          </div>
        ) : (
          <form onSubmit={(event) => void submit(event)}>
            <label>Nome do professor<input autoComplete="name" maxLength={120} onChange={(event) => setName(event.target.value)} required value={name} /></label>
            <label>E-mail<input autoComplete="email" onChange={(event) => setEmail(event.target.value)} required type="email" value={email} /></label>
            <p className="teacher-invite-help">O convite gera um link de ativação para compartilhar. Ele será vinculado a este CT como professor.</p>
            {error && <p className="content-alert" role="alert">{error}</p>}
            <footer><button className="content-secondary-button" onClick={onClose} type="button">Cancelar</button><button className="content-primary-button" disabled={busy} type="submit">{busy ? 'Gerando convite…' : 'Gerar convite'}</button></footer>
          </form>
        )}
      </section>
    </div>
  )
}
