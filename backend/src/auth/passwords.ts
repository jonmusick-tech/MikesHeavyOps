import { randomBytes } from 'node:crypto'
import { hash, verify, type Options } from '@node-rs/argon2'

/** OWASP baseline for Argon2id: 19 MiB, two passes, one lane. */
const ARGON2ID = 2
const OPTIONS: Options = { algorithm: ARGON2ID, memoryCost: 19_456, timeCost: 2, parallelism: 1 }

export const MIN_PASSWORD = 12

export const hashPassword = (password: string): Promise<string> => hash(password, OPTIONS)

let decoy: Promise<string> | undefined

/** An unknown user costs the same hash work as a real one, so response time does not reveal who has an account. */
export async function checkPassword(password: string, stored: string | null): Promise<boolean> {
  decoy ??= hashPassword(randomBytes(24).toString('base64url'))
  const matches = await verify(stored ?? (await decoy), password).catch(() => false)
  return stored !== null && matches
}

/** Computes the decoy at boot, so the first unknown login is not slower than the rest. */
export const warmPasswords = async (): Promise<void> => {
  await checkPassword('warm-up', null)
}
