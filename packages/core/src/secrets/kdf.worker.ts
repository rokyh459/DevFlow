import { argon, type Asked } from './argon'

onmessage = async ({ data }: MessageEvent<Asked>) => {
  try { postMessage({ key: await argon(data) }) } catch (e) { postMessage({ error: (e as Error).message }) }
}
