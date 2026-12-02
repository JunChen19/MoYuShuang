export const newPasswordMinimum = 9
export const passwordMaximumBytes = 72

const encoder = new TextEncoder()

export function passwordLength(password: unknown, minimum: number): password is string {
  return typeof password === 'string'
    && [...password].length >= minimum
    && encoder.encode(password).length <= passwordMaximumBytes
}
