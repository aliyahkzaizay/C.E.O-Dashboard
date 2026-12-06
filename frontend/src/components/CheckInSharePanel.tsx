import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import QRCode from 'qrcode'
import { buildCheckInUrl, urlReachability } from '../lib/checkinLinks'
import './CheckInSharePanel.css'

type Props = {
  token: string
  eventName?: string
  clubName?: string
  officerActions?: ReactNode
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

export default function CheckInSharePanel({ token, eventName, clubName, officerActions, attendance, isOpen, canToggle = true, disabledReason, onSetOpen }: Props) {
  const heading = useId()
  const linkId = useId()
  const presentation = useRef<HTMLDialogElement>(null)
  const url = buildCheckInUrl(token)
  const reach = urlReachability(url)
  // Keyed by URL so a stale QR is never shown for a different link.
  const [qrState, setQrState] = useState<{ url: string; data: string | null } | null>(null)
  const current = qrState?.url === url ? qrState : null
  const qr = current?.data ?? null
  const qrFailed = !!current && current.data === null
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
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
      setError('Could not copy. Select the link and copy it manually.')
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
    setSaving(true)
    setError(null)
    try {
      await onSetOpen(!isOpen) // the parent changes isOpen only after the backend confirms
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Could not update check-in. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const stage = (
    <div className="share-panel-stage">
      <span className={`share-panel-badge share-panel-badge--${isOpen ? 'open' : 'closed'}`} role="status">
        {isOpen ? 'Check-in open' : 'Check-in closed'}
      </span>
      <h2 className="share-panel-title">{eventName || 'Event check-in'}</h2>
      {clubName && <p className="share-panel-hint">{clubName}</p>}
      <div className="share-panel-qr">
        {qr ? <img src={qr} alt="QR code for the event check-in link" />
          : <div className="share-panel-qr-placeholder">{qrFailed ? 'QR code unavailable' : 'Generating QR…'}</div>}
      </div>
      {isOpen && qr && <p>Scan with your phone to check in</p>}
    </div>
  )

  return (
    <section className="share-panel" aria-labelledby={heading}>
      <h2 id={heading} className="share-panel-sr-only">Check-in sharing</h2>
      <div className="share-panel-status">
        {officerActions}
        <button type="button" className="share-panel-button share-panel-button--primary"
          onClick={() => presentation.current?.showModal()} disabled={!qr}>Present</button>
        <button type="button" className={`share-panel-button ${isOpen ? 'share-panel-button--danger' : ''}`}
          onClick={toggle} disabled={saving || (!canToggle && !isOpen)}>
          {saving ? 'Saving…' : isOpen ? 'Close check-in' : 'Open check-in'}
        </button>
      </div>
      {attendance}
      {stage}
      {!canToggle && !isOpen && disabledReason && <p className="share-panel-hint">{disabledReason}</p>}
      {reach === 'this-device' && <p className="share-panel-note">This QR points to localhost and only works on this computer.</p>}
      {reach === 'same-network' && <p className="share-panel-note">This QR only works on devices connected to the same local network.</p>}
      <div>
        <label htmlFor={linkId} className="share-panel-field-label">Public link</label>
        <div className="share-panel-link-row">
          <input id={linkId} className="share-panel-input" readOnly value={url} onFocus={event => event.target.select()} />
          <button type="button" className="share-panel-button" onClick={copyLink}>{copied ? 'Copied!' : 'Copy link'}</button>
        </div>
      </div>
      <div className="share-panel-actions">
        <a className="share-panel-link-button" href={url} target="_blank" rel="noopener noreferrer">Preview form</a>
        <button type="button" className="share-panel-button" onClick={downloadQr} disabled={!qr}>Download QR PNG</button>
      </div>
      {error && <p role="alert" className="share-panel-error">{error}</p>}
      <dialog ref={presentation} className="share-panel-presentation" aria-label="Check-in presentation">
        <button type="button" autoFocus className="share-panel-button" onClick={() => presentation.current?.close()}>Exit presentation</button>
        {stage}
      </dialog>
    </section>
  )
}
