import { z } from 'zod'
import { isoDate, record, ref } from './base'

export const DEPLOY_RESULT = ['succeeded', 'failed'] as const
/** Something of a project that runs in one of its environments: its website, its API, a worker. */
export const placeSchema = record({
  projectId: ref,
  environment: z.string().max(40).default('production').describe('Id of one of the project’s environments'),
  name: z.string().trim().min(1).max(100),
  platform: z.string().trim().max(60).default(''),
  url: z.string().trim().max(2000).default('').describe('Where it answers'),
  repo: z.string().trim().max(200).default('').describe('owner/name, when it isn’t the project’s own repo'),
  branch: z.string().trim().max(250).default(''),
  how: z.string().max(20_000).default('').describe('How to deploy it, in Markdown'),
  github: z.string().max(255).default('').describe('The environment on GitHub whose deployments are of it'),
  order: z.number().default(0),
})
/** One that a person or an agent wrote down. GitHub's own are read from there (core/deployments/github.ts). */
export const deploySchema = record({
  projectId: ref,
  placeId: ref,
  result: z.enum(DEPLOY_RESULT).default('succeeded'),
  version: z.string().trim().min(1).max(100),
  at: isoDate,
  note: z.string().trim().max(2000).default(''),
  url: z.string().trim().max(2000).default(''),
})
