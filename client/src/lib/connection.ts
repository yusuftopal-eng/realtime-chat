import type { ClientMessage, ServerMessage } from '@chat/shared';

export interface ConnectionHandlers {
  onMessage(msg: ServerMessage): void;
  onOpen(): void;
  onDrop(): void;
  onUnauthorized(): void;
}

/**
 * WebSocket with automatic reconnect (exponential backoff with jitter, capped at 15 s)
 * and an application-level ping so idle proxies don't silently cut the connection.
 */
export class ChatConnection {
  private ws: WebSocket | null = null;
  private attempt = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private ping: ReturnType<typeof setInterval> | undefined;
  private closed = false;

  constructor(
    private url: string,
    private handlers: ConnectionHandlers,
    private WS: typeof WebSocket = WebSocket,
  ) {}

  open(): void {
    this.closed = false;
    const ws = new this.WS(this.url);
    this.ws = ws;
    ws.onopen = () => {
      this.attempt = 0;
      this.handlers.onOpen();
      this.ping = setInterval(() => this.send({ type: 'ping' }), 25_000);
    };
    ws.onmessage = (e) => this.handlers.onMessage(JSON.parse(String(e.data)) as ServerMessage);
    ws.onclose = (e) => {
      clearInterval(this.ping);
      if (this.closed) return;
      if (e.code === 4401) return this.handlers.onUnauthorized();
      this.handlers.onDrop();
      const delay = Math.min(15_000, 500 * 2 ** this.attempt++) * (0.75 + Math.random() * 0.5);
      this.timer = setTimeout(() => this.open(), delay);
    };
  }

  send(msg: ClientMessage): boolean {
    if (this.ws?.readyState !== this.WS.OPEN) return false;
    this.ws.send(JSON.stringify(msg));
    return true;
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.timer);
    clearInterval(this.ping);
    this.ws?.close();
  }
}
