import { DEVELOPMENT_CARDS, NOBLES } from './data.js'

/** Start a match with the standard research-verified deck. */
export function createGame(players: { id: string; name: string }[], first?: number): GameState {
  return createGameWithCatalog(players, DEVELOPMENT_CARDS, NOBLES, first)
}

export const COLORS = ['white', 'blue', 'green', 'red', 'black'] as const
export type Color = (typeof COLORS)[number]
export type Token = Color | 'gold'
export type Tokens = Record<Token, number>
export type Level = 1 | 2 | 3

export interface Card {
  id: string
  level: Level
  color: Color
  points: number
  cost: Record<Color, number>
}

export interface Noble {
  id: string
  points: number
  cost: Record<Color, number>
}

export interface PlayerView {
  id: string
  name: string
  tokens: Tokens
  bonuses: Record<Color, number>
  points: number
  purchased: Card[]
  nobles: Noble[]
  reservedCount: number
  reserved: Card[]
}

export interface GameView {
  players: PlayerView[]
  market: (Card | null)[][]
  deckCounts: number[]
  bank: Tokens
  nobles: Noble[]
  turn: number
  first: number
  round: number
  finalRound: boolean
  phase: 'action' | 'discard' | 'noble' | 'finished'
  winners: string[]
  log: string[]
  revision: number
}

export type GameAction =
  | { type: 'take'; colors: Color[] }
  | { type: 'buy'; cardId: string; payment: Tokens }
  | { type: 'reserve'; cardId: string }
  | { type: 'reserveDeck'; level: Level }
  | { type: 'discard'; tokens: Tokens }
  | { type: 'noble'; nobleId: string }
  | { type: 'pass' }

interface PlayerState {
  id: string
  name: string
  tokens: Tokens
  purchased: Card[]
  nobles: Noble[]
  reserved: Card[]
}

interface GameState {
  players: PlayerState[]
  market: (Card | null)[][]
  decks: Card[][]
  bank: Tokens
  nobles: Noble[]
  turn: number
  first: number
  round: number
  finalRound: boolean
  phase: GameView['phase']
  winners: string[]
  log: string[]
  revision: number
}

type Seat = Pick<PlayerState, 'id' | 'name'>

const TOKEN_TYPES = [...COLORS, 'gold'] as const
const LEVELS = [1, 2, 3] as const
const LEVEL_NAME = { 1: '一级', 2: '二级', 3: '三级' }
const TOKEN_NAME: Record<Token, string> = {
  white: '白', blue: '蓝', green: '绿', red: '红', black: '黑', gold: '黄金',
}
const TOKEN_LIMIT = 10
const RESERVE_LIMIT = 3
const TARGET_POINTS = 15

function colorCounts(count = 0): Record<Color, number> {
  return { white: count, blue: count, green: count, red: count, black: count }
}

function tokenCounts(count = 0, gold = 0): Tokens {
  return { ...colorCounts(count), gold }
}

function sumTokens(tokens: Tokens): number {
  return TOKEN_TYPES.reduce((sum, token) => sum + tokens[token], 0)
}

function tokenDescription(tokens: Record<Color, number> & { gold?: number }): string {
  return TOKEN_TYPES.filter((token) => (tokens[token] ?? 0) > 0)
    .map((token) => `${TOKEN_NAME[token]} ×${tokens[token]}`)
    .join('、')
}

function cardDescription(card: Card): string {
  return `${LEVEL_NAME[card.level]}${TOKEN_NAME[card.color]}色牌（${card.points} 分，原价 ${tokenDescription(card.cost)}）`
}

function shuffled<T>(items: readonly T[]): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const item = result[i]
    result[i] = result[j]
    result[j] = item
  }
  return result
}

function bonusesOf(player: PlayerState): Record<Color, number> {
  const bonuses = colorCounts()
  for (const card of player.purchased) bonuses[card.color]++
  return bonuses
}

function pointsOf(player: PlayerState): number {
  return [...player.purchased, ...player.nobles].reduce((sum, item) => sum + item.points, 0)
}

