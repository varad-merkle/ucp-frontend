/** The real API client against a stubbed fetch: paths, bodies, the token and errors. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Call = { url: string; init: RequestInit }

let calls: Call[] = []
let answer: () => Response | Promise<Response>

function ok(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** A fresh copy of the module, so its token starts from storage again. */
async function load() {
  vi.resetModules()
  return import('./api')
}

beforeEach(() => {
  calls = []
  answer = () => ok({ token: 't-1', username: 'harry' })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return answer()
  }))
})

afterEach(() => vi.unstubAllGlobals())

const body = (index = 0) => JSON.parse(String(calls[index].init.body))
const auth = (index = 0) => (calls[index].init.headers as Record<string, string>).authorization

describe('login token', () => {
  it('keeps the token in sessionStorage, sends it, and drops an old localStorage copy', async () => {
    localStorage.setItem('ucp-token', 'stale')
    const { api, hasToken } = await load()
    expect(localStorage.getItem('ucp-token')).toBeNull()
    expect(hasToken()).toBe(false)

    expect(await api.login('harry', 'pw')).toBe('harry')
    expect(calls[0].url).toBe('/api/login')
    expect(body()).toEqual({ username: 'harry', password: 'pw' })
    expect(sessionStorage.getItem('ucp-token')).toBe('t-1')
    expect(hasToken()).toBe(true)

    answer = () => ok({ username: 'harry' })
    await api.me()
    expect(auth(1)).toBe('Bearer t-1')

    answer = () => ok({ status: 'logged out' })
    await api.logout()
    expect(calls[2].url).toBe('/api/logout')
    expect(sessionStorage.getItem('ucp-token')).toBeNull()
    expect(hasToken()).toBe(false)
  })

  it('signs up and is then logged in', async () => {
    const { api, hasToken } = await load()
    await api.signup({ username: 'ada', password: 'long-enough', email: 'ada@example.com' })
    expect(calls[0].url).toBe('/api/signup')
    expect(body()).toEqual({ username: 'ada', password: 'long-enough', email: 'ada@example.com' })
    expect(hasToken()).toBe(true)
  })

  it('goes back to the login screen when the server no longer knows the token', async () => {
    sessionStorage.setItem('ucp-token', 'expired')
    const { api, setUnauthorizedHandler, AgentError } = await load()
    const onUnauthorized = vi.fn()
    setUnauthorizedHandler(onUnauthorized)
    answer = () => ok({ detail: 'Log in to continue' }, 401)
    await expect(api.profile()).rejects.toEqual(new AgentError('Log in to continue'))
    expect(onUnauthorized).toHaveBeenCalled()
    expect(sessionStorage.getItem('ucp-token')).toBeNull()
  })

  it('forgets the token locally even when the server cannot be told', async () => {
    sessionStorage.setItem('ucp-token', 't-9')
    const { api, hasToken } = await load()
    answer = () => {
      throw new TypeError('network down')
    }
    await api.logout()
    expect(hasToken()).toBe(false)
  })
})

describe('requests', () => {
  it('sends each endpoint its path, method and body', async () => {
    const { api } = await load()
    answer = () => ok({})
    await api.chat('hi', null)
    await api.checkoutDetails('s1', { email: 'a@b.co' } as never, true)
    await api.startCheckout('s1', 'pier1')
    await api.cart(null)
    await api.cartQuantity('s1', 'v1', 0)
    await api.cancelCheckout('s1')
    await api.checkoutStatus('s1')
    await api.updateProfile({ buyer: { first_name: 'H' } })
    await api.health()
    await api.identity()
    await api.unlinkIdentity('pier 1')

    expect(calls.map((c) => `${c.init.method ?? 'GET'} ${c.url}`)).toEqual([
      'POST /api/chat',
      'POST /api/checkout/details',
      'POST /api/checkout/start',
      'POST /api/cart',
      'POST /api/cart/quantity',
      'POST /api/checkout/cancel',
      'POST /api/checkout/status',
      'PATCH /api/profile',
      'GET /api/health',
      'GET /api/identity',
      'DELETE /api/identity/pier%201',
    ])
    expect(body(0)).toEqual({ message: 'hi', session_id: null })
    expect(body(1)).toEqual({ session_id: 's1', details: { email: 'a@b.co' }, save_to_profile: true })
    expect(body(4)).toEqual({ session_id: 's1', variant_id: 'v1', quantity: 0 })
    expect(body(6)).toEqual({ session_id: 's1' })
  })

  it('sends the browser to the store sign-in page to link an account', async () => {
    const { api } = await load()
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    answer = () => ok({ authorize_url: 'https://store.test/authorize' })
    await api.linkIdentity('shop')
    expect(body()).toEqual({ target: 'shop' })
    expect(assign).toHaveBeenCalledWith('https://store.test/authorize')
  })

  it('turns failures into readable errors', async () => {
    const { api, AgentError } = await load()
    answer = () => ok({ detail: [{ loc: ['body', 'details', 'email'], msg: 'invalid' }, { msg: 'other' }] }, 422)
    await expect(api.chat('x', null)).rejects.toEqual(new AgentError('details.email: invalid; other'))

    answer = () => new Response('<html>oops</html>', { status: 500 })
    await expect(api.health()).rejects.toEqual(new AgentError('/api/health failed with status 500'))

    answer = () => ok({ detail: 'Too many sign-in attempts. Try again in 30 seconds.' }, 429)
    await expect(api.login('a', 'b')).rejects.toEqual(new AgentError('Too many sign-in attempts. Try again in 30 seconds.'))

    answer = () => {
      throw new TypeError('network down')
    }
    await expect(api.me()).rejects.toBeInstanceOf(AgentError)
  })
})
