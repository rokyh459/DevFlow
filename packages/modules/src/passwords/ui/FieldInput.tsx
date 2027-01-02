import type { FieldDef } from '@devflow/core/secrets/kinds'
import { DateField, Dropdown, Field, Fold, Input, TextArea } from '@devflow/ui'
import { Generator } from './Generator'
import { NOT_OURS, SecretArea, SecretInput, Strength } from './SecretField'

/** The field for one thing an entry of that kind has. */
export function FieldInput({ def: f, value, known, half, onChange }: {
  def: FieldDef; value: string; /** Beside another. */ half?: boolean; known?: string[]; onChange: (v: string) => void
}) {
  const typed = { value, onChange: (e: { target: { value: string } }) => onChange(e.target.value) }
  if (f.type === 'password') return <div><Field label={f.label}><SecretInput {...typed} trailing={<Generator onUse={onChange} />} /></Field>
    <Fold open={!!value}><Strength value={value} known={known} /></Fold></div>
  return (
    <Field label={f.hint ? `${f.label} (${f.hint})` : f.label} className={half ? 'half' : undefined}>
      {f.type === 'hidden' ? <SecretInput {...typed} />
        : f.type === 'hiddenLong' ? <SecretArea {...typed} />
          : f.type === 'long' ? <TextArea {...NOT_OURS} autosize rows={2} {...typed} />
            : f.type === 'date' ? <DateField label={f.label} value={value || null} onChange={d => onChange(d ?? '')} />
              : f.type === 'choice' ? <Dropdown label={f.label} allowEmpty="Not set" value={value || null} options={f.options ?? []} onChange={o => onChange(o ?? '')} />
                : <Input {...NOT_OURS} inputMode={f.type === 'number' ? 'decimal' : f.type === 'link' ? 'url' : undefined} {...typed} />}
    </Field>
  )
}