export function createGameWithCatalog(
  seats: Seat[],
  cards: readonly Card[],
  nobles: readonly Noble[],
  first = Math.floor(Math.random() * seats.length),
): GameState {
  if (seats.length < 2 || seats.length > 4) throw new Error('牌局需要 2 至 4 名玩家。')
  if (seats.some(({ id, name }) => !id || !name.trim()) || new Set(seats.map(({ id }) => id)).size !== seats.length) {
    throw new Error('每个座位需要昵称和唯一玩家编号。')
  }
  if (!Number.isInteger(first) || first < 0 || first >= seats.length) throw new Error('先手座位无效。')

  const decks = LEVELS.map((level) => shuffled(structuredClone(cards.filter((card) => card.level === level))))
  return {
    players: seats.map(({ id, name }) => ({ id, name, tokens: tokenCounts(), purchased: [], nobles: [], reserved: [] })),
    decks,
    market: decks.map((deck) => Array.from({ length: 4 }, () => deck.pop() ?? null)),
    bank: tokenCounts(seats.length === 4 ? 7 : seats.length + 2, 5),
    nobles: structuredClone(shuffled(nobles).slice(0, seats.length + 1)),
    turn: first,
    first,
    round: 1,
    finalRound: false,
    phase: 'action',
    winners: [],
    log: [`${seats[first].name}先手。`],
    revision: 0,
  }
}

export function viewGame(state: GameState, playerId: string): GameView {
  return structuredClone({
    players: state.players.map((player) => ({
      id: player.id,
      name: player.name,
      tokens: player.tokens,
      bonuses: bonusesOf(player),
      points: pointsOf(player),
      purchased: player.purchased,
      nobles: player.nobles,
      reservedCount: player.reserved.length,
      reserved: player.id === playerId ? player.reserved : [],
    })),
    market: state.market,
    deckCounts: state.decks.map((deck) => deck.length),
    bank: state.bank,
    nobles: state.nobles,
    turn: state.turn,
    first: state.first,
    round: state.round,
    finalRound: state.finalRound,
    phase: state.phase,
    winners: state.winners,
    log: state.log,
    revision: state.revision,
  })
}

function discountedCost(bonuses: Record<Color, number>, card: Card): Record<Color, number> {
  const cost = colorCounts()
  for (const color of COLORS) cost[color] = Math.max(0, card.cost[color] - bonuses[color])
  return cost
}

export function defaultPayment(player: PlayerView, card: Card): Tokens | null {
  const cost = discountedCost(player.bonuses, card)
  const payment = tokenCounts()
  for (const color of COLORS) {
    payment[color] = Math.min(cost[color], player.tokens[color])
    payment.gold += cost[color] - payment[color]
  }
  return payment.gold <= player.tokens.gold ? payment : null
}

function validateTokens(tokens: Tokens): void {
  if (tokens === null || typeof tokens !== 'object' || Object.keys(tokens).length !== TOKEN_TYPES.length
    || TOKEN_TYPES.some((token) => !Number.isSafeInteger(tokens[token]) || tokens[token] < 0)) {
    throw new Error('请提供白、蓝、绿、红、黑和黄金各自的有效筹码数量。')
  }
}

function transferTokens(from: Tokens, to: Tokens, amounts: Tokens): void {
  for (const token of TOKEN_TYPES) {
    from[token] -= amounts[token]
    to[token] += amounts[token]
  }
}

function availableColors(bank: Tokens): Color[] {
  return COLORS.filter((color) => bank[color] > 0)
}

function takeTokens(state: GameState, player: PlayerState, colors: Color[]): void {
  if (!Array.isArray(colors) || colors.length === 0 || ![...colors].every((color) => COLORS.includes(color))) {
    throw new Error('请选择普通宝石的颜色。')
  }
  if (colors.length === 2 && colors[0] === colors[1]) {
    if (state.bank[colors[0]] < 4) throw new Error('库存至少有 4 枚，才能拿 2 枚同色宝石。')
  } else {
    const available = availableColors(state.bank)
    if (colors.length !== Math.min(3, available.length) || new Set(colors).size !== colors.length
      || colors.some((color) => state.bank[color] === 0)) {
      throw new Error('请选择 3 种库存有货的颜色。库存不足 3 色时，每种可用颜色各拿 1 枚。')
    }
  }

  const amounts = tokenCounts()
  for (const color of colors) amounts[color]++
  transferTokens(state.bank, player.tokens, amounts)
  state.log.unshift(`${player.name}拿取了 ${tokenDescription(amounts)}。`)
}

function findMarketCard(state: GameState, cardId: string): { card: Card; row: number; slot: number } | undefined {
  for (const [row, cards] of state.market.entries()) {
    for (const [slot, card] of cards.entries()) {
      if (card && card.id === cardId) return { card, row, slot }
    }
  }
  return undefined
}

