import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
const API = (window.API_URL || 'http://localhost:8080').replace(/\/$/, '');
function fmtTime(ts) { return new Date(ts).toLocaleTimeString([], { hour12: false }); }
function App() {
    const [joined, setJoined] = useState(false);
    const [nameInput, setNameInput] = useState('');
    const [username, setUsername] = useState('');
    const [protocol, setProtocol] = useState('TCP');
    const [draft, setDraft] = useState('');
    const [messages, setMessages] = useState([]);
    const [packets, setPackets] = useState([]);
    const [status, setStatus] = useState(null);
    const [loss, setLoss] = useState(0);
    const [reorder, setReorder] = useState(20);
    const [storm, setStorm] = useState(false);
    const [connection, setConnection] = useState('connecting');
    const [notice, setNotice] = useState('');
    const lastId = useRef(0);
    const listRef = useRef(null);
    const loadAll = useCallback(async () => {
        try {
            const [s, p, m] = await Promise.all([
                fetch(`${API}/api/status`),
                fetch(`${API}/api/packets`),
                fetch(`${API}/api/messages?after=${lastId.current}`),
            ]);
            if (!s.ok)
                throw new Error('status');
            const st = await s.json();
            setStatus(st);
            setLoss(st.udpLossRate);
            setReorder(st.reorderRate);
            setStorm(st.storm);
            setConnection('live');
            if (p.ok) {
                const all = await p.json();
                setPackets(all.slice(-90).reverse());
            }
            if (m.ok) {
                const data = await m.json();
                const fresh = data.messages || [];
                if (fresh.length) {
                    lastId.current = fresh[fresh.length - 1].id;
                    setMessages(prev => [...prev, ...fresh].slice(-200));
                }
            }
        }
        catch {
            setConnection('waiting');
        }
    }, []);
    useEffect(() => {
        void loadAll();
        const t = setInterval(() => void loadAll(), 1500);
        return () => clearInterval(t);
    }, [loadAll]);
    useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight }); }, [messages]);
    async function postSettings(patch) {
        try {
            const r = await fetch(`${API}/api/settings`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(patch),
            });
            if (r.ok) {
                const st = await r.json();
                setStatus(st);
            }
        }
        catch {
            setNotice('The Java server is not answering yet. Start ChatServer, then wait a moment.');
        }
    }
    function join() {
        const name = nameInput.trim() || 'Guest';
        setUsername(name);
        setJoined(true);
        setNotice(name + ' entered the room on ' + protocol + '.');
        void postSettings({ mode: protocol });
    }
    async function send() {
        const text = draft.trim();
        if (!text || !joined)
            return;
        setDraft('');
        try {
            const r = await fetch(`${API}/api/messages`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, text, protocol }),
            });
            const data = await r.json();
            setNotice(data.delivered === false
                ? 'That UDP packet was lost at ' + loss + '% loss. Find it marked LOST in the packet log.'
                : '');
        }
        catch {
            setNotice('The Java server is not answering yet. Start ChatServer, then try again.');
        }
        void loadAll();
    }
    async function burst() {
        try {
            const r = await fetch(`${API}/api/burst`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, protocol, count: 20 }),
            });
            const d = await r.json();
            setNotice('Sent ' + d.sent + ' ' + d.protocol + ' messages at once. Delivered: ' + d.delivered + '.');
        }
        catch {
            setNotice('The Java server is not answering yet. Start ChatServer, then try again.');
        }
        void loadAll();
    }
    const deliveredPct = status && status.packetCount > 0
        ? Math.round((status.delivered / status.packetCount) * 1000) / 10 : 100;
    const health = !status ? '—' : status.lost === 0 ? 'All packets arrived' : status.lost < status.delivered ? 'Some packets lost' : 'Heavy packet loss';
    return (_jsxs("main", { className: "app", children: [_jsxs("header", { className: "masthead", children: [_jsx("div", { className: "rule rule-top" }), _jsxs("div", { className: "masthead-grid", children: [_jsxs("div", { children: [_jsx("p", { className: "kicker", children: "Computer Networks \u00B7 Transport Layer Laboratory" }), _jsxs("h1", { children: ["TCP ", _jsx("span", { className: "amp", children: "&" }), " UDP Chat"] }), _jsx("p", { className: "standfirst", children: "One conversation, two ways to carry it. Reliability against speed, made visible packet by packet." })] }), _jsxs("div", { className: 'live-card ' + (connection === 'live' ? 'on' : ''), children: [_jsx("span", { className: "dot" }), _jsxs("div", { children: [_jsx("strong", { children: connection === 'live' ? 'Server live' : connection === 'connecting' ? 'Connecting' : 'Server waiting' }), _jsx("span", { children: connection === 'live' ? 'Java server on port 8080' : 'Start ChatServer to connect' })] })] })] }), _jsx("div", { className: "rule rule-bottom" })] }), _jsxs("section", { className: "flow", "aria-label": "System flow", children: [_jsx("span", { className: "flow-node", children: "Client" }), _jsx("span", { className: "flow-arrow", children: "\u2192" }), _jsx("span", { className: "flow-node tcp-node", children: "TCP handler" }), _jsx("span", { className: "flow-plus", children: "+" }), _jsx("span", { className: "flow-node udp-node", children: "UDP handler" }), _jsx("span", { className: "flow-arrow", children: "\u2192" }), _jsx("span", { className: "flow-node", children: "Broadcaster" }), _jsx("span", { className: "flow-arrow", children: "\u2192" }), _jsx("span", { className: "flow-node logger-node", children: "Packet logger" }), _jsx("span", { className: "flow-arrow", children: "\u2192" }), _jsx("span", { className: "flow-node dash-node", children: "Dashboard" })] }), !joined ? (_jsxs("section", { className: "card join-card", children: [_jsx("p", { className: "card-kicker", children: "Enter the laboratory" }), _jsx("h2", { children: "Join the chat" }), _jsxs("label", { className: "field", children: ["Display name", _jsx("input", { value: nameInput, onChange: e => setNameInput(e.target.value), onKeyDown: e => { if (e.key === 'Enter')
                                    join(); }, "aria-label": "Display name" })] }), _jsxs("div", { className: "field", children: [_jsx("span", { className: "field-label", children: "Transport protocol" }), _jsxs("div", { className: "seg", children: [_jsx("button", { type: "button", className: protocol === 'TCP' ? 'active tcp' : '', onClick: () => setProtocol('TCP'), children: "TCP \u2014 reliable, in order" }), _jsx("button", { type: "button", className: protocol === 'UDP' ? 'active udp' : '', onClick: () => setProtocol('UDP'), children: "UDP \u2014 fast, packets may drop" })] })] }), _jsx("button", { type: "button", className: "stamp-btn", onClick: join, children: "Enter the chat" }), _jsx("p", { className: "hint", children: "TCP never loses a message. UDP can drop or reorder packets once packet loss is raised above zero." })] })) : (_jsxs("section", { className: "layout", children: [_jsxs("section", { className: "card chat", children: [_jsxs("div", { className: "chat-head", children: [_jsxs("div", { children: [_jsx("p", { className: "card-kicker", children: "Conversation" }), _jsx("strong", { className: "chat-name", children: username })] }), _jsxs("div", { className: "seg small", children: [_jsx("button", { type: "button", className: protocol === 'TCP' ? 'active tcp' : '', onClick: () => { setProtocol('TCP'); void postSettings({ mode: 'TCP' }); }, children: "TCP" }), _jsx("button", { type: "button", className: protocol === 'UDP' ? 'active udp' : '', onClick: () => { setProtocol('UDP'); void postSettings({ mode: 'UDP' }); }, children: "UDP" })] }), _jsx("button", { type: "button", className: "leave-btn", onClick: () => { setJoined(false); setMessages([]); lastId.current = 0; }, children: "Leave" })] }), _jsxs("div", { className: "messages", ref: listRef, children: [messages.length === 0 && _jsx("p", { className: "empty-note", children: "No messages yet. Send the first one below." }), messages.map(m => (_jsxs("article", { className: 'msg' + (m.username === username ? ' mine' : ''), children: [_jsxs("div", { className: "msg-head", children: [_jsxs("span", { className: m.protocol === 'TCP' ? 'seal tcp' : 'seal udp', children: [m.protocol, " seq ", m.sequence] }), _jsx("strong", { children: m.username }), _jsx("time", { children: fmtTime(m.timestamp) }), _jsxs("span", { className: "meta", children: [m.size, " B"] })] }), _jsx("p", { children: m.text })] }, m.id)))] }), notice && _jsx("p", { className: "notice", role: "status", children: notice }), _jsxs("div", { className: "composer", children: [_jsx("label", { className: "sr-only", htmlFor: "msg-input", children: "Message" }), _jsx("input", { id: "msg-input", value: draft, onChange: e => setDraft(e.target.value), onKeyDown: e => { if (e.key === 'Enter')
                                            void send(); }, "aria-label": "Message" }), _jsx("button", { type: "button", className: "send-btn", onClick: () => void send(), children: "Send" })] })] }), _jsxs("aside", { className: "side", children: [_jsxs("section", { className: "card stats", children: [_jsxs("div", { className: "card-title-row", children: [_jsxs("div", { children: [_jsx("p", { className: "card-kicker", children: "Observation deck" }), _jsx("h2", { children: "Live dashboard" })] }), _jsx("span", { className: "health", children: health })] }), _jsxs("div", { className: "stat-grid", children: [_jsxs("div", { children: [_jsx("span", { children: "Mode" }), _jsx("strong", { children: status?.mode ?? protocol })] }), _jsxs("div", { children: [_jsx("span", { children: "TCP clients" }), _jsx("strong", { children: status?.tcpClients ?? 0 })] }), _jsxs("div", { children: [_jsx("span", { children: "UDP clients" }), _jsx("strong", { children: status?.udpClients ?? 0 })] }), _jsxs("div", { children: [_jsx("span", { children: "Delivered" }), _jsx("strong", { className: "good", children: status?.delivered ?? 0 })] }), _jsxs("div", { children: [_jsx("span", { children: "Lost" }), _jsx("strong", { className: "bad", children: status?.lost ?? 0 })] }), _jsxs("div", { children: [_jsx("span", { children: "Reordered" }), _jsx("strong", { className: "warn", children: status?.reordered ?? 0 })] }), _jsxs("div", { children: [_jsx("span", { children: "Delivery rate" }), _jsxs("strong", { children: [deliveredPct, "%"] })] }), _jsxs("div", { children: [_jsx("span", { children: "Loss observed" }), _jsxs("strong", { children: [status?.lossObservedPercent ?? 0, "%"] })] })] }), _jsx("div", { className: "meter", "aria-label": "Delivery rate", children: _jsx("span", { style: { width: deliveredPct + '%' } }) }), _jsxs("label", { className: "slider", children: [_jsxs("span", { children: ["UDP packet loss \u2014 ", _jsxs("b", { children: [loss, "%"] })] }), _jsx("input", { type: "range", min: "0", max: "100", value: loss, onChange: e => { const v = Number(e.target.value); setLoss(v); void postSettings({ udpLossRate: v }); } }), _jsx("span", { className: "hint", children: "At 50%, roughly half of UDP messages never arrive. At 0%, every one does." })] }), _jsxs("label", { className: "slider", children: [_jsxs("span", { children: ["UDP reorder chance \u2014 ", _jsxs("b", { children: [reorder, "%"] })] }), _jsx("input", { type: "range", min: "0", max: "100", value: reorder, onChange: e => { const v = Number(e.target.value); setReorder(v); void postSettings({ reorderRate: v }); } }), _jsx("span", { className: "hint", children: "Reordered packets arrive late, out of sequence." })] }), _jsxs("div", { className: "actions", children: [_jsx("button", { type: "button", className: "action-btn", onClick: () => void burst(), children: "Send 20 at once" }), _jsx("button", { type: "button", className: 'action-btn' + (storm ? ' armed' : ''), onClick: () => { const v = !storm; setStorm(v); void postSettings({ storm: v }); }, children: storm ? 'Stop steady traffic' : 'Start steady traffic' })] }), _jsxs("div", { className: "explain", children: [_jsxs("p", { children: [_jsx("b", { children: "TCP" }), " opens a connection first, then delivers in order. Nothing goes missing."] }), _jsxs("p", { children: [_jsx("b", { children: "UDP" }), " sends without a connection and never resends. With loss raised, the log marks dropped packets in red."] })] })] }), _jsxs("section", { className: "card log", children: [_jsx("p", { className: "card-kicker", children: "Evidence" }), _jsx("h2", { children: "Packet log" }), _jsx("p", { className: "hint log-hint", children: "One row per packet \u2014 newest first. LOST rows were dropped in transit." }), _jsx("div", { className: "log-wrap", children: _jsxs("table", { children: [_jsx("thead", { children: _jsxs("tr", { children: [_jsx("th", { children: "Time" }), _jsx("th", { children: "Client" }), _jsx("th", { children: "Proto" }), _jsx("th", { children: "Seq" }), _jsx("th", { children: "Size" }), _jsx("th", { children: "Result" })] }) }), _jsxs("tbody", { children: [packets.map((p, i) => (_jsxs("tr", { className: p.status === 'LOST' ? 'lost' : p.status === 'REORDERED' ? 'reord' : '', children: [_jsx("td", { className: "mono", children: fmtTime(p.timestamp) }), _jsx("td", { children: p.client }), _jsx("td", { children: _jsx("span", { className: p.protocol === 'TCP' ? 'seal tcp' : 'seal udp', children: p.protocol }) }), _jsx("td", { className: "mono", children: p.sequence }), _jsxs("td", { className: "mono", children: [p.size, " B"] }), _jsx("td", { children: _jsx("span", { className: 'stamp ' + p.status.toLowerCase(), children: p.status }) })] }, i))), packets.length === 0 && _jsx("tr", { children: _jsx("td", { colSpan: 6, className: "hint", children: "No packets recorded yet." }) })] })] }) })] })] })] })), _jsx("footer", { className: "footer-note", children: "Built for the Computer Networks curriculum \u2014 transport decisions you can watch happen." })] }));
}
createRoot(document.getElementById('root')).render(_jsx(React.StrictMode, { children: _jsx(App, {}) }));
