// Helpers for reading, saving, and resizing the user's profile picture and display name.

export const USER_NAME_KEY = 'hisaab_user_name'
export const USER_AVATAR_KEY = 'hisaab_user_avatar'
export const DEFAULT_USER_NAME = ''

export function readStoredUserName(): string {
  try {
    const raw = localStorage.getItem(USER_NAME_KEY)?.trim() || ''
    return raw && !raw.includes('@') ? raw : DEFAULT_USER_NAME
  } catch {
    return DEFAULT_USER_NAME
  }
}

export function readStoredAvatar(): string {
  try {
    return localStorage.getItem(USER_AVATAR_KEY) || ''
  } catch {
    return ''
  }
}

export function writeLocalProfile(opts: { name?: string; avatarUrl?: string }) {
  try {
    if (opts.name !== undefined) {
      const clean = opts.name.trim()
      if (clean) localStorage.setItem(USER_NAME_KEY, clean)
      else localStorage.removeItem(USER_NAME_KEY)
    }
    if (opts.avatarUrl !== undefined) {
      if (opts.avatarUrl) localStorage.setItem(USER_AVATAR_KEY, opts.avatarUrl)
      else localStorage.removeItem(USER_AVATAR_KEY)
    }
  } catch {
    /* ignore storage quota errors */
  }
}

/** Center-crops and resizes an uploaded image file to a compact square JPEG data URL. */
export async function resizeAvatarFile(file: File, size = 256): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file')
  }

  const url = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Could not load image'))
      el.src = url
    })

    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas not supported')

    const side = Math.min(img.naturalWidth, img.naturalHeight)
    const sx = (img.naturalWidth - side) / 2
    const sy = (img.naturalHeight - side) / 2
    ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)

    return canvas.toDataURL('image/jpeg', 0.82)
  } finally {
    URL.revokeObjectURL(url)
  }
}
