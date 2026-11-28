<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import {
  BookOpen,
  Check,
  Clock3,
  Copy,
  Crown,
  DoorOpen,
  Gem,
  KeyRound,
  LayoutGrid,
  Link2,
  LoaderCircle,
  LogOut,
  Plus,
  Play,
  RotateCcw,
  UserRound,
  Users,
  Volume2,
  VolumeX,
  X,
} from "lucide-vue-next";
import {
  applyAction,
  chooseBotAction,
  createGame,
  viewGame,
  type GameAction,
} from "../shared/game";
import { readSaved, save } from "./storage";
import { useRoom, previousRoom, savedSeat, inviteUrl, type SeatControl } from "./room";
import { tap } from "./sound";
import GameBoard from "./GameBoard.vue";
import ModalShell from "./ModalShell.vue";
import RuleBook from "./RuleBook.vue";
import TurnCountdown from "./TurnCountdown.vue";

type Screen = "home" | "solo" | "room";
type Modal = "create" | "join" | "rules" | "leave" | "newSolo" | null;
const screen = ref<Screen>("home"),
  modal = ref<Modal>(null),
  error = ref(""),
  notice = ref(""),
  busy = ref(false);
const controlPending = ref<SeatControl | null>(null);
const name = ref(readSaved<string>("splendor:name") || ""),
  code = ref("");
const sound = ref(readSaved<boolean>("splendor:sound") ?? true);
const SOLO_KEY = "splendor:solo:v1";
type SavedGame = ReturnType<typeof createGame>;
const solo = shallowRef<SavedGame | null>(readSaved<SavedGame>(SOLO_KEY));
const soloView = computed(() =>
  solo.value ? viewGame(solo.value, "me") : null,
);
const hasSolo = computed(
  () => !!soloView.value && soloView.value.phase !== "finished",
);
const { room, seat, connected, turnSeconds, enter, send, act, leave, disconnect } = useRoom(
  (s) => {
    error.value = s;
  },
  (s) => {
    home();
    error.value = s;
  },
);
const myMember = computed(() =>
  room.value?.members.find((m) => m.id === seat.value?.playerId),
);
const isHost = computed(() => room.value?.hostId === seat.value?.playerId);
const onlineMembers = computed(() => room.value?.members.filter(member => member.online) ?? []);
const canStart = computed(
  () =>
    !!room.value &&
    onlineMembers.value.length >= 2 &&
    onlineMembers.value.every(
      (m) => m.id === room.value!.hostId || m.ready,
    ),
);
const abandoned = computed(
  () =>
    room.value?.status === "finished" && room.value.endReason === "abandoned",
);
const lostPlayers = computed(
  () => room.value?.members.filter((m) => !m.online || m.left) ?? [],
);
const pendingOfflinePlayers = computed(() =>
  lostPlayers.value.filter((m) => !m.left && m.controller === "human"),
);
const visibleTurnSeconds = computed(() => {
  const current = room.value;
  if (!connected.value || current?.status !== "playing") return null;
  const game = current.game;
  const currentId = game?.players[game.turn]?.id;
  if (controlPending.value === "delegate" && currentId === seat.value?.playerId) return null;
  return current.members.some((m) => m.id === currentId && m.controller === "human")
    ? turnSeconds.value
    : null;
});
const lastRoom = ref(previousRoom());
const modeCards = [
  {
    key: "solo",
    title: "单人对战",
    text: "与电脑对弈，按自己的节奏磨练策略。",
    action: "开始对战",
    icon: UserRound,
  },
  {
    key: "create",
    title: "创建房间",
    text: "开一张专属牌桌，邀请好友一起玩。",
    action: "创建房间",
    icon: Plus,
  },
  {
    key: "join",
    title: "加入房间",
    text: "输入好友的房间号，加入他们的牌局。",
    action: "加入房间",
    icon: KeyRound,
  },
] as const;
let noticeTimer = 0,
  botTimer = 0;
