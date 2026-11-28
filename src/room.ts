import { onMounted, onUnmounted, ref, shallowRef } from "vue";
import { io, type Socket } from "socket.io-client";
import type { RoomReply, RoomView, SuccessReply } from "../server/protocol";
import type { GameAction } from "../shared/game";
import { readSaved, save } from "./storage";

interface Credentials {
  code: string;
  token: string;
  playerId: string;
}
export type SeatControl = "delegate" | "takeover";
const COUNTDOWN_SECONDS = 20;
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
  const room = shallowRef<RoomView | null>(null);
  const seat = shallowRef<Credentials | null>(null);
  const connected = ref(false);
  const turnSeconds = ref<number | null>(null);
  let socket: Socket | null = null;
  let clockSample: { serverNow: number; receivedAt: number } | null = null;
  let turnTimer = 0;

  function serverTimeAt(localTime: number) {
    return clockSample && clockSample.serverNow + (localTime - clockSample.receivedAt);
  }
  function remainingTurnTime() {
    const deadline = room.value?.status === "playing" ? room.value.turnDeadline : null;
    const now = serverTimeAt(performance.now());
    if (deadline == null || now === null || !Number.isFinite(deadline) || !Number.isFinite(now)) return null;
    return Math.max(0, deadline - now);
  }
  function refreshTurnClock() {
    window.clearTimeout(turnTimer);
    const remaining = remainingTurnTime();
    if (remaining === null) {
      turnSeconds.value = null;
      return;
    }
    const seconds = Math.ceil(remaining / 1000);
    turnSeconds.value = seconds <= COUNTDOWN_SECONDS ? seconds : null;
    if (remaining > 0) {
      const nextSecond = Math.min(COUNTDOWN_SECONDS, seconds - 1);
      turnTimer = window.setTimeout(refreshTurnClock, Math.ceil(remaining - nextSecond * 1000));
    }
  }
  onMounted(() => {
    document.addEventListener("visibilitychange", refreshTurnClock);
    window.addEventListener("focus", refreshTurnClock);
    window.addEventListener("pageshow", refreshTurnClock);
  });
  onUnmounted(() => {
    document.removeEventListener("visibilitychange", refreshTurnClock);
    window.removeEventListener("focus", refreshTurnClock);
    window.removeEventListener("pageshow", refreshTurnClock);
    window.clearTimeout(turnTimer);
  });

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
    clockSample = null;
    refreshTurnClock();
  }
  async function send(event: string, data: object): Promise<SuccessReply> {
    if (!socket?.connected) throw new Error("尚未连上房间服务，请稍后重试。");
    let reply: RoomReply;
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
    instance.on("room:state", (state: RoomView) => {
      const receivedAt = performance.now();
      const previousTime = state.turnDeadline === room.value?.turnDeadline
        ? serverTimeAt(receivedAt)
        : null;
      clockSample = { serverNow: Math.max(state.serverNow, previousTime ?? state.serverNow), receivedAt };
      room.value = state;
      refreshTurnClock();
      connected.value = true;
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
    const current = room.value;
    const revision = current?.game?.revision;
    if (!connected.value || !current || revision === undefined) throw new Error("正在恢复牌桌。");
    if (current.members.find((member) => member.id === seat.value?.playerId)?.controller === "bot") {
      throw new Error("请先接管你的座位。");
    }
    if (remainingTurnTime() === 0) throw new Error("回合时间已到，正在更新牌桌。");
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
  return { room, seat, connected, turnSeconds, enter, send, act, leave, disconnect };
}
