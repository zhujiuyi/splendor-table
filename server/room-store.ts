import { DatabaseSync } from 'node:sqlite'
import type { createGame } from '../shared/game'
import type { BotReason, Controller, EndReason, RoomStatus } from './protocol'

export interface StoredMember {
  id: string
  name: string
  tokenHash: string | null
  ready: boolean
  controller: Controller
  botReason?: BotReason
  offlineDeadline?: number
  takeoverPending?: boolean
}

export interface StoredRoom {
  code: string
  hostId: string
  status: RoomStatus
  members: StoredMember[]
  game: ReturnType<typeof createGame> | null
  revision: number
  turnDeadline: number | null
  endReason?: EndReason
}

interface ActionReceipt {
  playerId: string
  actionId: string
  revision: number
}

function decodeRoom(state: string): StoredRoom {
  const room = JSON.parse(state) as StoredRoom
  room.turnDeadline ??= null
  for (const member of room.members) {
    if (member.tokenHash === null) {
      member.controller = 'bot'
      member.botReason = 'left'
    } else {
      member.controller ??= 'human'
    }
  }
  return room
}

export class RoomStore {
  private readonly database
  private readonly readRoom
  private readonly readPlayingRooms
  private readonly insertRoom
  private readonly updateRoom
  private readonly deleteRoom
  private readonly readAction
  private readonly insertAction

  constructor(path: string) {
    this.database = new DatabaseSync(path)
    this.database.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS rooms (
        code TEXT PRIMARY KEY,
        state TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS room_actions (
        room_code TEXT NOT NULL REFERENCES rooms(code) ON DELETE CASCADE,
        player_id TEXT NOT NULL,
        action_id TEXT NOT NULL,
        revision INTEGER NOT NULL,
        PRIMARY KEY (room_code, player_id, action_id)
      );
    `)
    this.readRoom = this.database.prepare('SELECT state FROM rooms WHERE code = ?')
    this.readPlayingRooms = this.database.prepare("SELECT state FROM rooms WHERE json_extract(state, '$.status') = 'playing'")
    this.insertRoom = this.database.prepare('INSERT INTO rooms (code, state) VALUES (?, ?)')
    this.updateRoom = this.database.prepare('UPDATE rooms SET state = ? WHERE code = ?')
    this.deleteRoom = this.database.prepare('DELETE FROM rooms WHERE code = ?')
    this.readAction = this.database.prepare(`
      SELECT revision FROM room_actions WHERE room_code = ? AND player_id = ? AND action_id = ?
    `)
    this.insertAction = this.database.prepare(`
      INSERT INTO room_actions (room_code, player_id, action_id, revision) VALUES (?, ?, ?, ?)
    `)
  }

  find(code: string): StoredRoom | undefined {
    const row = this.readRoom.get(code)
    return row ? decodeRoom(row.state as string) : undefined
  }

  playingRooms(): StoredRoom[] {
    return this.readPlayingRooms.all().map(row => decodeRoom(row.state as string))
  }

  create(room: StoredRoom): void {
    this.insertRoom.run(room.code, JSON.stringify(room))
  }

  save(room: StoredRoom): void {
    this.updateRoom.run(JSON.stringify(room), room.code)
  }

  remove(code: string): void {
    this.deleteRoom.run(code)
  }

  actionRevision(code: string, playerId: string, actionId: string): number | undefined {
    return this.readAction.get(code, playerId, actionId)?.revision as number | undefined
  }

  saveAction(room: StoredRoom, receipt: ActionReceipt): void {
    this.database.exec('BEGIN IMMEDIATE')
    try {
      this.save(room)
      this.insertAction.run(room.code, receipt.playerId, receipt.actionId, receipt.revision)
      this.database.exec('COMMIT')
    } catch (error) {
      this.database.exec('ROLLBACK')
      throw error
    }
  }

  close(): void {
    this.database.close()
  }
}