function toast(s: string) {
  notice.value = s;
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => (notice.value = ""), 2900);
}
function openModal(next: Modal) {
  error.value = "";
  modal.value = next;
}
function closeModal() {
  if (!busy.value) {
    modal.value = null;
    error.value = "";
  }
}
function cleanUrl() {
  history.replaceState({}, "", new URL(".", location.href));
}
function home() {
  clearTimeout(botTimer);
  disconnect();
  cleanUrl();
  lastRoom.value = previousRoom();
  screen.value = "home";
  modal.value = null;
  error.value = "";
  window.scrollTo(0, 0);
}
function openSolo(fresh = false) {
  modal.value = null;
  error.value = "";
  if (fresh || !hasSolo.value) {
    solo.value = createGame([
      { id: "me", name: "你" },
      { id: "bot", name: "电脑对手" },
    ]);
    save(SOLO_KEY, solo.value);
  }
  cleanUrl();
  screen.value = "solo";
  window.scrollTo(0, 0);
}
function applySolo(action: GameAction, id: string) {
  if (!solo.value) return;
  const next = applyAction(solo.value, id, action);
  save(SOLO_KEY, next);
  solo.value = next;
}
watch(
  [screen, solo],
  () => {
    clearTimeout(botTimer);
    const game = soloView.value;
    if (
      screen.value !== "solo" ||
      !game ||
      game.phase === "finished" ||
      game.players[game.turn].id !== "bot"
    )
      return;
    botTimer = window.setTimeout(() => {
      try {
        const v = viewGame(solo.value!, "bot");
        applySolo(chooseBotAction(v, "bot"), "bot");
      } catch (e) {
        error.value = (e as Error).message;
      }
    }, 580);
  },
  { flush: "post" },
);
async function perform(fn: () => Promise<void>) {
  if (busy.value) return;
  error.value = "";
  busy.value = true;
  try {
    await fn();
  } catch (e) {
    error.value = (e as Error).message || "操作未完成。";
  } finally {
    busy.value = false;
  }
}
async function enterRoom(
  kind: "create" | "join" | "resume",
  target = code.value.trim().toUpperCase(),
) {
  await perform(async () => {
    const existing = target ? savedSeat(target) : null;
    if (kind === "resume" || (kind === "join" && existing)) {
      if (!existing)
        throw new Error("此浏览器没有这个房间的座位，请填写昵称加入。");
      await enter("resume", existing);
    } else {
      const nickname = name.value.trim();
      if (!nickname) throw new Error("请先填写昵称。");
      if (kind === "join" && !/^[A-Z0-9]{6}$/.test(target))
        throw new Error("请输入 6 位房间号。");
      await enter(kind, {
        name: nickname,
        ...(kind === "join" ? { code: target } : {}),
      });
      save("splendor:name", nickname);
    }
    lastRoom.value = previousRoom();
    modal.value = null;
    screen.value = "room";
    window.scrollTo(0, 0);
  });
  lastRoom.value = previousRoom();
}
async function command(event: string, data: object = {}) {
  await perform(async () => {
    await send(event, data);
  });
}
async function switchSeatControl(control: SeatControl) {
  await perform(async () => {
    controlPending.value = control;
    try {
      await send(`room:${control}`, {});
    } finally {
      controlPending.value = null;
    }
  });
}
async function play(action: GameAction) {
  if (screen.value === "solo") {
    try {
      applySolo(action, "me");
      error.value = "";
    } catch (e) {
      error.value = (e as Error).message;
    }
  } else await perform(() => act(action));
}
function rematch() {
  if (screen.value === "solo") {
    openSolo(true);
    return;
  }
  if (
    !isHost.value &&
    room.value?.members.find((m) => m.id === room.value?.hostId)?.online
  ) {
    error.value = "等待房主开启下一局。";
    return;
  }
  void command("room:rematch");
}
async function copy(text: string, label: string) {
  try {
    if (navigator.clipboard && window.isSecureContext)
      await navigator.clipboard.writeText(text);
    else {
      const field = document.createElement("textarea");
      field.value = text;
      document.body.append(field);
      field.select();
      const ok = document.execCommand("copy");
      field.remove();
      if (!ok) throw Error();
    }
    toast(label + "已复制");
  } catch {
    error.value = "复制未完成，请使用下方邀请链接。";
  }
}
function toggleSound() {
  sound.value = !sound.value;
  save("splendor:sound", sound.value);
  if (sound.value) tap(true);
}
function clickSound(e: MouseEvent) {
  const target = e.target as Element;
  if (target.closest("button:not(:disabled)")) tap(sound.value);
}
onMounted(async () => {
  document.addEventListener("click", clickSound);
  const target = new URL(location.href).searchParams
    .get("room")
    ?.toUpperCase()
    .trim();
  if (target) {
    code.value = target;
    openModal("join");
    if (savedSeat(target)) await enterRoom("resume", target);
  }
});
watch([screen, room], () => {
  document.title =
    screen.value === "solo"
      ? "单人对战 · 璀璨宝石"
      : screen.value === "room"
        ? "好友房 " + (room.value?.code ?? "") + " · 璀璨宝石"
        : "璀璨宝石 · 游戏大厅";
});
watch(room, (current, previous) => {
  if (previous?.status === "finished" && current?.status === "lobby" && current.members.length < previous.members.length) {
    toast("已返回等候室，离线席位已释放。");
  }
});
onUnmounted(() => {
  document.removeEventListener("click", clickSound);
  clearTimeout(botTimer);
  clearTimeout(noticeTimer);
  disconnect();
});
</script>

