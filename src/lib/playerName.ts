/* Tên dùng lần trước, để lần sau khỏi gõ lại. */
const KEY = 'gw.name'

export function savedName(): string {
  try {
    return localStorage.getItem(KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveName(name: string) {
  try {
    localStorage.setItem(KEY, name.trim())
  } catch {
    // Không nhớ được thì lần sau gõ lại.
  }
}