function purchase(state: GameState, player: PlayerState, cardId: string, payment: Tokens): void {
  validateTokens(payment)
  const market = findMarketCard(state, cardId)
  const reservedIndex = player.reserved.findIndex((card) => card.id === cardId)
  const card = market?.card ?? player.reserved[reservedIndex]
  if (!card) throw new Error('只能购买市场上的牌或自己的预留牌。')

  const cost = discountedCost(bonusesOf(player), card)
  let goldDue = 0
  for (const color of COLORS) {
    if (payment[color] > cost[color] || payment[color] > player.tokens[color]) {
      throw new Error('所选普通筹码超过应付数量或手中筹码数量。')
    }
    goldDue += cost[color] - payment[color]
  }
  if (payment.gold !== goldDue || payment.gold > player.tokens.gold) {
    throw new Error('所选黄金须刚好补足差额，且不能超过手中的黄金。')
  }

  transferTokens(player.tokens, state.bank, payment)
  if (market) state.market[market.row][market.slot] = state.decks[market.row].pop() ?? null
  else player.reserved.splice(reservedIndex, 1)
  player.purchased.push(card)
  state.log.unshift(`${player.name}购买了${cardDescription(card)}，支付 ${tokenDescription(payment) || '0 枚筹码'}。`)
}

function reserve(
  state: GameState,
  player: PlayerState,
  action: Extract<GameAction, { type: 'reserve' | 'reserveDeck' }>,
): void {
  if (player.reserved.length >= RESERVE_LIMIT) throw new Error('每位玩家最多预留 3 张牌。')
  let card: Card
  let description: string
  if (action.type === 'reserve') {
    const selection = findMarketCard(state, action.cardId)
    if (!selection) throw new Error('这张牌已离开市场。')
    card = selection.card
    state.market[selection.row][selection.slot] = state.decks[selection.row].pop() ?? null
    description = `预留了${cardDescription(card)}`
  } else {
    if (!LEVELS.includes(action.level)) throw new Error('牌堆等级无效。')
    const drawn = state.decks[action.level - 1].pop()
    if (!drawn) throw new Error('这个等级的牌堆已用尽。')
    card = drawn
    description = `从${LEVEL_NAME[action.level]}牌堆预留了 1 张牌`
  }

  player.reserved.push(card)
  if (state.bank.gold > 0) {
    state.bank.gold--
    player.tokens.gold++
    description += '，拿取 1 枚黄金'
  }
  state.log.unshift(`${player.name}${description}。`)
}

function marketCards(market: GameView['market']): Card[] {
  return market.flat().filter((card) => card !== null)
}

function missingTokens(bonuses: Record<Color, number>, tokens: Tokens, card: Card): number {
  const cost = discountedCost(bonuses, card)
  const uncovered = COLORS.reduce((sum, color) => sum + Math.max(0, cost[color] - tokens[color]), 0)
  return Math.max(0, uncovered - tokens.gold)
}

function hasOtherAction(state: GameState, player: PlayerState): boolean {
  if (availableColors(state.bank).length > 0) return true
  const market = marketCards(state.market)
  if (player.reserved.length < RESERVE_LIMIT && (market.length > 0 || state.decks.some((deck) => deck.length > 0))) {
    return true
  }
  const bonuses = bonusesOf(player)
  return [...market, ...player.reserved].some((card) => missingTokens(bonuses, player.tokens, card) === 0)
}

function qualifiesForNoble(bonuses: Record<Color, number>, noble: Noble): boolean {
  return COLORS.every((color) => bonuses[color] >= noble.cost[color])
}

function awardNoble(state: GameState, player: PlayerState, noble: Noble): void {
  player.nobles.push(noble)
  state.nobles = state.nobles.filter(({ id }) => id !== noble.id)
  state.log.unshift(`${player.name}获得 1 位贵族，增加 ${noble.points} 分。`)
}

function finishTurn(state: GameState, player: PlayerState): void {
  const points = pointsOf(player)
  if (points >= TARGET_POINTS && !state.finalRound) {
    state.finalRound = true
    state.log.unshift(`${player.name}达到 ${points} 分，本轮结束后结算。`)
  }
  const nextTurn = (state.turn + 1) % state.players.length
  if (nextTurn === state.first) {
    if (state.finalRound) {
      const highestPoints = Math.max(...state.players.map(pointsOf))
      const leaders = state.players.filter((seat) => pointsOf(seat) === highestPoints)
      const fewestPurchases = Math.min(...leaders.map((seat) => seat.purchased.length))
      state.winners = leaders.filter((seat) => seat.purchased.length === fewestPurchases).map((seat) => seat.id)
      state.phase = 'finished'
      state.log.unshift('最后一轮结束，牌局已结算。')
      return
    }
    state.round++
  }
  state.phase = 'action'
  state.turn = nextTurn
}

