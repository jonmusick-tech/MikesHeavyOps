import { once } from 'node:events'
import { connect } from 'node:net'

export interface ScanResult {
  clean: boolean
  /** Signature name when something was found. */
  threat: string
}

export interface AntivirusScanner {
  readonly name: string
  /** Has to throw when it cannot give an answer. The file then stays in `scanning` and cannot be downloaded. */
  scan(file: AsyncIterable<Uint8Array>): Promise<ScanResult>
}

/** DEVELOPMENT ONLY. Looks at nothing and calls every file clean. Production refuses it without ACCEPT_UNSCANNED_UPLOADS=true. */
export const noScanner: AntivirusScanner = {
  name: 'none (not scanned)',
  scan: async () => ({ clean: true, threat: '' }),
}

/** clamd over TCP with INSTREAM: length-prefixed chunks, then a zero length, then one reply line. */
export function createClamav(host: string, port: number, timeoutMs = 60_000): AntivirusScanner {
  return {
    name: 'clamav',
    async scan(file) {
      const socket = connect({ host, port })
      socket.setTimeout(timeoutMs, () => socket.destroy(new Error('clamd timed out')))
      let reply = ''
      const finished = new Promise<void>((resolve, reject) => {
        socket.on('data', (chunk) => {
          reply += chunk.toString('utf8')
        })
        socket.once('end', resolve)
        socket.once('error', reject)
        socket.once('close', () => resolve())
      })
      // Observed later with await. This stops an early socket error from becoming an unhandled rejection.
      finished.catch(() => {})
      try {
        await Promise.race([once(socket, 'connect'), finished])
        socket.write('zINSTREAM\0')
        for await (const chunk of file) {
          if (!socket.writable) break
          const size = Buffer.alloc(4)
          size.writeUInt32BE(chunk.byteLength)
          socket.write(size)
          if (!socket.write(chunk)) await Promise.race([once(socket, 'drain'), finished])
        }
        if (socket.writable) socket.write(Buffer.alloc(4))
        await finished
      } finally {
        socket.destroy()
      }
      const text = reply.replace(/\0/g, '').trim()
      if (text === 'stream: OK') return { clean: true, threat: '' }
      const found = text.match(/^stream: (.+) FOUND$/)
      if (found) return { clean: false, threat: found[1] }
      throw new Error('clamd gave no verdict')
    },
  }
}
