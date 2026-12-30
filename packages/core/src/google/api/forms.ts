import { call, q } from './call'

/* ── Forms ── */

const FORMS = 'https://forms.googleapis.com/v1/forms'
interface FormQuestion { questionId: string; required?: boolean; choiceQuestion?: { type?: string; options?: { value?: string; isOther?: boolean }[] }; textQuestion?: object; scaleQuestion?: { low?: number; high?: number }; dateQuestion?: object; timeQuestion?: object; fileUploadQuestion?: object; ratingQuestion?: object; rowQuestion?: { title?: string } }
interface FormItem { title?: string; description?: string; questionItem?: { question: FormQuestion }; questionGroupItem?: { questions?: FormQuestion[]; grid?: { columns?: { options?: { value?: string }[] } } } }
const questionKind = (x: FormQuestion) => (x.choiceQuestion ? (x.choiceQuestion.type ?? 'choice').toLowerCase() : x.textQuestion ? 'text' : x.scaleQuestion ? 'scale' : x.dateQuestion ? 'date' : x.timeQuestion ? 'time' : x.fileUploadQuestion ? 'files' : x.ratingQuestion ? 'rating' : 'other')
export interface FormAnswers { at: string; email?: string; answers: Record<string, string> }
/** A form's questions, and its answers by question, newest first. */
export async function formRead(id: string, limit: number) {
  const form = await call<{ info?: { title?: string; documentTitle?: string; description?: string }; responderUri?: string; linkedSheetId?: string; items?: FormItem[] }>('forms', `${FORMS}/${encodeURIComponent(id)}`)
  const questions = (form.items ?? []).flatMap(item => {
    const grid = item.questionGroupItem, options = grid?.grid?.columns?.options
    return [...(item.questionItem ? [item.questionItem.question] : []), ...(grid?.questions ?? [])].map(x => ({
      id: x.questionId, question: [item.title, x.rowQuestion?.title].filter(Boolean).join(': ') || '(no title)', kind: grid ? 'grid' : questionKind(x), required: !!x.required,
      ...(x.choiceQuestion || options ? { options: (x.choiceQuestion?.options ?? options ?? []).map(o => ('isOther' in o && o.isOther ? 'Other…' : o.value ?? '')) } : {}),
    }))
  })
  // Google gives the answers in no order it promises, so all are read before the newest are picked.
  const all: { lastSubmittedTime: string; respondentEmail?: string; answers?: Record<string, { textAnswers?: { answers?: { value?: string }[] }; fileUploadAnswers?: { answers?: { fileName?: string }[] } }> }[] = []
  let page: string | undefined, more = false
  if (limit) do {
    const r = await call<{ responses?: typeof all; nextPageToken?: string }>('forms', `${FORMS}/${encodeURIComponent(id)}/responses?${q({ pageSize: 1000, pageToken: page })}`)
    all.push(...(r.responses ?? []))
    page = r.nextPageToken
    more = !!page && all.length >= 10_000
  } while (page && !more)
  // Two questions may ask the same thing in the same words.
  const name = new Map(questions.map(x => [x.id, questions.filter(y => y.question === x.question).length > 1 ? `${x.question} [${x.id}]` : x.question]))
  const responses: FormAnswers[] = all.sort((a, b) => b.lastSubmittedTime.localeCompare(a.lastSubmittedTime)).slice(0, limit).map(r => ({
    at: r.lastSubmittedTime, ...(r.respondentEmail ? { email: r.respondentEmail } : {}),
    answers: Object.fromEntries(Object.entries(r.answers ?? {}).map(([k, a]) => [name.get(k) ?? k, [...(a.textAnswers?.answers ?? []).map(x => x.value ?? ''), ...(a.fileUploadAnswers?.answers ?? []).map(x => x.fileName ?? '')].join(', ')])),
  }))
  return { title: form.info?.title ?? form.info?.documentTitle ?? '', ...(form.info?.description ? { description: form.info.description } : {}), answerAt: form.responderUri, ...(form.linkedSheetId ? { spreadsheetId: form.linkedSheetId } : {}), questions, ...(limit ? { responseCount: all.length, ...(more ? { countCut: true } : {}), responses } : {}) }
}
