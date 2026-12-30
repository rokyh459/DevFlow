import { blankRequest, type RequestDraft } from '../api/request'
import { REQUEST_METHOD } from '../model/schemas/requests'
import { endpointOf, type Call } from './calls'
import { variable } from './hide'

/** Written by the browser or the body's kind: in a saved request they would only be in the way. */
const OWN = /^(content-type|content-length|accept)$/i

/** The same request for the API page. What was secret is a variable there, so it asks for its value. */
export function draftOfCall(c: Call): RequestDraft {
  const blank = blankRequest(), headers = c.sent?.headers ?? [], type = headers.find(([k]) => /^content-type$/i.test(k))?.[1] ?? ''
  const bearer = headers.some(([k, v]) => /^authorization$/i.test(k) && /^bearer /i.test(v)), body = c.sent?.body ?? ''
  const json = /^[[{]/.test(body), form = !json && /x-www-form-urlencoded/i.test(type)
  return {
    ...blank, title: endpointOf(c.url),
    method: REQUEST_METHOD.find(m => m === c.method) ?? 'GET',
    url: c.url.replace(/([?&])([^=&#]+)=…/g, (_, start: string, name: string) => `${start}${name}=${variable(name)}`),
    headers: headers.filter(([k]) => !OWN.test(k) && !(bearer && /^authorization$/i.test(k))).map(([name, value]) => ({ name, value, on: true })),
    ...(bearer ? { auth: { kind: 'bearer' as const, user: '', secret: '{{token}}' } } : {}),
    ...(!body ? {} : form
      ? { bodyKind: 'form' as const, form: [...new URLSearchParams(body)].map(([name, value]) => ({ name, value, on: true })) }
      : { bodyKind: json ? 'json' as const : 'text' as const, body }),
  }
}
