/** What a Postman file has in it, 2.0 and 2.1. Any of it may be missing: other programs write these too. */
export interface PostmanPair { key?: unknown; id?: unknown; value?: unknown; type?: string; disabled?: boolean; enabled?: boolean; description?: unknown }
/** The settings of its kind stand under the kind's own name: a list in 2.1, an object in 2.0. */
export interface PostmanAuth { type: string; [kind: string]: unknown }
export interface PostmanUrl {
  raw?: string; protocol?: string; port?: string
  host?: string | string[]
  path?: string | (string | { value?: string } | null)[]
  query?: PostmanPair[]; variable?: PostmanPair[]
}
export interface PostmanBody {
  mode?: string; raw?: string; options?: { raw?: { language?: string } }
  urlencoded?: PostmanPair[]; formdata?: PostmanPair[]
  graphql?: { query?: string; variables?: unknown }
  file?: { src?: string }
}
export interface PostmanRequest { method?: string; url?: string | PostmanUrl; header?: string | PostmanPair[]; auth?: PostmanAuth | null; body?: PostmanBody | null; description?: unknown }
export interface PostmanEvent { listen?: string; disabled?: boolean; script?: { type?: string; exec?: string | string[] } }
export interface PostmanExample { name?: string; code?: number; header?: PostmanPair[] | null; body?: unknown }
/** A folder or a request; the collection itself is one more folder. */
export interface PostmanItem {
  name?: string; description?: unknown; info?: { name?: string; description?: unknown; schema?: string }
  item?: PostmanItem[]; request?: string | PostmanRequest; response?: PostmanExample[]
  event?: PostmanEvent[]; auth?: PostmanAuth | null; variable?: PostmanPair[]
  protocolProfileBehavior?: { followRedirects?: boolean; strictSSL?: boolean; disableCookies?: boolean }
}
export interface PostmanFile extends PostmanItem { collection?: PostmanItem; values?: PostmanPair[] }
export interface PostmanEnvironment { name: string; values: PostmanPair[]; _postman_variable_scope?: string }
