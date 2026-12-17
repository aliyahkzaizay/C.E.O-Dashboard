import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import QRCode from 'qrcode'
import { buildCheckInUrl, urlReachability } from '../lib/checkinLinks'
import './CheckInSharePanel.css'

type Props = {
  token: string
  eventName?: string
  eventMetadata?: ReactNode
  attendance?: ReactNode
  isOpen: boolean
  /** False when the backend will refuse to open check-in (cancelled or finalized events). */
  canToggle?: boolean
  disabledReason?: string
  /** Parent saves; it must reject on failure so the panel can show the error. */
  onSetOpen: (open: boolean) => Promise<void>
}

function fileSafe(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
}

export default function CheckInSharePanel({ token, eventName, eventMetadata, attendance, isOpen, canToggle = true, disabledReason, onSetOpen }: Props) {
  const heading = useId()
  const linkId = useId()
  const switchLabel = useId()
  const switchHint = useId()
  const presentation = useRef<HTMLDialogElement>(null)
  const options = useRef<HTMLDetailsElement>(null)
  const url = buildCheckInUrl(token)
  const reach = urlReachability(url)
  // Keyed by URL so a stale QR is never shown for a different link.
  const [qrState, setQrState] = useState<{ url: string; data: string | null } | null>(null)
  const current = qrState?.url === url ? qrState : null
  const qr = current?.data ?? null
  const qrFailed = !!current && current.data === null
  const [pendingOpen, setPendingOpen] = useState<boolean | null>(null)
  const saving = pendingOpen !== null
  const displayedOpen = pendingOpen ?? isOpen
  const [error, setError] = useState<{ action: 'copy' | 'toggle'; message: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const copyTimer = useRef<number | undefined>(undefined)

  // The QR encodes the same URL as "Copy link" and nothing else: no IDs, no credentials.
  useEffect(() => {
    let active = true
    QRCode.toDataURL(url, { width: 1024, margin: 4 })
      .then((data) => { if (active) setQrState({ url, data }) })
      .catch(() => { if (active) setQrState({ url, data: null }) })
    return () => { active = false }
  }, [url])

  useEffect(() => () => window.clearTimeout(copyTimer.current), [])

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url)
      setError(null)
      setCopied(true)
      window.clearTimeout(copyTimer.current)
      copyTimer.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      if (options.current) options.current.open = true
      setError({ action: 'copy', message: 'Could not copy. Select the link and copy it manually.' })
    }
  }

  function downloadQr() {
    if (!qr) return
    const a = document.createElement('a')
    a.href = qr
    const slug = eventName ? fileSafe(eventName) : ''
    a.download = slug ? `check-in-qr-${slug}.png` : 'check-in-qr.png'
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  async function toggle() {
    if (saving || (!canToggle && !isOpen)) return
    const nextOpen = !isOpen
    setPendingOpen(nextOpen)
    setError(null)
    try {
      await onSetOpen(nextOpen)
    } catch (err) {
      setError({ action: 'toggle', message: err instanceof Error && err.message ? err.message : 'Could not update check-in. Please try again.' })
    } finally {
      setPendingOpen(null)
    }
  }

  const qrImage = <div className="share-panel-qr">
    {qr ? <img src={qr} alt="QR code for the event check-in link" />
      : <p className="share-panel-qr-placeholder" role="status">{qrFailed ? 'QR code unavailable' : 'Generating QR…'}</p>}
  </div>
  const unavailable = !canToggle && !isOpen

  return (
    <div className="share-panel">
      <header className="share-panel-header">
        <div>
          <h2 className="share-panel-title">{eventName || 'Event check-in'}</h2>
          {eventMetadata}
        </div>
        <div className="share-panel-status">
          <span id={switchLabel}>Check-in</span>
          <button type="button" className="share-panel-switch" role="switch"
            aria-labelledby={switchLabel} aria-checked={displayedOpen} aria-busy={saving}
            aria-describedby={unavailable && disabledReason ? switchHint : undefined}
            onClick={toggle} disabled={unavailable}>
            <span className="share-panel-switch-on" aria-hidden="true">On</span>
            <span className="share-panel-switch-off" aria-hidden="true">Off</span>
          </button>
        </div>
        {unavailable && disabledReason && <p id={switchHint} className="share-panel-hint">{disabledReason}</p>}
        {error?.action === 'toggle' && <p role="alert" className="share-panel-error">{error.message}</p>}
      </header>

      <div className={`share-panel-cards${attendance ? ' share-panel-cards--attendance' : ''}`}>
        <section className="share-panel-card" aria-labelledby={heading}>
          <h3 id={heading}>Check-in QR</h3>
          <div className={`share-panel-stage${!isOpen && qr ? ' share-panel-stage--closed' : ''}`}>
            {qrImage}
          </div>
          {reach === 'this-device' && <p className="share-panel-note">This QR points to localhost and only works on this computer.</p>}
          {reach === 'same-network' && <p className="share-panel-note">This QR only works on devices connected to the same local network.</p>}

          <div className="share-panel-actions share-panel-qr-actions">
            <button type="button" className="share-panel-button" aria-haspopup="dialog"
              onClick={() => presentation.current?.showModal()} disabled={!qr}>Present QR</button>
            <button type="button" className="share-panel-button" onClick={copyLink}>{copied ? 'Copied!' : 'Copy link'}</button>
          </div>
          <details ref={options} className="share-panel-options">
            <summary>More options</summary>
            <div>
              <label htmlFor={linkId} className="share-panel-field-label">Public link</label>
              <input id={linkId} className="share-panel-input" readOnly value={url} onFocus={event => event.target.select()} />
            </div>
            <div className="share-panel-actions">
              <a className="share-panel-link-button" href={url} target="_blank" rel="noopener noreferrer">Preview form</a>
              <button type="button" className="share-panel-button" onClick={downloadQr} disabled={!qr}>Download QR PNG</button>
            </div>
          </details>
          {error?.action === 'copy' && <p role="alert" className="share-panel-error">{error.message}</p>}
        </section>
        {attendance}
      </div>
      <dialog ref={presentation} className="share-panel-presentation" aria-label="Check-in presentation">
        <button type="button" autoFocus className="share-panel-button" onClick={() => presentation.current?.close()}>Exit presentation</button>
        <div className="share-panel-presentation-stage">
          <h2 className="share-panel-title">{eventName || 'Event check-in'}</h2>
          {eventMetadata}
          {qrImage}
          <p>{isOpen ? 'Scan to check in' : 'Check-in is off'}</p>
        </div>
      </dialog>
    </div>
  )
}
