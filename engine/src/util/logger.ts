import pino from 'pino'

export const logger = pino({
  transport: {
    target: 'pino/file',
    options: { destination: 2 }, // stderr
  },
  level: process.env.LOG_LEVEL || 'info',
})

export function createLogger(name: string) {
  return logger.child({ module: name })
}
