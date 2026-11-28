import { COLORS, type Color, type GameAction, type Token, type Tokens } from '../shared/game'

const TOKEN_COLORS = [...COLORS, 'gold'] as const

export class RoomError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isColor(value: unknown): value is Color {
  return COLORS.some(color => color === value)
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
}

function readTokens(value: unknown): Tokens {
  if (!isRecord(value)) throw new RoomError('筹码数量格式有误。')
  const counts = {} as Record<Token, number>
  for (const color of TOKEN_COLORS) {
    const count = value[color]
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw new RoomError('筹码数量必须是非负整数。')
    }
    counts[color] = count
  }
  return counts
}

export function readName(value: unknown): string {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || [...name].length > 24 || /\p{Cc}/u.test(name)) {
    throw new RoomError('请输入 1～24 个字的昵称。')
  }
  return name
}

export function readCode(value: unknown): string {
  const code = typeof value === 'string' ? value.trim().toUpperCase() : ''
  if (!/^[A-Z0-9]{6}$/.test(code)) throw new RoomError('请输入 6 位房间号。')
  return code
}

export function readAction(value: unknown): GameAction {
  if (!isRecord(value)) throw new RoomError('动作格式有误。')
  switch (value.type) {
    case 'take': {
      const { colors } = value
      if (Array.isArray(colors) && colors.length <= 3 && colors.every(isColor)) {
        return { type: 'take', colors }
      }
      break
    }
    case 'reserve':
      if (isId(value.cardId)) return { type: 'reserve', cardId: value.cardId }
      break
    case 'reserveDeck':
      if (value.level === 1 || value.level === 2 || value.level === 3) {
        return { type: 'reserveDeck', level: value.level }
      }
      break
    case 'buy':
      if (isId(value.cardId)) {
        return { type: 'buy', cardId: value.cardId, payment: readTokens(value.payment) }
      }
      break
    case 'discard':
      return { type: 'discard', tokens: readTokens(value.tokens) }
    case 'noble':
      if (isId(value.nobleId)) return { type: 'noble', nobleId: value.nobleId }
      break
    case 'pass':
      return { type: 'pass' }
  }
  throw new RoomError('动作格式有误。')
}
