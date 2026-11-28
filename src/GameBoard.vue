<script setup lang="ts">
import { computed, ref, watch, watchEffect } from 'vue'
import { ArrowLeft, Bot, CircleHelp, Crown, Gem, Layers, List, Minus, Plus, Sparkles, Trophy, X } from 'lucide-vue-next'
import type { BotReason, RoomMember } from '../server/protocol'
import {
  COLORS,
  defaultPayment,
  type Card,
  type Color,
  type GameAction,
  type GameView,
  type Level,
  type Token,
  type Tokens,
} from '../shared/game'
import BoardCard from './BoardCard.vue'
import BoardGem from './BoardGem.vue'
import type { SeatControl } from './room'
import TurnCountdown from './TurnCountdown.vue'

const props = defineProps<{
  game: GameView
  playerId: string
  mode: 'solo' | 'room'
  busy?: boolean
  roomCode?: string
  members?: RoomMember[]
  turnSeconds?: number | null
  overlayOpen?: boolean
  controlPending?: SeatControl | null
  message?: string
}>()

const emit = defineEmits<{
  action: [action: GameAction]
  leave: []
  rematch: []
  seatControl: [control: SeatControl]
}>()

const names: Record<Token, string> = {
  white: '白',
  blue: '蓝',
  green: '绿',
  red: '红',
  black: '黑',
  gold: '黄金',
}
const tokenTypes = [...COLORS, 'gold'] as const
const levels = [3, 2, 1] as const
const numerals = { 1: 'I', 2: 'II', 3: 'III' }
const levelNames = { 1: '一级', 2: '二级', 3: '三级' }
const artRoot = new URL(`${import.meta.env.BASE_URL}art/`, document.baseURI).href
const emptyTokens = (): Tokens => ({ white: 0, blue: 0, green: 0, red: 0, black: 0, gold: 0 })
const countTokens = (tokens: Tokens) => tokenTypes.reduce((sum, token) => sum + tokens[token], 0)
const tokenLabel = (token: Token) => token === 'gold' ? '黄金' : `${names[token]}色宝石`

const me = computed(() => props.game.players.find(player => player.id === props.playerId))
const activePlayer = computed(() => props.game.players[props.game.turn])
const membersById = computed(() => new Map(props.members?.map(member => [member.id, member])))
const activeMember = computed(() => membersById.value.get(activePlayer.value?.id))
const myMember = computed(() => {
  if (props.mode !== 'room' || props.game.phase === 'finished') return null
  const member = membersById.value.get(props.playerId)
  return member && !member.left ? member : null
})
const myHosting = computed(() => myMember.value?.controller === 'bot' ? myMember.value : null)
const myTurn = computed(() => props.game.phase !== 'finished' && activePlayer.value?.id === props.playerId)
const canControlTurn = computed(() => myTurn.value && !myHosting.value && props.controlPending !== 'delegate' && props.turnSeconds !== 0)
const canAct = computed(() => canControlTurn.value && props.game.phase === 'action')
const choiceBlocked = computed(() => !canControlTurn.value || props.busy)
const canReserve = computed(() => canAct.value && !!me.value && me.value.reservedCount < 3)
const hostingReason: Record<BotReason, string> = { left: '已离开', offline: '掉线', timeout: '超时', manual: '手动开启' }
const memberStatus = computed(() => Object.fromEntries((props.members ?? []).map(member => {
  if (member.controller === 'bot') {
    return [member.id, member.botReason ? `电脑托管 · ${hostingReason[member.botReason]}` : '电脑托管']
  }
  return [member.id, member.online ? '' : '等待重连']
})))
const marketCards = computed(() => props.game.market.flat().filter((card): card is Card => card !== null))
const affordableCards = computed(() => {
  const player = me.value
  if (!player) return new Set<string>()
  const cards = [...marketCards.value, ...player.reserved]
  return new Set(cards.filter(card => defaultPayment(player, card) !== null).map(card => card.id))
})

const takeMode = ref<'different' | 'same'>('different')
const takeSelection = ref<Color[]>([])
const availableColors = computed(() => COLORS.filter(color => props.game.bank[color] > 0))
const requiredColors = computed(() => Math.min(3, availableColors.value.length))
const hasPair = computed(() => COLORS.some(color => props.game.bank[color] >= 4))
const canTake = computed(() => {
  if (!canAct.value || props.busy) return false
  if (takeMode.value === 'same') return takeSelection.value.length === 2
  return requiredColors.value > 0 && takeSelection.value.length === requiredColors.value
})
const canPass = computed(() => {
  const hasReservableCard = marketCards.value.length > 0 || props.game.deckCounts.some(count => count > 0)
  return canAct.value && availableColors.value.length === 0 && affordableCards.value.size === 0
    && (!canReserve.value || !hasReservableCard)
})

