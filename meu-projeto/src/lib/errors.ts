const genericErrorMessage = 'Não foi possível concluir a operação.'

export function getErrorMessage(error: unknown, fallback = genericErrorMessage): string {
  const errorObject = typeof error === 'object' && error !== null ? error : null
  const code = errorObject && 'code' in errorObject && typeof errorObject.code === 'string'
    ? errorObject.code.toUpperCase()
    : ''
  const message = errorObject && 'message' in errorObject && typeof errorObject.message === 'string'
    ? errorObject.message
    : ''
  const normalized = `${code} ${message}`.toLowerCase()

  if (code === 'APP_COMBATE_LIMIT' || normalized.includes('app_combate_limit')) {
    return 'O limite do plano atual foi atingido. Consulte Configurações para ver as opções disponíveis.'
  }
  if (normalized.includes('facial biometrics are not enabled')) {
    return 'O reconhecimento facial não está habilitado no plano deste CT. Consulte Configurações para verificar os recursos do plano.'
  }
  if (
    code === '42501'
    || normalized.includes('permission denied')
    || normalized.includes('not authorized')
    || normalized.includes('unauthorized')
    || normalized.includes('forbidden')
    || normalized.includes('row-level security')
    || normalized.includes('insufficient privilege')
  ) {
    return 'Você não tem permissão para realizar esta ação.'
  }
  if (
    code === '23505'
    || normalized.includes('duplicate key')
    || normalized.includes('unique constraint')
  ) {
    return 'Este registro já existe.'
  }
  if (
    code === 'FETCH_ERROR'
    || code === 'NETWORK_ERROR'
    || normalized.includes('failed to fetch')
    || normalized.includes('fetch failed')
    || normalized.includes('network')
    || normalized.includes('failed to send a request')
    || normalized.includes('load failed')
    || normalized.includes('connection refused')
    || normalized.includes('connection reset')
  ) {
    return 'Falha de conexão. Verifique sua internet e tente novamente.'
  }

  if (error instanceof Error && message.trim()) return message
  return fallback
}