function checkNobles(state: GameState, player: PlayerState): void {
  const bonuses = bonusesOf(player)
  const eligible = state.nobles.filter((noble) => qualifiesForNoble(bonuses, noble))
  if (eligible.length > 1) {
    state.phase = 'noble'
    return
  }
  if (eligible.length === 1) awardNoble(state, player, eligible[0])
  finishTurn(state, player)
}

export function applyAction(state: GameState, playerId: string, action: GameAction): GameState {
  if (state.phase === 'finished') throw new Error('这局已经结算。')
  if (state.players[state.turn].id !== playerId) throw new Error('还未轮到你。')
  if (!action || typeof action !== 'object') throw new Error('无效操作。')

  const next = structuredClone(state)
  const player = next.players[next.turn]
  if (next.phase === 'discard') {
    if (action.type !== 'discard') throw new Error('请先退回多出的筹码。')
    validateTokens(action.tokens)
    const excess = sumTokens(player.tokens) - TOKEN_LIMIT
    if (sumTokens(action.tokens) !== excess || TOKEN_TYPES.some((token) => action.tokens[token] > player.tokens[token])) {
      throw new Error(`请选择手中的 ${excess} 枚筹码退回库存。`)
    }
    transferTokens(player.tokens, next.bank, action.tokens)
    next.log.unshift(`${player.name}退回了 ${tokenDescription(action.tokens)}。`)
    checkNobles(next, player)
  } else if (next.phase === 'noble') {
    if (action.type !== 'noble') throw new Error('请先选择 1 位符合条件的贵族。')
    const noble = next.nobles.find(({ id }) => id === action.nobleId)
    if (!noble || !qualifiesForNoble(bonusesOf(player), noble)) throw new Error('不满足这位贵族的条件。')
    awardNoble(next, player, noble)
    finishTurn(next, player)
  } else {
    switch (action.type) {
      case 'take':
        takeTokens(next, player, action.colors)
        break
      case 'buy':
        purchase(next, player, action.cardId, action.payment)
        break
      case 'reserve':
      case 'reserveDeck':
        reserve(next, player, action)
        break
      case 'pass':
        if (hasOtherAction(next, player)) throw new Error('还有可用的行动。')
        next.log.unshift(`${player.name}无可用行动，结束回合。`)
        break
      default:
        throw new Error('当前不能执行这个操作。')
    }
    if (sumTokens(player.tokens) > TOKEN_LIMIT) next.phase = 'discard'
    else checkNobles(next, player)
  }

  next.revision++
  return next
}

interface Scored<T> {
  value: T
  score: number
}

function chooseBest<T>(choices: Scored<T>[]): T {
  const highest = Math.max(...choices.map(({ score }) => score))
  const tied = choices.filter(({ score }) => Math.abs(score - highest) < 0.001)
  return tied[Math.floor(Math.random() * tied.length)].value
}

function availableTakes(bank: Tokens): Color[][] {
  const available = availableColors(bank)
  const count = Math.min(3, available.length)
  const choices: Color[][] = available.filter((color) => bank[color] >= 4).map((color) => [color, color])
  if (count === available.length && count > 0) choices.push(available)
  if (available.length > 3) {
    for (let a = 0; a < available.length - 2; a++) {
      for (let b = a + 1; b < available.length - 1; b++) {
        for (let c = b + 1; c < available.length; c++) choices.push([available[a], available[b], available[c]])
      }
    }
  }
  return choices
}

function nobleDistance(bonuses: Record<Color, number>, noble: Noble): number {
  return COLORS.reduce((sum, color) => sum + Math.max(0, noble.cost[color] - bonuses[color]), 0)
}

function upcomingNoblePoints(bonuses: Record<Color, number>, nobles: Noble[]): number {
  return Math.max(0, ...nobles.filter((noble) => qualifiesForNoble(bonuses, noble)).map(({ points }) => points))
}

function discardPlan(tokens: Tokens, valueForHand: (held: Tokens) => number): { held: Tokens; returned: Tokens } {
  let held = { ...tokens }
  const returned = tokenCounts()
  for (let excess = sumTokens(held) - TOKEN_LIMIT; excess > 0; excess--) {
    const choices = TOKEN_TYPES.filter((token) => held[token] > 0).map((token) => {
      const rest = { ...held, [token]: held[token] - 1 }
      return { value: { token, rest }, score: valueForHand(rest) }
    })
    const chosen = chooseBest(choices)
    held = chosen.rest
    returned[chosen.token]++
  }
  return { held, returned }
}