function setTakeMode(mode: 'different' | 'same') {
  if (mode === takeMode.value) return
  takeMode.value = mode
  takeSelection.value = []
}

function canSelectColor(color: Color) {
  if (!canAct.value || props.busy) return false
  if (takeMode.value === 'same') return props.game.bank[color] >= 4
  return props.game.bank[color] > 0
    && (takeSelection.value.includes(color) || takeSelection.value.length < requiredColors.value)
}

function selectColor(color: Color) {
  if (!canSelectColor(color)) return
  if (takeSelection.value.includes(color)) {
    takeSelection.value = takeSelection.value.filter(selected => selected !== color)
  } else if (takeMode.value === 'same') {
    takeSelection.value = [color, color]
  } else {
    takeSelection.value = [...takeSelection.value, color]
  }
}

function submitTake() {
  if (canTake.value) emit('action', { type: 'take', colors: [...takeSelection.value] })
}

const selectedCard = ref<{ id: string; source: 'market' | 'reserved' } | null>(null)
const selectedDeck = ref<Level | null>(null)
const helpOpen = ref(false)
const resultsOpen = ref(true)
const panel = ref<HTMLDialogElement | null>(null)
const goldAllocation = ref<Tokens>(emptyTokens())
const discardDraft = ref<Tokens>(emptyTokens())

const currentCard = computed(() => {
  const selected = selectedCard.value
  if (!selected) return null
  const cards = selected.source === 'market' ? marketCards.value : me.value?.reserved
  return cards?.find(card => card.id === selected.id) ?? null
})

const dialog = computed(() => {
  if (myTurn.value && !myHosting.value && props.game.phase === 'discard') return 'discard'
  if (myTurn.value && !myHosting.value && props.game.phase === 'noble') return 'noble'
  if (props.game.phase === 'finished' && resultsOpen.value) return 'results'
  if (helpOpen.value) return 'help'
  if (currentCard.value) return 'card'
  if (selectedDeck.value !== null) return 'deck'
  return null
})
const requiresChoice = computed(() => dialog.value === 'discard' || dialog.value === 'noble')
const boardClock = computed(() => dialog.value || props.overlayOpen ? null : (props.turnSeconds ?? null))
const controlLabel = computed(() => {
  if (myHosting.value?.takeoverPending) return '已登记接管'
  if (props.controlPending === 'delegate') return '托管中…'
  if (props.controlPending === 'takeover') return '接管中…'
  return myHosting.value ? '接管' : '托管'
})

watchEffect(() => {
  const element = panel.value
  const current = dialog.value
  if (!element) return
  if (!current) {
    if (element.open) element.close()
    return
  }
  if (!element.open) element.showModal()
  element.querySelector('h2')?.focus()
}, { flush: 'post' })

watch([() => props.game.revision, () => props.playerId], () => {
  if (currentCard.value) setDefaultGold(currentCard.value)
  else selectedCard.value = null
  selectedDeck.value = null
  takeMode.value = 'different'
  takeSelection.value = []
  discardDraft.value = emptyTokens()
  resultsOpen.value = true
})

watch(() => !!myHosting.value, hosted => {
  if (!hosted) return
  closeDialog()
  takeMode.value = 'different'
  takeSelection.value = []
  discardDraft.value = emptyTokens()
})

function closeDialog() {
  if (requiresChoice.value) return
  if (dialog.value === 'results') resultsOpen.value = false
  helpOpen.value = false
  selectedCard.value = null
  selectedDeck.value = null
}

function setDefaultGold(card: Card) {
  const player = me.value
  if (!player) return
  let goldLeft = player.tokens.gold
  const gold = emptyTokens()
  for (const color of COLORS) {
    const due = Math.max(0, card.cost[color] - player.bonuses[color])
    gold[color] = Math.min(goldLeft, Math.max(0, due - player.tokens[color]))
    goldLeft -= gold[color]
  }
  goldAllocation.value = gold
}

function openCard(card: Card, source: 'market' | 'reserved') {
  setDefaultGold(card)
  selectedCard.value = { id: card.id, source }
}

