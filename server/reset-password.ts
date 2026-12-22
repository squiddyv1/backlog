import { PASSWORD_LENGTH } from '../src/domain/account.ts'
import { openAccounts } from './accounts.ts'

function readPiped(): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    process.stdin.on('data', (chunk: unknown) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
    })
    process.stdin.on('end', () => {
      resolve(Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, ''))
    })
    process.stdin.on('error', reject)
  })
}

function askHidden(prompt: string): Promise<string> {
  return new Promise((resolve) => {
    const stdin = process.stdin
    process.stdout.write(prompt)
    stdin.setRawMode(true)
    stdin.resume()
    stdin.setEncoding('utf8')
    let value = ''
    const finish = (result: string) => {
      stdin.setRawMode(false)
      stdin.pause()
      stdin.off('data', onData)
      process.stdout.write('\n')
      resolve(result)
    }
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n' || char === '\u0004') {
          finish(value)
          return
        }
        if (char === '\u0003') {
          stdin.setRawMode(false)
          process.stdout.write('\n')
          process.exit(130)
        }
        if (char === '\u007f' || char === '\b') {
          value = value.slice(0, -1)
          continue
        }
        if (char >= ' ') value += char
      }
    }
    stdin.on('data', onData)
  })
}

async function main(): Promise<void> {
  const name = process.argv[2]
  if (name === undefined || name.trim() === '') {
    console.log('Usage: node server/reset-password.ts <name>')
    process.exitCode = 1
    return
  }

  let password: string
  if (process.stdin.isTTY === true) {
    const first = await askHidden('New password: ')
    const second = await askHidden('Type it again: ')
    if (first !== second) {
      console.log('The passwords do not match.')
      process.exitCode = 1
      return
    }
    password = first
  } else {
    password = await readPiped()
  }

  if (password.length < PASSWORD_LENGTH.min || password.length > PASSWORD_LENGTH.max) {
    console.log(`The password must be ${PASSWORD_LENGTH.min} to ${PASSWORD_LENGTH.max} characters.`)
    process.exitCode = 1
    return
  }

  const accounts = openAccounts(process.env.BACKLOG_DATA || 'data/backlog.db')
  try {
    const result = await accounts.setPassword(name, password)
    if (!result.ok) {
      if (result.error === 'unknown') console.log(`There is no account named ${name.trim()}.`)
      else console.log(`The password must be ${PASSWORD_LENGTH.min} to ${PASSWORD_LENGTH.max} characters.`)
      process.exitCode = 1
      return
    }
    console.log(`Password changed for ${name.trim()}.`)
  } finally {
    accounts.close()
  }
}

void main()
