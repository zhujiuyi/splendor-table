import { ref, shallowRef } from "vue";
import { io, type Socket } from "socket.io-client";
import type { GameAction, GameView } from "../shared/game";
import { readSaved, save } from "./storage";

interface Credentials {
  code: string;
  token: string;
  playerId: string;
}
interface Member {
  id: string;
  name: string;
  online: boolean;
  ready: boolean;
  left?: boolean;
  endVote?: boolean;
}
export interface Room {
  code: string;
  hostId: string;
  members: Member[];
  status: "lobby" | "playing" | "finished";
  game: GameView | null;
  endReason?: "completed" | "abandoned";
}
interface Reply {
  ok: boolean;
  error?: string;
  code?: string;
  token?: string;
  playerId?: string;
}

const key = (code: string) => "splendor:seat:" + code;
export const savedSeat = (code: string) => readSaved<Credentials>(key(code));
export const previousRoom = () => readSaved<string>("splendor:last-room");
export function inviteUrl(code: string) {
  const url = new URL(".", location.href);
  url.searchParams.set("room", code);
  return url.href;
}
const invalidSeat = (s: string) =>
  /凭证已失效|房间不存在|房间已关闭|已离开|座位不存在/.test(s);
export function useRoom(
  report: (s: string) => void,
  lostSeat: (s: string) => void,
) {
  const room = shallowRef<Room | null>(null);
  const seat = shallowRef<Credentials | null>(null);
  const connected = ref(false);
  let socket: Socket | null = null;
  function clearSeat() {
    if (seat.value) {
      save(key(seat.value.code), null);
      if (previousRoom() === seat.value.code) save("splendor:last-room", null);
    }
    seat.value = null;
    room.value = null;
  }
  function disconnect() {
    socket?.removeAllListeners();
    socket?.disconnect();
    socket = null;
    room.value = null;
    seat.value = null;
    connected.value = false;
  }
  async function send(event: string, data: object): Promise<Reply> {
    if (!socket?.connected) throw new Error("尚未连上房间服务，请稍后重试。");
    let reply: Reply;
    try {
      reply = await socket.timeout(7500).emitWithAck(event, data);
    } catch {
      throw new Error("服务器暂未应答，请检查连接后重试。");
    }
    if (!reply.ok) throw new Error(reply.error || "操作未完成。");
    return reply;
  }
  function newConnection(): Promise<void> {
    disconnect();
    const instance = io({
      path: new URL("./socket.io/", location.href).pathname,
      autoConnect: false,
      timeout: 6500,
    });
    socket = instance;
    instance.on("room:state", (state: Room) => {
      room.value = state;
    });
    instance.on("room:notice", (notice: { message: string }) => {
      clearSeat();
      disconnect();
      lostSeat(notice.message);
    });
    instance.on("disconnect", () => {
      connected.value = false;
    });
    instance.on("connect", async () => {
      connected.value = true;
      if (seat.value) {
        try {
          await send("room:resume", seat.value);
        } catch (e) {
          const message = (e as Error).message;
          if (invalidSeat(message)) {
            clearSeat();
            disconnect();
            lostSeat(message);
          } else report(message);
        }
      }
    });
    return new Promise((resolve, reject) => {
      instance.once("connect", () => resolve());
      instance.once("connect_error", () => {
        if (!connected.value && !seat.value) {
          disconnect();
          reject(new Error("暂时无法连接房间服务。"));
        }
      });
      instance.connect();
    });
  }
  async function enter(
    kind: "create" | "join" | "resume",
    data: { name?: string; code?: string; token?: string; playerId?: string },
  ) {
    await newConnection();
    try {
      const reply = await send("room:" + kind, data);
      const auth = {
        code: reply.code ?? data.code!,
        token: reply.token ?? data.token!,
        playerId: reply.playerId ?? data.playerId!,
      };
      if (!auth.code || !auth.token || !auth.playerId)
        throw new Error("服务器未返回座位信息。");
      seat.value = auth;
      save(key(auth.code), auth);
      save("splendor:last-room", auth.code);
      history.replaceState({}, "", inviteUrl(auth.code));
    } catch (e) {
      if (kind === "resume" && data.code && invalidSeat((e as Error).message)) {
        save(key(data.code), null);
        if (previousRoom() === data.code) save("splendor:last-room", null);
      }
      disconnect();
      throw e;
    }
  }
  async function act(action: GameAction) {
    const revision = room.value?.game?.revision;
    if (revision === undefined) throw new Error("正在恢复牌桌。");
    const nonce = Array.from(crypto.getRandomValues(new Uint32Array(3)))
      .map((n) => n.toString(36))
      .join("");
    await send("game:action", { revision, actionId: nonce, action });
  }
  async function leave() {
    await send("room:leave", {});
    clearSeat();
    disconnect();
  }
  return { room, seat, connected, enter, send, act, leave, disconnect };
}