function cardDescription(card: Card) {
  const costs = COLORS.filter(color => card.cost[color] > 0)
    .map(color => `${card.cost[color]} 枚${tokenLabel(color)}`).join('、')
  return `${levelNames[card.level]}，${names[card.color]}色折扣，${card.points} 分，标价 ${costs || '0'}`
}

const costs = computed(() => {
  const card = currentCard.value
  const player = me.value
  if (!card || !player) return []
  return COLORS.filter(color => card.cost[color] > 0).map(color => {
    const base = card.cost[color]
    const discount = Math.min(base, player.bonuses[color])
    const due = base - discount
    const gold = goldAllocation.value[color]
    const own = player.tokens[color]
    const colored = Math.min(due - gold, own)
    return { color, base, discount, due, gold, own, colored, missing: due - gold - colored }
  })
})
const goldUsed = computed(() => costs.value.reduce((total, row) => total + row.gold, 0))
const missingTokens = computed(() => costs.value.reduce((total, row) => total + row.missing, 0))
const canBuyCard = computed(() => canAct.value && currentCard.value !== null
  && affordableCards.value.has(currentCard.value.id) && missingTokens.value === 0 && !props.busy)

function canAdjustGold(row: (typeof costs.value)[number], step: -1 | 1) {
  if (!canBuyCard.value || !me.value) return false
  if (step === 1) return row.colored > 0 && goldUsed.value < me.value.tokens.gold
  return row.gold > 0 && row.colored < row.own
}

function adjustGold(row: (typeof costs.value)[number], step: -1 | 1) {
  if (canAdjustGold(row, step)) goldAllocation.value[row.color] += step
}

function submitPurchase() {
  if (!canBuyCard.value || !currentCard.value) return
  const payment = emptyTokens()
  payment.gold = goldUsed.value
  for (const row of costs.value) payment[row.color] = row.colored
  emit('action', { type: 'buy', cardId: currentCard.value.id, payment })
}

function reserveMarketCard() {
  if (canReserve.value && !props.busy && currentCard.value && selectedCard.value?.source === 'market') {
    emit('action', { type: 'reserve', cardId: currentCard.value.id })
  }
}

function reserveDeckCard() {
  const level = selectedDeck.value
  if (level !== null && canReserve.value && !props.busy && props.game.deckCounts[level - 1] > 0) {
    emit('action', { type: 'reserveDeck', level })
  }
}

const discardNeeded = computed(() => Math.max(0, me.value ? countTokens(me.value.tokens) - 10 : 0))
const discardCount = computed(() => countTokens(discardDraft.value))

function adjustDiscard(token: Token, step: -1 | 1) {
  if (choiceBlocked.value || !me.value) return
  const next = discardDraft.value[token] + step
  if (next >= 0 && next <= me.value.tokens[token] && discardCount.value + step <= discardNeeded.value) {
    discardDraft.value[token] = next
  }
}

function submitDiscard() {
  if (dialog.value === 'discard' && discardCount.value === discardNeeded.value && !choiceBlocked.value) {
    emit('action', { type: 'discard', tokens: { ...discardDraft.value } })
  }
}

function chooseNoble(nobleId: string) {
  if (dialog.value === 'noble' && !choiceBlocked.value) emit('action', { type: 'noble', nobleId })
}

const eligibleNobles = computed(() => {
  const player = me.value
  return player ? props.game.nobles.filter(noble => COLORS.every(color => player.bonuses[color] >= noble.cost[color])) : []
})

const turnHeading = computed(() => {
  if (props.game.phase === 'finished') return '本局结束'
  if (activeMember.value?.controller === 'bot') {
    return myTurn.value ? '电脑正在替你行动' : `电脑正在替 ${activePlayer.value?.name ?? '其他玩家'} 行动`
  }
  if (myTurn.value) return '轮到你了'
  return `轮到 ${activePlayer.value?.name ?? '其他玩家'}`
})
const turnDetail = computed(() => {
  if (props.game.phase === 'finished') return ''
  if (myHosting.value?.takeoverPending) return '电脑完成当前回合后自动接管'
  if (myHosting.value && !myTurn.value) return '你的座位由电脑托管'
  if (props.game.phase === 'discard') return canControlTurn.value ? '请退回多余的筹码' : '正在退回多余的筹码'
  if (props.game.phase === 'noble') return canControlTurn.value ? '请选择一位贵族' : '正在选择来访的贵族'
  if (canPass.value) return '当前可以跳过回合'
  return canControlTurn.value ? '拿筹码、购买或预留一张牌' : ''
})
const remainingPlayers = computed(() => {
  const { players, turn, first, finalRound, phase } = props.game
  if (!finalRound || phase === 'finished' || players.length === 0) return []
  const offset = (turn - first + players.length) % players.length
  return Array.from({ length: players.length - offset }, (_, index) => {
    const player = players[(turn + index) % players.length]
    return player.id === props.playerId ? '你' : player.name
  })
})

