import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto'
import type { Server, Socket } from 'socket.io'
import { createGame, viewGame } from '../shared/game'
import type { ClientRoomEvents, RoomMember, RoomReply, RoomView, ServerRoomEvents, SuccessReply } from './protocol'
import {
  applyRoomAction, clearRoomDeadlines, createControlTimers, currentMember, expireControl,
  setBotController, setHumanController, startOfflineGrace, TURN_LIMIT_MS,
} from './room-control'
import { readAction, readCode, readName, RoomError } from './room-input'
import type { RoomStore, StoredMember, StoredRoom } from './room-store'

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

interface Seat {
  code: string
  playerId: string
}

type SocketData = { seat?: Seat }
type RoomSocket = Socket<ClientRoomEvents, ServerRoomEvents, Record<string, never>, SocketData>
export type RoomServer = Server<ClientRoomEvents, ServerRoomEvents, Record<string, never>, SocketData>

interface CommandResult {
  reply?: SuccessReply
  room?: StoredRoom
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function createMember(name: string): { member: StoredMember; token: string } {
  const token = randomBytes(32).toString('base64url')
  return {
    member: { id: randomUUID(), name, tokenHash: hashToken(token), ready: false, controller: 'human' },
    token,
  }
}

export function registerRooms(io: RoomServer, store: RoomStore): () => void {
  const connections = new Map<string, Map<string, Set<RoomSocket>>>()
  const votes = new Map<string, Set<string>>()
  const timers = createControlTimers(store, broadcast)

  function makeCode(): string {
    let code: string
    do {
      code = Array.from({ length: 6 }, () => CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length))).join('')
    } while (store.find(code))
    return code
  }

  function isOnline(code: string, playerId: string): boolean {
    return connections.get(code)?.has(playerId) ?? false
  }

  function attach(socket: RoomSocket, code: string, playerId: string): void {
    if (socket.data.seat) return
    let players = connections.get(code)
    if (!players) {
      players = new Map()
      connections.set(code, players)
    }
    let sockets = players.get(playerId)
    if (!sockets) {
      sockets = new Set()
      players.set(playerId, sockets)
      votes.delete(code)
    }
    sockets.add(socket)
    socket.data.seat = { code, playerId }
  }

  function detach(socket: RoomSocket): Seat | undefined {
    const seat = socket.data.seat
    if (!seat) return
    delete socket.data.seat
    const players = connections.get(seat.code)
    const sockets = players?.get(seat.playerId)
    if (!players || !sockets) return
    sockets.delete(socket)
    if (sockets.size) return
    players.delete(seat.playerId)
    if (!players.size) connections.delete(seat.code)
    votes.delete(seat.code)
    return seat
  }

  function leaveSeat(socket: RoomSocket, code: string, playerId: string): void {
    const sockets = connections.get(code)?.get(playerId)
    if (!sockets) return
    for (const sameSeat of sockets) {
      detach(sameSeat)
      if (sameSeat !== socket) sameSeat.emit('room:notice', { message: '此座位已退出房间。' })
    }
  }

  function broadcast(room: StoredRoom): void {
    if (room.status !== 'playing') votes.delete(room.code)
    const players = connections.get(room.code)
    if (!players) return
    const roomVotes = votes.get(room.code)
    const members = room.members.map((member): RoomMember => ({
      id: member.id,
      name: member.name,
      ready: member.ready,
      online: players.has(member.id),
      controller: member.controller,
      ...(member.botReason ? { botReason: member.botReason } : {}),
      ...(member.offlineDeadline !== undefined ? { offlineDeadline: member.offlineDeadline } : {}),
      ...(member.takeoverPending ? { takeoverPending: true } : {}),
      ...(member.tokenHash === null ? { left: true } : {}),
      ...(roomVotes?.has(member.id) ? { endVote: true } : {}),
    }))

    const serverNow = Date.now()
    for (const [playerId, sockets] of players) {
      const game = room.game ? viewGame(room.game, playerId) : null
      if (game) {
        game.revision = room.revision
        if (room.endReason === 'abandoned') {
          game.phase = 'finished'
          game.winners = []
        }
      }
      const view: RoomView = {
        code: room.code,
        hostId: room.hostId,
        status: room.status,
        serverNow,
        turnDeadline: room.turnDeadline,
        members,
        game,
        ...(room.endReason ? { endReason: room.endReason } : {}),
      }
      for (const socket of sockets) socket.emit('room:state', view)
    }
  }

  function publish(room: StoredRoom): void {
    timers.schedule(room)
    broadcast(room)
  }

  function confirmControl(room: StoredRoom): CommandResult {
    // Clients unlock their controls on acknowledgement, after seeing the new controller.
    publish(room)
    return {}
  }

  function requireUnseated(socket: RoomSocket): void {
    if (socket.data.seat) throw new RoomError('请先退出当前房间。')
  }

  function findRoom(code: string): StoredRoom {
    const room = store.find(code)
    if (!room) throw new RoomError('该房间不存在或已关闭。')
    return room
  }

  function currentRoom(socket: RoomSocket): { room: StoredRoom; member: StoredMember; now: number } {
    const seat = socket.data.seat
    if (!seat) throw new RoomError('请先加入房间。')
    const room = findRoom(seat.code)
    const member = room.members.find(candidate => candidate.id === seat.playerId)
    if (!member?.tokenHash) throw new RoomError('你的座位已经离开房间。')
    const now = Date.now()
    if (expireControl(room, now)) {
      store.save(room)
      publish(room)
    }
    return { room, member, now }
  }

  const recoveredAt = Date.now()
  for (const room of store.playingRooms()) {
    if (!room.members.some(member => member.tokenHash)) {
      store.remove(room.code)
      continue
    }
    room.turnDeadline ??= recoveredAt + TURN_LIMIT_MS
    for (const member of room.members) startOfflineGrace(member, recoveredAt)
    expireControl(room, recoveredAt)
    store.save(room)
    timers.schedule(room)
  }

  io.on('connection', socket => {
    function receive<Input>(command: (payload: Input) => CommandResult) {
      return (payload: Input, reply?: (response: RoomReply) => void) => {
        let result: CommandResult
        try {
          result = command(payload)
        } catch (error) {
          if (!(error instanceof RoomError)) console.error('Room operation failed', error)
          if (typeof reply === 'function') {
            reply({ ok: false, error: error instanceof RoomError ? error.message : '房间操作失败，请重试。' })
          }
          return
        }
        if (typeof reply === 'function') reply(result.reply ?? { ok: true })
        if (result.room) publish(result.room)
      }
    }

    socket.on('room:create', receive((payload: { name: string }) => {
      requireUnseated(socket)
      const { member, token } = createMember(readName(payload?.name))
      const code = makeCode()
      const room: StoredRoom = {
        code,
        hostId: member.id,
        status: 'lobby',
        members: [member],
        game: null,
        revision: -1,
        turnDeadline: null,
      }
      store.create(room)
      attach(socket, code, member.id)
      return { room, reply: { ok: true, code, token, playerId: member.id } }
    }))

    socket.on('room:join', receive((payload: { code: string; name: string }) => {
      requireUnseated(socket)
      const code = readCode(payload?.code)
      const room = findRoom(code)
      if (room.status !== 'lobby') throw new RoomError('当前牌局已开始，请等下一局的等候室。')
      if (room.members.length >= 4) throw new RoomError('这个房间的 4 个座位都已有人。')
      const { member, token } = createMember(readName(payload?.name))
      room.members.push(member)
      store.save(room)
      attach(socket, code, member.id)
      return { room, reply: { ok: true, code, token, playerId: member.id } }
    }))

    socket.on('room:resume', receive((payload: { code: string; token: string }) => {
      const code = readCode(payload?.code)
      const room = findRoom(code)
      const token = payload?.token
      const hash = typeof token === 'string' && /^[A-Za-z0-9_-]{43}$/.test(token) ? hashToken(token) : null
      const member = hash ? room.members.find(seat => seat.tokenHash === hash) : undefined
      if (!member) throw new RoomError('回房凭证已失效，请从首页重新加入房间。')
      const previous = socket.data.seat
      if (previous && (previous.code !== code || previous.playerId !== member.id)) requireUnseated(socket)
      const expired = expireControl(room, Date.now())
      const wasOffline = member.offlineDeadline !== undefined
      delete member.offlineDeadline
      if (expired || wasOffline) store.save(room)
      attach(socket, code, member.id)
      return { room, reply: { ok: true, code, playerId: member.id } }
    }))

    socket.on('room:ready', receive((payload: { ready: boolean }) => {
      const { room, member } = currentRoom(socket)
      const ready = payload?.ready
      if (room.status !== 'lobby') throw new RoomError('准备只能在等候室操作。')
      if (typeof ready !== 'boolean') throw new RoomError('准备状态有误。')
      member.ready = ready
      store.save(room)
      return { room }
    }))

    socket.on('room:start', receive(() => {
      const { room, member } = currentRoom(socket)
      if (room.status !== 'lobby') throw new RoomError('房间已离开等候室。')
      if (room.hostId !== member.id) throw new RoomError('请等待房主开始。')
      const online = room.members.filter(member => isOnline(room.code, member.id))
      if (online.length < 2) throw new RoomError('至少需要 2 名在线玩家才能开始。')
      if (online.some(member => member.id !== room.hostId && !member.ready)) {
        throw new RoomError('请等待其他在线玩家准备。')
      }
      const players = online.map(({ id, name }) => ({ id, name }))
      room.game = createGame(players, randomInt(players.length))
      room.members = online
      room.revision += 1
      room.status = 'playing'
      room.turnDeadline = Date.now() + TURN_LIMIT_MS
      store.save(room)
      return { room }
    }))

    socket.on('game:action', receive((payload: Parameters<ClientRoomEvents['game:action']>[0]) => {
      const { room, member } = currentRoom(socket)
      const playerId = member.id
      const revision = payload?.revision
      const actionId = payload?.actionId
      if (!Number.isSafeInteger(revision) || typeof actionId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(actionId)) {
        throw new RoomError('动作编号或局面版本有误。')
      }
      const acceptedRevision = store.actionRevision(room.code, playerId, actionId)
      if (acceptedRevision !== undefined) {
        if (acceptedRevision !== revision) throw new RoomError('动作编号已被使用，请重新操作。')
        return { room }
      }
      if (room.status !== 'playing' || !room.game) throw new RoomError('当前房间没有进行中的牌局。')
      if (member.controller !== 'human') throw new RoomError('你的座位正在由电脑托管，请接管后再操作。')
      if (room.revision !== revision) throw new RoomError('桌面已更新，请按当前局面重新操作。')

      const action = readAction(payload?.action)
      try {
        applyRoomAction(room, playerId, action)
      } catch (error) {
        throw new RoomError(error instanceof Error ? error.message : '当前无法执行此动作。')
      }
      store.saveAction(room, { playerId, actionId, revision })
      return { room }
    }))

    socket.on('room:delegate', receive(() => {
      const { room, member } = currentRoom(socket)
      if (room.status !== 'playing') throw new RoomError('当前房间没有进行中的牌局。')
      if (member.controller === 'human') {
        setBotController(member, 'manual')
        store.save(room)
      }
      return confirmControl(room)
    }))

    socket.on('room:takeover', receive(() => {
      const { room, member, now } = currentRoom(socket)
      if (room.status !== 'playing') throw new RoomError('当前房间没有进行中的牌局。')
      if (member.controller === 'human' || member.takeoverPending) return confirmControl(room)

      if (currentMember(room) === member && room.turnDeadline !== null && room.turnDeadline <= now) {
        member.takeoverPending = true
      } else {
        setHumanController(member)
      }
      store.save(room)
      return confirmControl(room)
    }))

    socket.on('room:endVote', receive(() => {
      const { room, member } = currentRoom(socket)
      if (room.status !== 'playing') throw new RoomError('当前没有进行中的牌局。')
      const online = room.members.filter(member => isOnline(room.code, member.id))
      if (online.length === room.members.length) throw new RoomError('有玩家离线时可以发起结束本局。')

      const roomVotes = new Set(votes.get(room.code))
      roomVotes.add(member.id)
      if (online.every(member => roomVotes.has(member.id))) {
        room.status = 'finished'
        room.endReason = 'abandoned'
        room.revision += 1
        clearRoomDeadlines(room)
        store.save(room)
      } else {
        votes.set(room.code, roomVotes)
      }
      return { room }
    }))

    socket.on('room:rematch', receive(() => {
      const { room, member } = currentRoom(socket)
      if (room.status !== 'finished') throw new RoomError('请等本局结束后再开始下一局。')
      const firstOnline = room.members.find(member => isOnline(room.code, member.id))
      const rematchHost = isOnline(room.code, room.hostId) ? room.hostId : firstOnline?.id
      if (rematchHost !== member.id) throw new RoomError('请等待房主返回等候室。')

      room.members = room.members.filter(member => isOnline(room.code, member.id))
      room.hostId = member.id
      room.status = 'lobby'
      room.game = null
      delete room.endReason
      for (const seat of room.members) {
        seat.ready = false
        setHumanController(seat)
      }
      store.save(room)
      return { room }
    }))

    socket.on('room:leave', receive(() => {
      if (!socket.data.seat) return {}
      const { room, member } = currentRoom(socket)
      const playerId = member.id
      const remaining = room.members.filter(member => member.id !== playerId && member.tokenHash)
      if (!remaining.length) {
        store.remove(room.code)
        timers.cancel(room.code)
        leaveSeat(socket, room.code, playerId)
        return {}
      }

      if (room.status === 'playing') {
        member.tokenHash = null
        member.ready = false
        setBotController(member, 'left')
      } else {
        room.members = remaining
      }
      if (room.hostId === playerId) {
        const newHost = remaining.find(member => isOnline(room.code, member.id)) ?? remaining[0]!
        room.hostId = newHost.id
      }
      store.save(room)
      leaveSeat(socket, room.code, playerId)
      return { room }
    }))

    socket.on('disconnect', () => {
      const seat = detach(socket)
      if (!seat) return
      const room = store.find(seat.code)
      if (!room) return
      if (room.status === 'playing') {
        const now = Date.now()
        const expired = expireControl(room, now)
        const member = room.members.find(candidate => candidate.id === seat.playerId)
        const wentOffline = member ? startOfflineGrace(member, now) : false
        if (expired || wentOffline) store.save(room)
      }
      publish(room)
    })
  })
  return timers.stop
}
