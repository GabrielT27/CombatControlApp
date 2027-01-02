export const TOTEM_KIOSK_PATH = '/totem/quiosque'
export const TOTEM_KIOSK_OWNER_KEY = 'app.combate.totem-kiosk-owner'
export const TOTEM_KIOSK_UNLOCK_KEY = 'app.combate.totem-kiosk-unlock'

export function getTotemKioskOwnerId() {
  return window.localStorage.getItem(TOTEM_KIOSK_OWNER_KEY)
}

export function enableTotemKiosk(ownerId: string) {
  window.localStorage.setItem(TOTEM_KIOSK_OWNER_KEY, ownerId)
}

export function disableTotemKiosk() {
  window.localStorage.removeItem(TOTEM_KIOSK_OWNER_KEY)
  window.sessionStorage.removeItem(TOTEM_KIOSK_UNLOCK_KEY)
}