const results = computed(() => props.game.players.map(player => ({
  player,
  cardPoints: player.purchased.reduce((sum, card) => sum + card.points, 0),
  noblePoints: player.nobles.reduce((sum, noble) => sum + noble.points, 0),
  won: props.game.winners.includes(player.id),
})).sort((a, b) => b.player.points - a.player.points || a.player.purchased.length - b.player.purchased.length))
const winners = computed(() => results.value.filter(result => result.won).map(({ player }) => player.name))
</script>

<template>
  <main v-if="me" class="board-shell">
    <header class="board-top">
      <div class="board-top-start">
        <button class="board-button quiet back-button" type="button" @click="emit('leave')">
          <ArrowLeft :size="17" aria-hidden="true" /> 返回
        </button>
        <span class="board-mode">{{ mode === 'solo' ? '单人对战' : '好友房' }}</span>
        <span v-if="mode === 'room' && roomCode" class="board-code">{{ roomCode }}</span>
      </div>
      <button class="board-button quiet" type="button" @click="helpOpen = true">
        <CircleHelp :size="17" aria-hidden="true" /> 玩法
      </button>
    </header>

    <section class="turn-banner" :class="{
      'own-turn': myTurn && !myHosting,
      'pinned-turn': turnSeconds != null || myMember,
    }">
      <div class="turn-symbol">
        <Trophy v-if="game.phase === 'finished'" :size="24" aria-hidden="true" />
        <Sparkles v-else :size="24" aria-hidden="true" />
      </div>
      <div class="turn-copy" aria-live="polite">
        <div class="round-label">
          第 {{ game.round }} 轮 <span v-if="remainingPlayers.length" class="final-tag">最后一轮</span>
        </div>
        <h1>{{ turnHeading }}</h1>
        <p v-if="turnDetail">{{ turnDetail }}</p>
        <p v-if="message && !dialog && !overlayOpen" class="board-alert" role="alert">{{ message }}</p>
      </div>
      <div
        v-if="(mode === 'room' && game.phase !== 'finished') || remainingPlayers.length"
        class="turn-notes"
        :class="{ 'turn-notes-idle': boardClock === null && !remainingPlayers.length }"
      >
        <TurnCountdown v-if="mode === 'room' && game.phase !== 'finished'" :seconds="boardClock" />
        <p v-if="remainingPlayers.length" class="remaining-players">本轮待行动 · {{ remainingPlayers.join('、') }}</p>
      </div>
      <button v-if="game.phase === 'finished'" class="board-button primary" type="button" @click="resultsOpen = true">查看结算</button>
      <button
        v-if="myMember"
        class="board-button seat-control"
        :class="myHosting ? 'primary' : 'secondary'"
        type="button"
        :disabled="busy || !!myHosting?.takeoverPending"
        @click="emit('seatControl', myHosting ? 'takeover' : 'delegate')"
      ><Bot :size="17" aria-hidden="true" /> {{ controlLabel }}</button>
    </section>

    <div class="board-grid">
      <div class="playfield">
        <section class="board-panel bank-panel" aria-labelledby="bank-title">
          <header class="board-section-header">
            <h2 id="bank-title"><Gem :size="17" aria-hidden="true" /> 公共筹码</h2>
            <div v-if="canAct && requiredColors > 0" class="take-mode" role="group" aria-label="拿筹码方式">
              <button type="button" :aria-pressed="takeMode === 'different'" :disabled="busy" @click="setTakeMode('different')">不同色</button>
              <button
                type="button"
                :aria-pressed="takeMode === 'same'"
                :disabled="!hasPair || busy"
                :title="hasPair ? '任选一种库存至少有 4 枚的宝石' : '同色库存至少有 4 枚时可用'"
                @click="setTakeMode('same')"
              >同色两枚</button>
            </div>
          </header>
          <div class="bank-grid" role="group" aria-label="公共库存">
            <button
              v-for="color in COLORS"
              :key="color"
              class="bank-token"
              :class="{ 'token-picked': takeSelection.includes(color) }"
              :disabled="!canSelectColor(color)"
              :aria-label="`${tokenLabel(color)}，库存 ${game.bank[color]} 枚`"
              :aria-pressed="takeSelection.includes(color)"
              type="button"
              @click="selectColor(color)"
            >
              <BoardGem :color="color" />
              <strong>{{ game.bank[color] }}</strong>
              <span>{{ names[color] }}</span>
            </button>
            <div class="bank-token bank-gold" title="预留卡牌时可拿 1 枚黄金">
              <BoardGem color="gold" />
              <strong>{{ game.bank.gold }}</strong>
              <span>黄金</span>
            </div>
          </div>
          <div v-if="canAct && (requiredColors > 0 || canPass)" class="bank-footer">
            <template v-if="requiredColors > 0">
              <span aria-live="polite">已选 {{ takeSelection.length }} / {{ takeMode === 'same' ? 2 : requiredColors }} 枚</span>
              <button type="button" class="board-button primary" :disabled="!canTake" @click="submitTake">确认拿筹码</button>
            </template>
            <button v-else type="button" class="board-button secondary" :disabled="busy" @click="emit('action', { type: 'pass' })">跳过回合</button>
          </div>
          <div class="bank-personal ledger-row">
            <span class="ledger-label">我的筹码</span>
            <span
              v-for="color in tokenTypes"
              :key="color"
              class="resource-count"
              :class="{ 'resource-zero': me.tokens[color] === 0 }"
              :aria-label="`${tokenLabel(color)}筹码 ${me.tokens[color]}`"
            ><BoardGem :color="color" /> {{ me.tokens[color] }}</span>
          </div>
        </section>

        <section class="board-panel patron-panel" aria-labelledby="noble-title">
          <header class="board-section-header">
            <h2 id="noble-title"><Crown :size="17" aria-hidden="true" /> 贵族</h2>
          </header>
          <div v-if="game.nobles.length" class="noble-grid">
            <div v-for="noble in game.nobles" :key="noble.id" class="noble-tile">
              <img class="noble-portrait" :src="`${artRoot}${noble.id}.webp`" alt="" />
              <span class="noble-points" :aria-label="`声望 ${noble.points} 分`"><Crown :size="15" aria-hidden="true" />{{ noble.points }}</span>
              <span class="noble-cost">
                <span v-for="color in COLORS.filter(color => noble.cost[color] > 0)" :key="color" class="resource-count" :aria-label="`${names[color]}色折扣 ${noble.cost[color]}`">
                  <BoardGem :color="color" /> {{ noble.cost[color] }}
                </span>
              </span>
            </div>
          </div>
          <p v-else class="panel-empty">贵族已全部来访</p>
        </section>

        <section class="board-panel market-panel" aria-labelledby="market-title">
          <header class="board-section-header">
            <h2 id="market-title"><Layers :size="17" aria-hidden="true" /> 发展卡市场</h2>
            <span v-if="canAct && affordableCards.size" class="affordability-hint"><i /> 绿色粗框表示可购买</span>
          </header>
          <div v-for="level in levels" :key="level" class="market-row">
            <button
              type="button"
              class="deck-card"
              :data-level="level"
              :aria-label="`预留${levelNames[level]}牌堆顶牌，余 ${game.deckCounts[level - 1]} 张`"
              :disabled="!canReserve || !game.deckCounts[level - 1] || busy"
              @click="selectedDeck = level"
            >
              <small>{{ levelNames[level] }}</small>
              <strong>{{ numerals[level] }}</strong>
              <span>{{ game.deckCounts[level - 1] }} 张</span>
            </button>
            <template v-for="(card, index) in game.market[level - 1]" :key="card?.id ?? `empty-${index}`">
              <BoardCard
                v-if="card"
                :card="card"
                :label="cardDescription(card)"
                :affordable="canAct && affordableCards.has(card.id)"
                @select="openCard(card, 'market')"
              />
              <div v-else class="empty-card"><span>空位</span></div>
            </template>
          </div>
        </section>
      </div>

      <aside class="board-sidebar">
        <section class="board-panel player-panel" aria-labelledby="players-title">
          <header class="board-section-header">
            <h2 id="players-title"><Trophy :size="17" aria-hidden="true" /> 玩家</h2>
            <span class="mini-label">{{ game.players.length }} 人</span>
          </header>
          <ul class="players-list">
            <li
              v-for="(player, index) in game.players"
              :key="player.id"
              class="player-tile"
              :class="{ 'current-player': player.id === activePlayer?.id && game.phase !== 'finished' }"
            >
              <div class="player-top">
                <span class="seat-number" :aria-label="`${index + 1} 号座位`">{{ index + 1 }}</span>
                <div class="player-ident">
                  <strong>{{ player.name }}</strong>
                  <span v-if="player.id === playerId && player.name !== '你'" class="own-label">你</span>
                  <span v-if="index === game.first" class="first-seat">先手</span>
                  <span
                    v-if="memberStatus[player.id]"
                    class="player-status"
                    :class="{ hosted: membersById.get(player.id)?.controller === 'bot' }"
                  >{{ memberStatus[player.id] }}</span>
                </div>
                <span class="player-score"><strong>{{ player.points }}</strong> 分</span>
              </div>
              <div class="ledger">
                <div class="ledger-row">
                  <span class="ledger-label">筹码</span>
                  <span
                    v-for="color in tokenTypes"
                    :key="color"
                    class="resource-count"
                    :class="{ 'resource-zero': player.tokens[color] === 0 }"
                    :aria-label="`${tokenLabel(color)}筹码 ${player.tokens[color]}`"
                  ><BoardGem :color="color" /> {{ player.tokens[color] }}</span>
                </div>
                <div class="ledger-row">
                  <span class="ledger-label">折扣</span>
                  <span
                    v-for="color in COLORS"
                    :key="color"
                    class="resource-count"
                    :class="{ 'resource-zero': player.bonuses[color] === 0 }"
                    :aria-label="`${names[color]}色折扣 ${player.bonuses[color]}`"
                  ><BoardGem :color="color" /> {{ player.bonuses[color] }}</span>
                </div>
              </div>
              <div class="player-footer">
                <span>已购 {{ player.purchased.length }}</span>
                <span>贵族 {{ player.nobles.length }}</span>
                <span>预留 {{ player.reservedCount }}</span>
              </div>
            </li>
          </ul>
        </section>

        <section class="board-panel reserved-panel" aria-labelledby="reserved-title">
          <header class="board-section-header">
            <h2 id="reserved-title"><Layers :size="17" aria-hidden="true" /> 我的预留</h2>
            <span class="mini-label">{{ me.reservedCount }} / 3</span>
          </header>
          <div v-if="me.reserved.length" class="reserved-grid">
            <BoardCard
              v-for="card in me.reserved"
              :key="card.id"
              :card="card"
              :label="cardDescription(card)"
              :affordable="canAct && affordableCards.has(card.id)"
              @select="openCard(card, 'reserved')"
            />
          </div>
          <p v-else class="panel-empty">暂无预留牌</p>
        </section>

        <details class="board-panel history-panel" open>
          <summary class="board-section-header"><span><List :size="17" aria-hidden="true" /> 最近行动</span></summary>
          <ul v-if="game.log.length" class="history-list">
            <li v-for="(entry, index) in game.log.slice(0, 6)" :key="`${index}-${entry}`">{{ entry }}</li>
          </ul>
          <p v-else class="panel-empty">还没有行动</p>
        </details>
      </aside>
    </div>

    <dialog ref="panel" class="board-dialog" aria-labelledby="board-dialog-title" @cancel.prevent="closeDialog">
      <div v-if="dialog" class="dialog-contents">
        <button v-if="!requiresChoice" class="close-dialog" type="button" aria-label="关闭" @click="closeDialog">
          <X :size="21" aria-hidden="true" />
        </button>
        <TurnCountdown
          v-if="mode === 'room' && game.phase !== 'finished' && !overlayOpen"
          class="dialog-countdown"
          :seconds="turnSeconds ?? null"
        />

        <template v-if="dialog === 'card' && currentCard">
          <h2 id="board-dialog-title" tabindex="-1">{{ levelNames[currentCard.level] }}发展卡</h2>
          <div class="card-meta">
            <span><BoardGem :color="currentCard.color" /> {{ names[currentCard.color] }}色永久折扣 +1</span>
            <span><Trophy :size="15" aria-hidden="true" /> 声望 +{{ currentCard.points }}</span>
            <span v-if="selectedCard?.source === 'reserved'">我的预留牌</span>
          </div>
          <table v-if="costs.length" class="price-table">
            <thead>
              <tr><th scope="col">颜色</th><th scope="col">标价</th><th scope="col">折扣</th><th scope="col">应付</th><th scope="col">筹码</th><th scope="col">用黄金</th></tr>
            </thead>
            <tbody>
              <tr v-for="row in costs" :key="row.color">
                <th scope="row"><BoardGem :color="row.color" /> {{ names[row.color] }}</th>
                <td>{{ row.base }}</td>
                <td>{{ row.discount ? `−${row.discount}` : '0' }}</td>
                <td>{{ row.due }}</td>
                <td>{{ row.colored }} <small v-if="row.missing" class="missing-cost">缺 {{ row.missing }}</small></td>
                <td>
                  <div class="stepper">
                    <button
                      type="button"
                      :aria-label="`减少 1 枚用于${names[row.color]}色费用的黄金`"
                      :disabled="!canAdjustGold(row, -1)"
                      @click="adjustGold(row, -1)"
                    ><Minus :size="13" aria-hidden="true" /></button>
                    <output>{{ row.gold }}</output>
                    <button
                      type="button"
                      :aria-label="`多用 1 枚黄金支付${names[row.color]}色费用`"
                      :disabled="!canAdjustGold(row, 1)"
                      @click="adjustGold(row, 1)"
                    ><Plus :size="13" aria-hidden="true" /></button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
          <div class="payment-note">
            <span><BoardGem color="gold" /> 使用黄金 {{ goldUsed }} / {{ me.tokens.gold }} 枚</span>
            <span v-if="missingTokens" class="missing-cost">还缺 {{ missingTokens }} 枚筹码</span>
            <span v-else-if="costs.every(row => row.due === 0)" class="payment-ready">折扣已抵扣全部费用</span>
          </div>
          <div v-if="canAct" class="dialog-buttons">
            <button
              v-if="selectedCard?.source === 'market'"
              class="board-button secondary"
              type="button"
              :disabled="!canReserve || busy"
              @click="reserveMarketCard"
            >{{ canReserve ? '预留' : '预留已满' }}</button>
            <button class="board-button primary" type="button" :disabled="!canBuyCard" @click="submitPurchase">购买</button>
          </div>
        </template>

        <template v-else-if="dialog === 'deck' && selectedDeck !== null">
          <h2 id="board-dialog-title" tabindex="-1">盲抽{{ levelNames[selectedDeck] }}发展卡</h2>
          <p class="dialog-description">预留牌堆顶 1 张，牌面只有你能看见。</p>
          <p class="dialog-description"><BoardGem color="gold" /> {{ game.bank.gold ? '同时拿 1 枚黄金。' : '公共库存的黄金已用完。' }}</p>
          <div class="dialog-buttons">
            <button class="board-button secondary" type="button" @click="closeDialog">取消</button>
            <button class="board-button primary" type="button" :disabled="!canReserve || !game.deckCounts[selectedDeck - 1] || busy" @click="reserveDeckCard">确认预留</button>
          </div>
        </template>

        <template v-else-if="dialog === 'discard'">
          <h2 id="board-dialog-title" tabindex="-1">退回 {{ discardNeeded }} 枚筹码</h2>
          <p class="dialog-description">回合结束时最多持有 10 枚筹码，黄金也计入。</p>
          <div class="discard-list">
            <div v-for="token in tokenTypes" :key="token" class="discard-row">
              <span><BoardGem :color="token" /> {{ tokenLabel(token) }}</span>
              <span class="mini-label">持有 {{ me.tokens[token] }}</span>
              <div class="stepper">
                <button
                  type="button"
                  :aria-label="`减少退回 1 枚${tokenLabel(token)}`"
                  :disabled="!discardDraft[token] || choiceBlocked"
                  @click="adjustDiscard(token, -1)"
                ><Minus :size="16" aria-hidden="true" /></button>
                <output>{{ discardDraft[token] }}</output>
                <button
                  type="button"
                  :aria-label="`多退回 1 枚${tokenLabel(token)}`"
                  :disabled="discardCount >= discardNeeded || discardDraft[token] >= me.tokens[token] || choiceBlocked"
                  @click="adjustDiscard(token, 1)"
                ><Plus :size="16" aria-hidden="true" /></button>
              </div>
            </div>
          </div>
        </template>

        <template v-else-if="dialog === 'noble'">
          <h2 id="board-dialog-title" tabindex="-1">选择一位贵族</h2>
          <p class="dialog-description">你同时满足数位贵族的条件，这回合可接待其中一位。</p>
          <div class="noble-choice-list">
            <button
              v-for="noble in eligibleNobles"
              :key="noble.id"
              class="noble-tile noble-choice"
              type="button"
              :disabled="choiceBlocked"
              @click="chooseNoble(noble.id)"
            >
              <img class="noble-portrait" :src="`${artRoot}${noble.id}.webp`" alt="" />
              <span class="noble-points"><Crown :size="17" aria-hidden="true" /> {{ noble.points }} 分</span>
              <span class="noble-cost">
                <span v-for="color in COLORS.filter(color => noble.cost[color] > 0)" :key="color" class="resource-count" :aria-label="`${names[color]}色折扣 ${noble.cost[color]}`">
                  <BoardGem :color="color" /> {{ noble.cost[color] }}
                </span>
              </span>
              <span class="choose-noble">接待</span>
            </button>
          </div>
        </template>

        <template v-else-if="dialog === 'results'">
          <h2 id="board-dialog-title" tabindex="-1">本局结算</h2>
          <p class="winners-note"><Trophy :size="21" aria-hidden="true" /> {{ winners.join('、') }}{{ winners.length > 1 ? ' 共享胜利' : ' 获胜' }}</p>
          <table class="price-table result-table">
            <thead>
              <tr><th scope="col">玩家</th><th scope="col">发展卡分</th><th scope="col">贵族分</th><th scope="col">总分</th><th scope="col">已购卡</th></tr>
            </thead>
            <tbody>
              <tr v-for="result in results" :key="result.player.id" :class="{ winner: result.won }">
                <th scope="row">{{ result.player.name }}</th>
                <td>{{ result.cardPoints }}</td>
                <td>{{ result.noblePoints }}</td>
                <td><strong>{{ result.player.points }}</strong></td>
                <td>{{ result.player.purchased.length }}</td>
              </tr>
            </tbody>
          </table>
          <div class="dialog-buttons">
            <button class="board-button secondary" type="button" @click="closeDialog">查看牌桌</button>
            <button class="board-button primary" type="button" :disabled="busy" @click="emit('rematch')">再来一局</button>
          </div>
        </template>

        <template v-else-if="dialog === 'help'">
          <h2 id="board-dialog-title" tabindex="-1">牌桌玩法</h2>
          <ul class="rule-list">
            <li><strong>拿筹码</strong>　从有库存的普通宝石里选 3 种，各拿 1 枚。库存不到 3 种时选全。同色库存至少 4 枚时，可以改拿该色 2 枚。</li>
            <li><strong>买发展卡</strong>　每张牌提供 1 个永久折扣，部分牌同时带来声望。费用先减折扣，黄金可以代替任何颜色的普通筹码。</li>
            <li><strong>预留发展卡</strong>　可以挑市场明牌，也能从任一级牌堆盲抽 1 张。库存有黄金时同时拿 1 枚，每人最多预留 3 张。</li>
            <li><strong>回合收尾</strong>　超出 10 枚就退回多余筹码。符合条件时贵族会来访，每回合最多获得一位。</li>
            <li v-if="mode === 'room'"><strong>联机限时与托管</strong>　每回合 60 秒，最后 20 秒显示倒计时。对局中随时可点「托管」让电脑代打，超时后也会自动托管。点「接管」可取回座位。</li>
            <li><strong>结束条件</strong>　有人达到 15 分后打完当轮。总分最高者胜，同分者比较已购发展卡张数，少者胜。依然相同则共享胜利。</li>
          </ul>
          <div class="dialog-buttons">
            <button class="board-button primary" type="button" @click="closeDialog">回到牌桌</button>
          </div>
        </template>
        <div v-if="requiresChoice" class="dialog-buttons">
          <button class="board-button quiet pause-choice" type="button" @click="emit('leave')">暂时离开</button>
          <button v-if="myMember" class="board-button secondary" type="button" :disabled="busy" @click="emit('seatControl', 'delegate')">
            <Bot :size="17" aria-hidden="true" /> {{ controlLabel }}
          </button>
          <template v-if="dialog === 'discard'">
            <span class="mini-label" aria-live="polite">{{ discardCount }} / {{ discardNeeded }} 枚</span>
            <button class="board-button primary" type="button" :disabled="discardCount !== discardNeeded || choiceBlocked" @click="submitDiscard">确认退筹码</button>
          </template>
        </div>
        <p v-if="message" class="board-alert" role="alert">{{ message }}</p>
      </div>
    </dialog>
  </main>
</template>

<style scoped src="./game-board.css"></style>
