import type { REQUEST_METHOD } from '../../model/schemas'

/** What is read of an OpenAPI 3 or Swagger 2 file. A `$ref` may stand in for any part of it. */
export interface Ref { $ref?: string }
export interface ApiSchema extends Ref {
  type?: string | string[]; format?: string; enum?: unknown[]; example?: unknown; default?: unknown; readOnly?: boolean
  allOf?: ApiSchema[]; oneOf?: ApiSchema[]; anyOf?: ApiSchema[]
  properties?: Record<string, ApiSchema>; items?: ApiSchema
}
/** In Swagger 2 a parameter is its own schema. */
export interface ApiParam extends ApiSchema { in: string; name: string; required?: boolean; schema?: ApiSchema }
export interface ApiContent { schema?: ApiSchema; example?: unknown; examples?: Record<string, { value?: unknown } | null> }
export interface ApiBody extends Ref { content?: Record<string, ApiContent> }
export interface ApiScheme extends Ref { type: string; scheme?: string; in?: string; name?: string }
type Needs = Record<string, unknown>[]
export interface ApiOperation { summary?: string; operationId?: string; tags?: unknown[]; parameters?: ApiParam[]; requestBody?: ApiBody; security?: Needs }
export type Verb = Lowercase<(typeof REQUEST_METHOD)[number]>
export type ApiPath = Ref & { parameters?: ApiParam[] } & Partial<Record<Verb, ApiOperation>>
export interface ApiDoc {
  openapi?: string; swagger?: string; info?: { title?: string }
  paths: Record<string, ApiPath>; security?: Needs
  servers?: { url?: string; variables?: Record<string, { default?: string }> }[]
  host?: string; basePath?: string; schemes?: string[]
  components?: { securitySchemes?: Record<string, ApiScheme> }; securityDefinitions?: Record<string, ApiScheme>
}
