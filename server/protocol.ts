import type { GameAction, GameView } from '../shared/game'

export type RoomStatus = 'lobby' | 'playing' | 'finished'
export type EndReason = 'completed' | 'abandoned'
export type Controller = 'human' | 'bot'
export type BotReason = 'left' | 'offline' | 'timeout' | 'manual'

export interface RoomMember {
  id: string
  name: string
  ready: boolean
  online: boolean
  controller: Controller
  botReason?: BotReason
  offlineDeadline?: number
  takeoverPending?: boolean
  left?: boolean
  endVote?: boolean
}

export interface RoomView {
  code: string
  hostId: string
  status: RoomStatus
  serverNow: number
  turnDeadline: number | null
  members: RoomMember[]
  game: GameView | null
  endReason?: EndReason
}

export interface ActionRequest {
  action: GameAction
  revision: number
  actionId: string
}

export interface SuccessReply {
  ok: true
  code?: string
  token?: string
  playerId?: string
}

export type RoomReply = SuccessReply | { ok: false; error: string }
type Reply = (reply: RoomReply) => void
type Empty = Record<string, never>

export interface ClientRoomEvents {
  'room:create': (payload: { name: string }, reply: Reply) => void
  'room:join': (payload: { name: string; code: string }, reply: Reply) => void
  'room:resume': (payload: { code: string; token: string }, reply: Reply) => void
  'room:ready': (payload: { ready: boolean }, reply: Reply) => void
  'room:start': (payload: Empty, reply: Reply) => void
  'game:action': (payload: ActionRequest, reply: Reply) => void
  'room:rematch': (payload: Empty, reply: Reply) => void
  'room:leave': (payload: Empty, reply: Reply) => void
  'room:delegate': (payload: Empty, reply: Reply) => void
  'room:takeover': (payload: Empty, reply: Reply) => void
  'room:endVote': (payload: Empty, reply: Reply) => void
}

export interface ServerRoomEvents {
  'room:state': (view: RoomView) => void
  'room:notice': (notice: { message: string }) => void
}