<template>
  <div class="site">
    <header
      v-if="
        screen === 'home' || (screen === 'room' && (!room?.game || abandoned))
      "
      class="site-header"
    >
      <div class="header-inner">
        <button
          class="brand"
          aria-label="返回游戏大厅"
          @click="screen === 'room' ? openModal('leave') : home()"
        >
          <img src="/gem.svg" alt="" /><span>璀璨宝石</span>
        </button>
        <nav aria-label="主导航">
          <button
            class="nav-link"
            :class="{ current: screen === 'home' }"
            @click="screen === 'room' ? openModal('leave') : home()"
          >
            <LayoutGrid :size="16" />游戏大厅</button
          ><button class="nav-link" @click="openModal('rules')">
            <BookOpen :size="16" />玩法指南</button
          ><span class="nav-divider"></span
          ><button
            class="icon-button"
            :aria-label="sound ? '关闭音效' : '开启音效'"
            :title="sound ? '关闭音效' : '开启音效'"
            @click="toggleSound"
          >
            <component :is="sound ? Volume2 : VolumeX" :size="19" />
          </button>
        </nav>
      </div>
    </header>

    <main v-if="screen === 'home'" class="home-wrap">
      <section class="hero">
        <div class="hero-copy">
          <div class="edition"><span></span>经典基础版</div>
          <h1>璀璨宝石</h1>
          <div class="hero-en" lang="en">SPLENDOR</div>
          <p>收集宝石，发展商路，赢得贵族青睐。</p>
          <div class="hero-facts">
            <span><Users />2–4 人</span><i></i><span><Clock3 />约 30 分钟</span
            ><i></i><span><Crown />15 声望</span>
          </div>
        </div>
      </section>
      <section class="modes" aria-labelledby="mode-title">
        <div class="section-heading">
          <span class="heading-mark"></span>
          <h2 id="mode-title">选择游戏模式</h2>
        </div>
        <div class="mode-grid">
          <button
            v-for="m in modeCards"
            :key="m.key"
            class="mode-card"
            :class="'m-' + m.key"
            @click="m.key === 'solo' ? openSolo() : openModal(m.key)"
          >
            <div class="mode-art">
              <span class="mode-icon"
                ><component :is="m.icon" :size="19"
              /></span>
            </div>
            <div class="mode-body">
              <h3>{{ m.title }}</h3>
              <p>{{ m.text }}</p>
              <span class="mode-action"
                ><component
                  :is="
                    m.key === 'solo'
                      ? hasSolo
                        ? RotateCcw
                        : Play
                      : m.key === 'create'
                        ? Plus
                        : DoorOpen
                  "
                  :size="15"
                />{{
                  m.key === "solo" && hasSolo ? "继续上局" : m.action
                }}</span
              >
            </div>
          </button>
        </div>
      </section>
      <div class="resume-row" v-if="hasSolo || lastRoom">
        <button
          v-if="hasSolo"
          class="text-button"
          @click="openModal('newSolo')"
        >
          <RotateCcw :size="15" />重新开始单人局</button
        ><button
          v-if="lastRoom"
          class="text-button"
          :disabled="busy"
          @click="enterRoom('resume', lastRoom!)"
        >
          <DoorOpen :size="15" />返回房间 {{ lastRoom }}
        </button>
      </div>
      <div class="guide-row">
        <span class="guide-icon"><BookOpen :size="22" /></span>
        <div>
          <strong>第一次游玩？</strong>
          <p>了解四种回合行动与获胜条件。</p>
        </div>
        <button class="guide-button" @click="openModal('rules')">
          查看规则
        </button>
      </div>
    </main>

    <template v-else-if="screen === 'solo' && soloView"
      ><GameBoard
        :game="soloView"
        player-id="me"
        mode="solo"
        :message="error"
        @action="play"
        @leave="home"
        @rematch="rematch"
    /></template>
    <template v-else-if="screen === 'room' && room && seat">
      <div class="room-warning" v-if="!connected" role="status">
        <LoaderCircle :size="16" class="spin" />正在重新连接，已保留你的座位。
      </div>
      <div
        class="room-warning"
        v-else-if="room.status === 'playing' && lostPlayers.length"
      >
        <span v-if="pendingOfflinePlayers.length">
          {{ pendingOfflinePlayers.map((m) => m.name).join("、") }} 已掉线，满 60 秒或回合超时后由电脑托管。
        </span>
        <span v-else>离开或掉线的席位已由电脑托管，牌局可以继续。</span>
        <span>所有在线玩家都同意才会提前结束本局。</span>
        <button
          class="text-button"
          :disabled="busy || myMember?.endVote"
          @click="command('room:endVote')"
        >
          {{ myMember?.endVote ? "已同意结束" : "同意结束本局" }}
        </button>
      </div>
      <GameBoard
        v-if="room.game && !abandoned"
        :game="room.game"
        :player-id="seat.playerId"
        :room-code="room.code"
        :members="room.members"
        :turn-seconds="visibleTurnSeconds"
        :overlay-open="modal === 'leave'"
        :control-pending="controlPending"
        mode="room"
        :busy="busy || !connected"
        :message="error"
        @action="play"
        @leave="openModal('leave')"
        @rematch="rematch"
        @seat-control="switchSeatControl"
      />
      <section v-else class="lobby-pane">
        <div class="lobby-card">
          <div class="lobby-title">
            <div class="room-emblem"><Users :size="28" /></div>
            <div>
              <span class="lobby-kicker">{{
                abandoned ? "未完成对局" : "好友联机"
              }}</span>
              <h1>{{ abandoned ? "本局已结束" : "房间等候室" }}</h1>
            </div>
          </div>
          <div class="room-code">
            <div>
              <small>房间号</small><strong>{{ room.code }}</strong>
            </div>
            <button
              class="icon-button"
              title="复制房间号"
              aria-label="复制房间号"
              @click="copy(room.code, '房间号')"
            >
              <Copy :size="18" />
            </button>
          </div>
          <div class="invite-line">
            <input
              aria-label="邀请链接"
              :value="inviteUrl(room.code)"
              readonly
              @focus="($event.target as HTMLInputElement).select()"
            /><button
              class="plain-button"
              @click="copy(inviteUrl(room.code), '邀请链接')"
            >
              <Link2 :size="16" />复制邀请链接
            </button>
          </div>
          <h3 class="seats-title">
            玩家席位 <small>{{ room.members.length }} / 4</small>
          </h3>
          <ul class="seats">
            <li v-for="member in room.members" :key="member.id">
              <span class="seat-avatar"><UserRound :size="18" /></span
              ><b>{{ member.name }}</b
              ><small v-if="member.id === room.hostId">房主</small
              ><em v-if="member.id === seat.playerId">你</em
              ><span
                class="seat-state"
                :class="{
                  ready:
                    member.online &&
                    (member.ready || member.id === room.hostId),
                }"
                >{{
                  !member.online
                    ? "离线"
                    : member.id === room.hostId
                      ? "在线"
                      : member.ready
                        ? "已准备"
                        : "未准备"
                }}</span
              >
            </li>
            <li
              v-for="i in 4 - room.members.length"
              :key="'empty' + i"
              class="empty-seat"
            >
              <Plus :size="16" />等待好友加入
            </li>
          </ul>
          <p class="lobby-hint">
            {{
              abandoned
                ? "在线玩家已同意结束本局。"
                : isHost
                  ? lostPlayers.length ? "开始时仅保留在线玩家，至少需两人在线并准备。" : "至少两人入座，其他玩家准备好后即可开始。"
                  : "准备后等待房主开始游戏。"
            }}
          </p>
          <div class="lobby-buttons">
            <button class="plain-button" @click="openModal('leave')">
              <LogOut :size="16" />离开房间</button
            ><button
              v-if="abandoned"
              class="primary-button"
              :disabled="busy"
              @click="rematch"
            >
              再来一局</button
            ><button
              v-else-if="isHost"
              class="primary-button"
              :disabled="busy || !connected || !canStart"
              @click="command('room:start')"
            >
              <Play :size="16" />开始游戏</button
            ><button
              v-else
              class="primary-button"
              :disabled="busy || !connected"
              @click="command('room:ready', { ready: !myMember?.ready })"
            >
              <Check :size="16" />{{ myMember?.ready ? "取消准备" : "准备" }}
            </button>
          </div>
        </div>
      </section>
    </template>
    <section v-else class="lobby-pane">
      <p>正在恢复房间…</p>
      <button class="plain-button" @click="home">返回大厅</button>
    </section>
    <div v-if="error && !modal" class="toast err" role="alert">
      {{ error
      }}<button class="icon-button" aria-label="关闭提示" @click="error = ''">
        <X :size="15" />
      </button>
    </div>
    <div v-if="notice" role="status" class="toast">
      <Check :size="16" />{{ notice }}
    </div>
    <ModalShell
      v-if="modal"
      :title="
        modal === 'rules'
          ? '玩法指南'
          : modal === 'create'
            ? '创建好友房'
            : modal === 'join'
              ? '加入好友房'
              : modal === 'newSolo'
                ? '重新开始单人局？'
                : '离开牌桌？'
      "
      @close="closeModal"
    >
      <RuleBook v-if="modal === 'rules'" />
      <form
        v-else-if="modal === 'join' || modal === 'create'"
        class="entry-form"
        @submit.prevent="enterRoom(modal === 'create' ? 'create' : 'join')"
      >
        <label
          >你的昵称<input
            v-model="name"
            autocomplete="nickname"
            required
            maxlength="16"
            placeholder="输入昵称" /></label
        ><label v-if="modal === 'join'"
          >房间号<input
            v-model="code"
            required
            maxlength="6"
            minlength="6"
            placeholder="输入 6 位房间号"
            autocapitalize="characters"
            spellcheck="false"
            @input="code = code.trim().toUpperCase()"
        /></label>
        <p v-if="error" class="form-error" role="alert">{{ error }}</p>
        <button class="primary-button" :disabled="busy">
          <LoaderCircle v-if="busy" class="spin" :size="17" />{{
            busy ? "正在连接…" : modal === "create" ? "创建房间" : "加入房间"
          }}
        </button>
      </form>
      <div v-else-if="modal === 'newSolo'" class="confirm-body">
        <p>新对局会覆盖当前单人存档。</p>
        <div class="lobby-buttons">
          <button class="plain-button" @click="closeModal">继续保留</button
          ><button class="primary-button" @click="openSolo(true)">
            重新开始
          </button>
        </div>
      </div>
      <div v-else class="confirm-body">
        <TurnCountdown v-if="room?.status === 'playing'" class="leave-countdown" :seconds="visibleTurnSeconds" />
        <template v-if="room?.status === 'playing'">
          <p><strong>暂回大厅</strong>会保留座位。掉线满 60 秒或回合超时后，电脑会接手。托管期间回来可点「接管」。</p>
          <p><strong>离开房间</strong>后，电脑会立即接手并打完本局，这个座位将无法恢复。</p>
        </template>
        <p v-else>暂回大厅会保留座位。离开房间后，这个座位将无法恢复。</p>
        <p v-if="error" class="form-error">{{ error }}</p>
        <div class="lobby-buttons">
          <button
            class="plain-button"
            :disabled="busy || !connected"
            @click="
              perform(async () => {
                await leave();
                home();
              })
            "
          >
            离开房间</button
          ><button class="primary-button" :disabled="busy" @click="home">
            暂回大厅
          </button>
        </div>
      </div>
    </ModalShell>
  </div>
</template>
