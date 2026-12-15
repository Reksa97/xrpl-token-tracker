declare module "ws" {
  export type RawData = Buffer | ArrayBuffer | Buffer[];

  export interface WebSocket {
    send(data: string): void;
    close(code?: number): void;
    on(event: "message", listener: (data: RawData) => void): void;
  }

  export class WebSocketServer {
    constructor(options: { host: string; port: number });
    on(event: "connection", listener: (socket: WebSocket) => void): this;
    once(event: "listening", listener: () => void): this;
    once(event: "error", listener: (error: Error) => void): this;
    address(): { port: number } | string | null;
    close(callback?: (error?: Error) => void): void;
  }
}
