import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { Server } from 'socket.io'
import { RoomStore } from './room-store'
import { registerRooms, type RoomServer } from './rooms'

const projectRoot = fileURLToPath(new URL('../', import.meta.url))
const distDirectory = join(projectRoot, 'dist')
const dataDirectory = resolve(process.env.DATA_DIR || join(projectRoot, 'data'))
const host = process.env.HOST || '0.0.0.0'
const port = Number(process.env.PORT || '4174')

if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT must be an integer from 0 to 65535.')

mkdirSync(dataDirectory, { recursive: true })
const store = new RoomStore(join(dataDirectory, 'rooms.sqlite'))
const app = express()
app.disable('x-powered-by')
app.use(express.static(distDirectory, { index: false }))
app.get('/', (_request, response, next) => {
  response.sendFile(join(distDirectory, 'index.html'), error => {
    if (!error) return
    if ('code' in error && error.code === 'ENOENT') {
      response.status(503).type('text/plain').send('网页尚未构建。')
      return
    }
    next(error)
  })
})

const httpServer = createServer(app)
const io: RoomServer = new Server(httpServer, { maxHttpBufferSize: 64 * 1024 })
const stopRooms = registerRooms(io, store)

httpServer.listen(port, host, () => {
  const address = httpServer.address()
  console.log('Room server listening', typeof address === 'object' && address ? address : { host, port })
})

let closing = false
function close(): void {
  if (closing) return
  closing = true
  stopRooms()
  void io.close(() => store.close())
}

process.once('SIGINT', close)
process.once('SIGTERM', close)
