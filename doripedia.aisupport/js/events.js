// サーバーからのお知らせ（チャット・ナビ・回答など）を受け取る。
//   local    … SSE（/api/events）
//   supabase … 最初の状態は /api/state で読み、その後の変化は Supabase Realtime（Broadcast）で受け取る。
//              接続人数は Realtime の Presence で数える。
// どちらも EventSource と同じ使い方（addEventListener(type, (e) => JSON.parse(e.data))）にする。
import { IS_SUPABASE, SUPABASE, apiFetch } from './config.js';

export function openEvents(clientId) {
  if (!IS_SUPABASE) return new EventSource(`/api/events?id=${encodeURIComponent(clientId)}`);
  return new RealtimeEvents(clientId);
}

const TOPIC = 'realtime:doripedia';
const HEARTBEAT_MS = 25_000;

class RealtimeEvents {
  constructor(clientId) {
    this.clientId = clientId;
    this.handlers = new Map();
    this.ref = 0;
    this.retry = 0;
    this.connect();
  }

  addEventListener(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(fn);
  }

  emit(type, data) {
    for (const fn of this.handlers.get(type) || []) fn({ data: JSON.stringify(data) });
  }

  send(msg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ ...msg, ref: String(++this.ref) }));
  }

  async connect() {
    // 先に今の状態を読む（接続し直したときも読み直す）
    try {
      const res = await apiFetch('/api/state');
      if (res.ok) this.emit('snapshot', { ...(await res.json()), online: this.online || 1 });
    } catch { /* 下で再接続する */ }

    const url = `${SUPABASE.url.replace(/^http/, 'ws')}/realtime/v1/websocket?apikey=${encodeURIComponent(SUPABASE.publishableKey)}&vsn=1.0.0`;
    const ws = new WebSocket(url);
    this.ws = ws;
    this.presence = new Map();
    ws.onopen = () => {
      this.retry = 0;
      this.joinRef = String(++this.ref);
      ws.send(JSON.stringify({
        topic: TOPIC, event: 'phx_join', ref: this.joinRef, join_ref: this.joinRef,
        payload: { config: { broadcast: { self: false, ack: false }, presence: { key: this.clientId }, private: false } },
      }));
      this.timer = setInterval(() => this.send({ topic: 'phoenix', event: 'heartbeat', payload: {} }), HEARTBEAT_MS);
    };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m.topic !== TOPIC) return;
      if (m.event === 'phx_reply' && m.ref === this.joinRef && m.payload?.status === 'ok') {
        // 接続人数に数えてもらう
        this.send({ topic: TOPIC, event: 'presence', join_ref: this.joinRef, payload: { type: 'presence', event: 'track', payload: { at: Date.now() } } });
      } else if (m.event === 'broadcast') {
        this.emit(m.payload.event, m.payload.payload);
      } else if (m.event === 'presence_state') {
        this.presence = new Map(Object.keys(m.payload || {}).map((k) => [k, true]));
        this.emitOnline();
      } else if (m.event === 'presence_diff') {
        for (const k of Object.keys(m.payload?.joins || {})) this.presence.set(k, true);
        for (const k of Object.keys(m.payload?.leaves || {})) this.presence.delete(k);
        this.emitOnline();
      }
    };
    ws.onclose = () => {
      clearInterval(this.timer);
      // 少しずつ間隔を空けて接続し直す（最大30秒）
      const wait = Math.min(30_000, 1000 * 2 ** this.retry++);
      setTimeout(() => this.connect(), wait);
    };
  }

  emitOnline() {
    this.online = Math.max(1, this.presence.size);
    this.emit('online', { count: this.online });
  }
}
