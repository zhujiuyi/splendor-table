import { applyAction, chooseBotAction, viewGame, type GameAction } from '../shared/game'
import type { BotReason } from './protocol'
import type { RoomStore, StoredMember, StoredRoom } from './room-store'

export const TURN_LIMIT_MS = 60_000
const OFFLINE_GRACE_MS = 60_000
const BOT_DELAY_MS = 350
const TIMER_RETRY_MS = 1_000

export function currentMember(room: StoredRoom): StoredMember | undefined {
  if (room.status !== 'playing' || !room.game) return undefined
  const id = room.game.players[room.game.turn].id
  return room.members.find(member => member.id === id)
}

export function setHumanController(member: StoredMember, offlineDeadline?: number): void {
  member.controller = 'human'
  delete member.botReason
  delete member.takeoverPending
  if (offlineDeadline === undefined) delete member.offlineDeadline
  else member.offlineDeadline = offlineDeadline
}

export function setBotController(member: StoredMember, reason: BotReason): void {
  member.controller = 'bot'
  member.botReason = reason
  delete member.offlineDeadline
  delete member.takeoverPending
}

export function startOfflineGrace(member: StoredMember, now: number): boolean {
  if (member.controller === 'bot' && !member.takeoverPending) return false
  if (member.offlineDeadline !== undefined) return false
  member.offlineDeadline = now + OFFLINE_GRACE_MS
  return true
}

export function expireControl(room: StoredRoom, now: number): boolean {
  const current = currentMember(room)
  if (!current) return false
  let changed = false
  for (const member of room.members) {
    const offlineDeadline = member.offlineDeadline ?? Infinity
    if (member.controller === 'human') {
      const turnDeadline = member === current ? room.turnDeadline ?? Infinity : Infinity
      if (Math.min(turnDeadline, offlineDeadline) > now) continue
      setBotController(member, turnDeadline <= offlineDeadline ? 'timeout' : 'offline')
    } else if (member.takeoverPending && offlineDeadline <= now) {
      delete member.offlineDeadline
      delete member.takeoverPending
    } else {
      continue
    }
    changed = true
  }
  return changed
}

export function clearRoomDeadlines(room: StoredRoom): void {
  room.turnDeadline = null
  for (const member of room.members) {
    delete member.offlineDeadline
    delete member.takeoverPending
  }
}

export function applyRoomAction(room: StoredRoom, playerId: string, action: GameAction): void {
  const game = room.game
  if (!game) throw new Error('当前房间没有进行中的牌局。')
  const next = applyAction(game, playerId, action)
  room.game = next
  room.revision += 1
  if (next.phase === 'finished') {
    room.status = 'finished'
    room.endReason = 'completed'
    clearRoomDeadlines(room)
  } else if (next.turn !== game.turn) {
    room.turnDeadline = Date.now() + TURN_LIMIT_MS
    const member = room.members.find(seat => seat.id === playerId)
    if (member?.takeoverPending) setHumanController(member, member.offlineDeadline)
  }
}

interface BotStep {
  at: number
  revision: number
}

export function createControlTimers(store: RoomStore, publish: (room: StoredRoom) => void) {
  const timers = new Map<string, { at: number; timeout: ReturnType<typeof setTimeout>; bot?: BotStep }>()
  let stopped = false

  function cancel(code: string): void {
    const scheduled = timers.get(code)
    if (scheduled) clearTimeout(scheduled.timeout)
    timers.delete(code)
  }

  function wakeAt(code: string, at: number, bot?: BotStep): void {
    const previous = timers.get(code)
    if (previous?.at === at && previous.bot === bot) return
    cancel(code)
    if (stopped || !Number.isFinite(at)) return

    const timeout = setTimeout(() => {
      if (timers.get(code)?.timeout !== timeout) return
      timers.delete(code)
      try {
        const room = store.find(code)
        if (!room) return
        const now = Date.now()
        let changed = expireControl(room, now)
        const current = currentMember(room)
        if (bot && bot.at <= now && bot.revision === room.revision && current?.controller === 'bot' && room.game) {
          const action = chooseBotAction(viewGame(room.game, current.id), current.id)
          applyRoomAction(room, current.id, action)
          changed = true
        }
        if (changed) store.save(room)
        schedule(room, bot)
        if (changed) publish(room)
      } catch (error) {
        console.error('Room timer failed', error)
        wakeAt(code, Date.now() + TIMER_RETRY_MS, bot)
      }
    }, Math.max(0, at - Date.now()))
    timers.set(code, { at, timeout, bot })
  }

  function schedule(room: StoredRoom, previousBot = timers.get(room.code)?.bot): void {
    const current = currentMember(room)
    if (stopped || !current) {
      cancel(room.code)
      return
    }

    let bot: BotStep | undefined
    if (current.controller === 'bot') {
      // Resuming or retrying a command must not postpone the scheduled action.
      bot = previousBot?.revision === room.revision ? previousBot : { at: Date.now() + BOT_DELAY_MS, revision: room.revision }
    }
    const at = Math.min(
      bot?.at ?? Infinity,
      current.controller === 'human' ? room.turnDeadline ?? Infinity : Infinity,
      ...room.members.map(member => member.offlineDeadline ?? Infinity),
    )
    wakeAt(room.code, at, bot)
  }

  function stop(): void {
    stopped = true
    for (const code of timers.keys()) cancel(code)
  }

  return { schedule, cancel, stop }
}