export function chooseBotAction(view: GameView, playerId: string): GameAction {
  const player = view.players[view.turn]
  if (view.phase === 'finished' || player?.id !== playerId) throw new Error('还未轮到电脑行动。')
  const opponents = view.players.filter(({ id }) => id !== playerId)
  if (view.phase === 'noble') {
    const eligible = view.nobles.filter((noble) => qualifiesForNoble(player.bonuses, noble))
    const nobleId = chooseBest(eligible.map((noble) => ({
      value: noble.id,
      score: noble.points * 10 - Math.min(...opponents.map(({ bonuses }) => nobleDistance(bonuses, noble))),
    })))
    return { type: 'noble', nobleId }
  }

  const market = marketCards(view.market)
  const cards = [...market, ...player.reserved]
  const leaderPoints = Math.max(...view.players.map(({ points }) => points))
  const pointWeight = view.finalRound ? 5 : leaderPoints >= 10 ? 3 : 1.5
  const existingNoblePoints = upcomingNoblePoints(player.bonuses, view.nobles)
  const targets = cards.map((card) => {
    const afterPurchase = { ...player.bonuses, [card.color]: player.bonuses[card.color] + 1 }
    const pointGain = card.points + upcomingNoblePoints(afterPurchase, view.nobles) - existingNoblePoints
    const discountUse = cards.filter((other) => other !== card && other.cost[card.color] > player.bonuses[card.color]).length
    const bonusValue = 3 * discountUse / cards.length + 2 / (1 + player.bonuses[card.color])
    const cost = discountedCost(player.bonuses, card)
    const costTotal = COLORS.reduce((sum, color) => sum + cost[color], 0)
    return { card, pointGain, bonusValue, cost, priority: 3 + pointGain * pointWeight + bonusValue - costTotal * 0.12 }
  })
  const demand = colorCounts()
  for (const target of targets) {
    for (const color of COLORS) demand[color] = Math.max(demand[color], target.cost[color])
  }
  const valueForHand = (tokens: Tokens): number => {
    const bestGoal = Math.max(0, ...targets.map(({ card, priority }) => {
      const gap = missingTokens(player.bonuses, tokens, card)
      return priority / (1 + gap * 0.7)
    }))
    const useful = COLORS.reduce((sum, color) => sum + Math.min(demand[color], tokens[color]), 0)
    return bestGoal + useful * 0.25 + tokens.gold * 0.55
  }
  if (view.phase === 'discard') return { type: 'discard', tokens: discardPlan(player.tokens, valueForHand).returned }

  const choices: Scored<GameAction>[] = []
  for (const { card, pointGain, bonusValue } of targets) {
    const payment = defaultPayment(player, card)
    if (!payment) continue
    const bonusWeight = view.finalRound ? 0.1 : leaderPoints >= 10 ? 0.6 : 1.4
    const gainWeight = view.finalRound ? 35 : pointWeight
    const afterPoints = player.points + pointGain + existingNoblePoints
    const takesLead = view.finalRound && afterPoints > Math.max(...opponents.map(({ points }) => points))
    const score = 20 + pointGain * gainWeight + bonusValue * bonusWeight - sumTokens(payment) * 0.22
      - payment.gold * 0.20 + (takesLead ? 20 : 0)
    choices.push({ value: { type: 'buy', cardId: card.id, payment }, score })
  }

  const currentValue = valueForHand(player.tokens)
  for (const colors of availableTakes(view.bank)) {
    const tokens = { ...player.tokens }
    for (const color of colors) tokens[color]++
    const { held } = discardPlan(tokens, valueForHand)
    const score = valueForHand(held) - currentValue
    choices.push({ value: { type: 'take', colors }, score })
  }

  if (player.reservedCount < RESERVE_LIMIT) {
    const tokens = { ...player.tokens, gold: player.tokens.gold + (view.bank.gold > 0 ? 1 : 0) }
    const { held } = discardPlan(tokens, valueForHand)
    const reserveValue = valueForHand(held) - currentValue - 1.6 - player.reservedCount * 0.6
    for (const { card, priority } of targets.slice(0, market.length)) {
      const gap = missingTokens(player.bonuses, held, card)
      const contested = card.points > 0 && opponents.some(({ bonuses, tokens }) => missingTokens(bonuses, tokens, card) <= 2)
      const score = reserveValue + (priority * 0.20 + (contested ? 1.4 : 0)) / (1 + gap)
      choices.push({ value: { type: 'reserve', cardId: card.id }, score })
    }
    for (const level of LEVELS) {
      if (view.deckCounts[level - 1] > 0) {
        choices.push({ value: { type: 'reserveDeck', level }, score: reserveValue - level * 0.3 })
      }
    }
  }

  return choices.length > 0 ? chooseBest(choices) : { type: 'pass' }
}
