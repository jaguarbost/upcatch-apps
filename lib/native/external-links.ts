import { Capacitor } from '@capacitor/core'
import { Browser } from '@capacitor/browser'

export function openNativeExternalLink(
  event: { preventDefault(): void; button: number; metaKey?: boolean; ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean },
  raw: string,
  onError: () => void,
) {
  if (!Capacitor.isNativePlatform() || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  event.preventDefault()
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid external link')
    void Browser.open({ url: url.href }).catch(onError)
  } catch { onError() }
}
