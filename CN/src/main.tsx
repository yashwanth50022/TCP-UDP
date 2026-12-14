import React, { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import './styles.css'

type Status = {
  mode: string; udpLossRate: number; lossRate: number; rate: number; receivedLossRate: number
  lossObservedPercent: number; reorderRate: number; tcpClients: number; udpClients: number
  tcpPackets: number; udpPackets: number; packetCount: number; delivered: number; lost: number
  reordered: number; storm: boolean; messages: number
}
type Packet = {
  client: string; protocol: 'TCP' | 'UDP'; timestamp: number; size: number; sequence: number
  delivered: boolean; reordered: boolean; status: 'DELIVERED' | 'LOST' | 'REORDERED'
}
type ChatMsg = {
  id: number; username: string; text: string; protocol: 'TCP' | 'UDP'
  timestamp: number; sequence: number; size: number
}

const API = ((window as unknown as { API_URL?: string }).API_URL || 'http://localhost:8080').replace(/\/$/, '')

function fmtTime(ts: number) { return new Date(ts).toLocaleTimeString([], { hour12: false }) }

function App() {
  const [joined, setJoined] = useState(false)
  const [nameInput, setNameInput] = useState('')
  const [username, setUsername] = useState('')
  const [protocol, setProtocol] = useState<'TCP' | 'UDP'>('TCP')
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<ChatMsg[]>([])
  const [packets, setPackets] = useState<Packet[]>([])
  const [status, setStatus] = useState<Status | null>(null)
  const [loss, setLoss] = useState(0)
  const [reorder, setReorder] = useState(20)
  const [storm, setStorm] = useState(false)
  const [connection, setConnection] = useState<'connecting' | 'live' | 'waiting'>('connecting')
  const [notice, setNotice] = useState('')
  const lastId = useRef(0)
  const listRef = useRef<HTMLDivElement>(null)

  const loadAll = useCallback(async () => {
    try {
      const [s, p, m] = await Promise.all([
        fetch(`${API}/api/status`),
        fetch(`${API}/api/packets`),
        fetch(`${API}/api/messages?after=${lastId.current}`),
      ])
      if (!s.ok) throw new Error('status')
      const st: Status = await s.json()
      setStatus(st); setLoss(st.udpLossRate); setReorder(st.reorderRate); setStorm(st.storm); setConnection('live')
      if (p.ok) { const all: Packet[] = await p.json(); setPackets(all.slice(-90).reverse()) }
      if (m.ok) {
        const data = await m.json()
        const fresh: ChatMsg[] = data.messages || []
        if (fresh.length) {
          lastId.current = fresh[fresh.length - 1].id
          setMessages(prev => [...prev, ...fresh].slice(-200))
        }
      }
    } catch { setConnection('waiting') }
  }, [])

  useEffect(() => {
    void loadAll()
    const t = setInterval(() => void loadAll(), 1500)
    return () => clearInterval(t)
  }, [loadAll])

  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }) }, [messages])

  async function postSettings(patch: Record<string, unknown>) {
    try {
      const r = await fetch(`${API}/api/settings`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
      })
      if (r.ok) { const st: Status = await r.json(); setStatus(st) }
    } catch { setNotice('The Java server is not answering yet. Start ChatServer, then wait a moment.') }
  }

  function join() {
    const name = nameInput.trim() || 'Guest'
    setUsername(name); setJoined(true)
    setNotice(name + ' entered the room on ' + protocol + '.')
    void postSettings({ mode: protocol })
  }

  async function send() {
    const text = draft.trim()
    if (!text || !joined) return
    setDraft('')
    try {
      const r = await fetch(`${API}/api/messages`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, text, protocol }),
      })
      const data = await r.json()
      setNotice(data.delivered === false
        ? 'That UDP packet was lost at ' + loss + '% loss. Find it marked LOST in the packet log.'
        : '')
    } catch { setNotice('The Java server is not answering yet. Start ChatServer, then try again.') }
    void loadAll()
  }

  async function burst() {
    try {
      const r = await fetch(`${API}/api/burst`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, protocol, count: 20 }),
      })
      const d = await r.json()
      setNotice('Sent ' + d.sent + ' ' + d.protocol + ' messages at once. Delivered: ' + d.delivered + '.')
    } catch { setNotice('The Java server is not answering yet. Start ChatServer, then try again.') }
    void loadAll()
  }

  const deliveredPct = status && status.packetCount > 0
    ? Math.round((status.delivered / status.packetCount) * 1000) / 10 : 100
  const health = !status ? '—' : status.lost === 0 ? 'All packets arrived' : status.lost < status.delivered ? 'Some packets lost' : 'Heavy packet loss'

  return (
    <main className="app">
      <header className="masthead">
        <div className="rule rule-top" />
        <div className="masthead-grid">
          <div>
            <p className="kicker">Computer Networks · Transport Layer Laboratory</p>
            <h1>TCP <span className="amp">&amp;</span> UDP Chat</h1>
            <p className="standfirst">One conversation, two ways to carry it. Reliability against speed, made visible packet by packet.</p>
          </div>
          <div className={'live-card ' + (connection === 'live' ? 'on' : '')}>
            <span className="dot" />
            <div>
              <strong>{connection === 'live' ? 'Server live' : connection === 'connecting' ? 'Connecting' : 'Server waiting'}</strong>
              <span>{connection === 'live' ? 'Java server on port 8080' : 'Start ChatServer to connect'}</span>
            </div>
          </div>
        </div>
        <div className="rule rule-bottom" />
      </header>

      <section className="flow" aria-label="System flow">
        <span className="flow-node">Client</span>
        <span className="flow-arrow">→</span>
        <span className="flow-node tcp-node">TCP handler</span>
        <span className="flow-plus">+</span>
        <span className="flow-node udp-node">UDP handler</span>
        <span className="flow-arrow">→</span>
        <span className="flow-node">Broadcaster</span>
        <span className="flow-arrow">→</span>
        <span className="flow-node logger-node">Packet logger</span>
        <span className="flow-arrow">→</span>
        <span className="flow-node dash-node">Dashboard</span>
      </section>

      {!joined ? (
        <section className="card join-card">
          <p className="card-kicker">Enter the laboratory</p>
          <h2>Join the chat</h2>
          <label className="field">
            Display name
            <input value={nameInput} onChange={e => setNameInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') join() }} aria-label="Display name" />
          </label>
          <div className="field">
            <span className="field-label">Transport protocol</span>
            <div className="seg">
              <button type="button" className={protocol === 'TCP' ? 'active tcp' : ''} onClick={() => setProtocol('TCP')}>TCP — reliable, in order</button>
              <button type="button" className={protocol === 'UDP' ? 'active udp' : ''} onClick={() => setProtocol('UDP')}>UDP — fast, packets may drop</button>
            </div>
          </div>
          <button type="button" className="stamp-btn" onClick={join}>Enter the chat</button>
          <p className="hint">TCP never loses a message. UDP can drop or reorder packets once packet loss is raised above zero.</p>
        </section>
      ) : (
        <section className="layout">
          <section className="card chat">
            <div className="chat-head">
              <div>
                <p className="card-kicker">Conversation</p>
                <strong className="chat-name">{username}</strong>
              </div>
              <div className="seg small">
                <button type="button" className={protocol === 'TCP' ? 'active tcp' : ''} onClick={() => { setProtocol('TCP'); void postSettings({ mode: 'TCP' }) }}>TCP</button>
                <button type="button" className={protocol === 'UDP' ? 'active udp' : ''} onClick={() => { setProtocol('UDP'); void postSettings({ mode: 'UDP' }) }}>UDP</button>
              </div>
              <button type="button" className="leave-btn" onClick={() => { setJoined(false); setMessages([]); lastId.current = 0 }}>Leave</button>
            </div>
            <div className="messages" ref={listRef}>
              {messages.length === 0 && <p className="empty-note">No messages yet. Send the first one below.</p>}
              {messages.map(m => (
                <article key={m.id} className={'msg' + (m.username === username ? ' mine' : '')}>
                  <div className="msg-head">
                    <span className={m.protocol === 'TCP' ? 'seal tcp' : 'seal udp'}>{m.protocol} seq {m.sequence}</span>
                    <strong>{m.username}</strong>
                    <time>{fmtTime(m.timestamp)}</time>
                    <span className="meta">{m.size} B</span>
                  </div>
                  <p>{m.text}</p>
                </article>
              ))}
            </div>
            {notice && <p className="notice" role="status">{notice}</p>}
            <div className="composer">
              <label className="sr-only" htmlFor="msg-input">Message</label>
              <input id="msg-input" value={draft} onChange={e => setDraft(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') void send() }} aria-label="Message" />
              <button type="button" className="send-btn" onClick={() => void send()}>Send</button>
            </div>
          </section>

          <aside className="side">
            <section className="card stats">
              <div className="card-title-row">
                <div>
                  <p className="card-kicker">Observation deck</p>
                  <h2>Live dashboard</h2>
                </div>
                <span className="health">{health}</span>
              </div>
              <div className="stat-grid">
                <div><span>Mode</span><strong>{status?.mode ?? protocol}</strong></div>
                <div><span>TCP clients</span><strong>{status?.tcpClients ?? 0}</strong></div>
                <div><span>UDP clients</span><strong>{status?.udpClients ?? 0}</strong></div>
                <div><span>Delivered</span><strong className="good">{status?.delivered ?? 0}</strong></div>
                <div><span>Lost</span><strong className="bad">{status?.lost ?? 0}</strong></div>
                <div><span>Reordered</span><strong className="warn">{status?.reordered ?? 0}</strong></div>
                <div><span>Delivery rate</span><strong>{deliveredPct}%</strong></div>
                <div><span>Loss observed</span><strong>{status?.lossObservedPercent ?? 0}%</strong></div>
              </div>
              <div className="meter" aria-label="Delivery rate"><span style={{ width: deliveredPct + '%' }} /></div>
              <label className="slider">
                <span>UDP packet loss — <b>{loss}%</b></span>
                <input type="range" min="0" max="100" value={loss}
                  onChange={e => { const v = Number(e.target.value); setLoss(v); void postSettings({ udpLossRate: v }) }} />
                <span className="hint">At 50%, roughly half of UDP messages never arrive. At 0%, every one does.</span>
              </label>
              <label className="slider">
                <span>UDP reorder chance — <b>{reorder}%</b></span>
                <input type="range" min="0" max="100" value={reorder}
                  onChange={e => { const v = Number(e.target.value); setReorder(v); void postSettings({ reorderRate: v }) }} />
                <span className="hint">Reordered packets arrive late, out of sequence.</span>
              </label>
              <div className="actions">
                <button type="button" className="action-btn" onClick={() => void burst()}>Send 20 at once</button>
                <button type="button" className={'action-btn' + (storm ? ' armed' : '')}
                  onClick={() => { const v = !storm; setStorm(v); void postSettings({ storm: v }) }}>
                  {storm ? 'Stop steady traffic' : 'Start steady traffic'}
                </button>
              </div>
              <div className="explain">
                <p><b>TCP</b> opens a connection first, then delivers in order. Nothing goes missing.</p>
                <p><b>UDP</b> sends without a connection and never resends. With loss raised, the log marks dropped packets in red.</p>
              </div>
            </section>

            <section className="card log">
              <p className="card-kicker">Evidence</p>
              <h2>Packet log</h2>
              <p className="hint log-hint">One row per packet — newest first. LOST rows were dropped in transit.</p>
              <div className="log-wrap">
                <table>
                  <thead><tr><th>Time</th><th>Client</th><th>Proto</th><th>Seq</th><th>Size</th><th>Result</th></tr></thead>
                  <tbody>
                    {packets.map((p, i) => (
                      <tr key={i} className={p.status === 'LOST' ? 'lost' : p.status === 'REORDERED' ? 'reord' : ''}>
                        <td className="mono">{fmtTime(p.timestamp)}</td><td>{p.client}</td>
                        <td><span className={p.protocol === 'TCP' ? 'seal tcp' : 'seal udp'}>{p.protocol}</span></td>
                        <td className="mono">{p.sequence}</td><td className="mono">{p.size} B</td>
                        <td><span className={'stamp ' + p.status.toLowerCase()}>{p.status}</span></td>
                      </tr>
                    ))}
                    {packets.length === 0 && <tr><td colSpan={6} className="hint">No packets recorded yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          </aside>
        </section>
      )}
      <footer className="footer-note">Built for the Computer Networks curriculum — transport decisions you can watch happen.</footer>
    </main>
  )
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>)