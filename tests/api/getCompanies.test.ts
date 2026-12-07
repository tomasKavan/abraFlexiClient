/**
 * AFApiSession.getCompanies — shapes of Flexi's /c.json answer.
 *
 * Flexi writes the company list through JAXB → JSON, which collapses a one-element list into
 * an object: a user who sees only one company gets {"companies": {"company": {…}}}.
 */

import { describe, test, expect, beforeEach, afterEach, jest } from '@jest/globals'
import { AFApiSession } from '../../src/abra/AFApiSession.js'
import { AFError, AFErrorCode } from '../../src/abra/AFError.js'
import { AFSessionStatus } from '../../src/abra/AFTypes.js'

const A = { id: '1', nazev: 'Firma A', dbNazev: 'firma_a', createDt: '2026-01-02T10:00:00+01:00' }
const B = { id: '2', nazev: 'Firma B', dbNazev: 'firma_b', createDt: '2026-02-03T10:00:00+01:00' }

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    json: () => Promise.resolve(body),
    headers: { get: () => 'application/json' },
  } as unknown as Response
}

/** An online session without a login or keep-alive (only getCompanies is under test). */
function onlineSession(): AFApiSession {
  const s = new AFApiSession({ url: 'https://flexi.example.test:5434', username: 'jnovak', autoLogin: false } as any)
  ;(s as any)._authSessionIdStore = 'sid-1'
  return s
}

describe('getCompanies', () => {
  let mockFetch: any
  const realFetch = globalThis.fetch

  beforeEach(() => {
    mockFetch = jest.fn()
    globalThis.fetch = mockFetch
  })

  afterEach(() => {
    globalThis.fetch = realFetch
  })

  test('several companies (array)', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ companies: { company: [A, B] } }))
    const s = onlineSession()
    expect(s.status).toBe(AFSessionStatus.Online)
    const list = await s.getCompanies()
    expect(list.map((c) => c.urlComponent)).toEqual(['firma_a', 'firma_b'])
    expect(list[0]).toEqual({ id: 1, nazev: 'Firma A', urlComponent: 'firma_a', created: new Date(A.createDt) })
    const [url, init] = mockFetch.mock.calls[0]
    expect(String(url)).toBe('https://flexi.example.test:5434/c.json')
    expect(new Headers(init.headers).get('X-authSessionId')).toBe('sid-1')
  })

  test('one company: the answer of Flexi 2026.5.7 for a user with access to one company', async () => {
    // As Flexi sends it (company names replaced); every value is a string.
    mockFetch.mockResolvedValueOnce(jsonResponse({
      companies: {
        company: {
          createDt: '2026-11-11T00:00:00+01:00',
          dbNazev: 'firma_a_s_r_o_',
          id: '2',
          licenseGroup: '1',
          nazev: 'Firma A s.r.o.',
          show: 'true',
          stavEnum: 'ESTABLISHED',
          watchingChanges: 'false',
        },
      },
    }))
    const list = await onlineSession().getCompanies()
    expect(list).toEqual([{ id: 2, nazev: 'Firma A s.r.o.', urlComponent: 'firma_a_s_r_o_', created: new Date('2026-11-11T00:00:00+01:00') }])
  })

  test('one company (object, not an array)', async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ companies: { company: A } }))
    const list = await onlineSession().getCompanies()
    expect(list).toEqual([{ id: 1, nazev: 'Firma A', urlComponent: 'firma_a', created: new Date(A.createDt) }])
  })

  test.each([
    ['companies is an empty object', { companies: {} }],
    ['companies is an empty string', { companies: '' }],
    ['companies is null', { companies: null }],
    ['company is null', { companies: { company: null } }],
  ])('no company: %s', async (_name, body) => {
    mockFetch.mockResolvedValueOnce(jsonResponse(body))
    expect(await onlineSession().getCompanies()).toEqual([])
  })

  test.each([
    ['an error answer', { winstrom: { success: 'false', message: 'Je potřebná autorizace.' } }],
    ['companies is a number', { companies: 3 }],
    ['company is a string', { companies: { company: 'x' } }],
    ['null', null],
  ])('not a company list: %s', async (_name, body) => {
    mockFetch.mockResolvedValueOnce(jsonResponse(body))
    const err = await onlineSession().getCompanies().catch((e) => e)
    expect(err).toBeInstanceOf(AFError)
    expect((err as AFError).code).toBe(AFErrorCode.UNKNOWN)
    expect((err as AFError).message).toContain('Unknown company list')
  })
})
